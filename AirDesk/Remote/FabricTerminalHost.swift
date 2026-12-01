import Darwin
import Foundation

struct TerminalReplayChunk: Equatable, Sendable {
    var sequence: UInt64
    var data: Data
}

struct TerminalReplayResult: Equatable, Sendable {
    var oldestSequence: UInt64
    var nextSequence: UInt64
    var truncated: Bool
    var chunks: [TerminalReplayChunk]
}

struct TerminalReplayBuffer {
    private(set) var chunks: [TerminalReplayChunk] = []
    private(set) var nextSequence: UInt64 = 1
    private var bytes = 0
    private let maximumBytes: Int
    private let maximumChunks: Int

    init(maximumBytes: Int = 1 * 1_024 * 1_024, maximumChunks: Int = 4_096) {
        self.maximumBytes = maximumBytes
        self.maximumChunks = maximumChunks
    }

    var oldestSequence: UInt64 {
        chunks.first?.sequence ?? nextSequence
    }

    mutating func append(_ data: Data) -> UInt64 {
        let sequence = nextSequence
        nextSequence = nextSequence.addingReportingOverflow(1).partialValue
        guard !data.isEmpty else { return sequence }
        chunks.append(TerminalReplayChunk(sequence: sequence, data: data))
        bytes += data.count
        trim()
        return sequence
    }

    func replay(after sequence: UInt64) -> TerminalReplayResult {
        let oldest = oldestSequence
        let truncated: Bool
        if sequence == 0 {
            truncated = oldest > 1
        } else {
            truncated = sequence.addingReportingOverflow(1).partialValue < oldest
        }
        return TerminalReplayResult(
            oldestSequence: oldest,
            nextSequence: nextSequence,
            truncated: truncated,
            chunks: chunks.filter { $0.sequence > sequence }
        )
    }

    private mutating func trim() {
        while bytes > maximumBytes || chunks.count > maximumChunks {
            guard let chunk = chunks.first else { break }
            chunks.removeFirst()
            bytes = max(0, bytes - chunk.data.count)
        }
    }
}

protocol FabricPtyHandle: AnyObject, Sendable {
    var onOutput: ((Data) -> Void)? { get set }
    var onExit: ((Int32) -> Void)? { get set }
    func write(_ data: Data)
    func resize(columns: UInt32, rows: UInt32) throws
    func terminate()
}

protocol FabricPtySpawner: Sendable {
    func spawn() throws -> any FabricPtyHandle
}

enum FabricTerminalHostError: Error, LocalizedError {
    case spawnFailed(String)

    var errorDescription: String? {
        switch self {
        case .spawnFailed(let message):
            return "The terminal host could not start a shell: \(message)"
        }
    }
}

#if os(macOS)
final class LocalPty: FabricPtyHandle, @unchecked Sendable {
    var onOutput: ((Data) -> Void)?
    var onExit: ((Int32) -> Void)?

    private let masterFd: Int32
    private let slaveFd: Int32
    private let pid: pid_t
    private let lock = NSLock()
    private var exited = false

    init(shell: String?) throws {
        let shellPath = shell
            .flatMap { $0.isEmpty ? nil : $0 }
            ?? ProcessInfo.processInfo.environment["SHELL"]
            ?? "/bin/zsh"
        let master = posix_openpt(O_RDWR | O_NOCTTY)
        guard master >= 0 else {
            throw FabricTerminalHostError.spawnFailed("posix_openpt failed")
        }
        guard grantpt(master) == 0, unlockpt(master) == 0 else {
            Darwin.close(master)
            throw FabricTerminalHostError.spawnFailed("grantpt/unlockpt failed")
        }
        let slaveName = String(cString: ptsname(master))
        let slave = Darwin.open(slaveName, O_RDWR | O_NOCTTY)
        guard slave >= 0 else {
            Darwin.close(master)
            throw FabricTerminalHostError.spawnFailed("open slave pty failed")
        }

        let pid = fork()
        guard pid >= 0 else {
            Darwin.close(master)
            Darwin.close(slave)
            throw FabricTerminalHostError.spawnFailed("fork failed")
        }
        if pid == 0 {
            Darwin.close(master)
            setsid()
            _ = ioctl(slave, UInt32(TIOCSCTTY), 0)
            dup2(slave, 0)
            dup2(slave, 1)
            dup2(slave, 2)
            if slave > 2 {
                Darwin.close(slave)
            }
            signal(SIGINT, SIG_DFL)
            signal(SIGTERM, SIG_DFL)
            signal(SIGHUP, SIG_DFL)
            execl(shellPath, shellPath, "-l", nil)
            _exit(127)
        }

        if pid > 0 {
            Darwin.close(slave)
        }

        masterFd = master
        slaveFd = slave
        self.pid = pid

        let readerThread = Thread { [weak self] in
            self?.readLoop()
        }
        readerThread.name = "airdesk.terminal-pty"
        readerThread.stackSize = 256 * 1_024
        readerThread.start()
    }

    func write(_ data: Data) {
        guard !data.isEmpty else { return }
        data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            var offset = 0
            while offset < raw.count {
                let written = Darwin.write(masterFd, raw.baseAddress!.advanced(by: offset), raw.count - offset)
                if written <= 0 { return }
                offset += written
            }
        }
    }

    func resize(columns: UInt32, rows: UInt32) throws {
        var window = winsize(
            ws_row: UInt16(clamping: rows),
            ws_col: UInt16(clamping: columns),
            ws_xpixel: 0,
            ws_ypixel: 0
        )
        guard ioctl(masterFd, UInt32(TIOCSWINSZ), &window) == 0 else {
            throw FabricTerminalHostError.spawnFailed("resize failed")
        }
        kill(pid, SIGWINCH)
    }

    func terminate() {
        kill(pid, SIGHUP)
    }

    deinit {
        Darwin.close(masterFd)
    }

    private func readLoop() {
        var buffer = [UInt8](repeating: 0, count: 16 * 1_024)
        while true {
            let count = Darwin.read(masterFd, &buffer, buffer.count)
            if count <= 0 { break }
            onOutput?(Data(buffer[0..<count]))
        }
        let status = waitpid(pid, nil, 0)
        lock.lock()
        let alreadyExited = exited
        exited = true
        lock.unlock()
        if status >= 0, !alreadyExited {
            onExit?(exitCode(of: status))
        }
    }

    private func exitCode(of status: Int32) -> Int32 {
        if WIFEXITED(status) { return WEXITSTATUS(status) }
        if WIFSIGNALED(status) { return 128 + WTERMSIG(status) }
        return -1
    }
}
#endif

struct LocalPtySpawner: FabricPtySpawner {
    var shell: String? = nil

    func spawn() throws -> any FabricPtyHandle {
        #if os(macOS)
        try LocalPty(shell: shell)
        #else
        throw FabricTerminalHostError.spawnFailed("Local PTY is not supported on this platform")
        #endif
    }
}

final class FabricTerminalHost: @unchecked Sendable {
    struct Config: Sendable {
        var maximumReplayBytes: Int = 1 * 1_024 * 1_024
        var maximumReplayChunks: Int = 4_096
        var maximumSessions: Int = 8
    }

    final class HostSession {
        let id: String
        let pty: any FabricPtyHandle
        var replay = TerminalReplayBuffer()
        var clientIds: Set<String> = []

        init(id: String, pty: any FabricPtyHandle) {
            self.id = id
            self.pty = pty
        }
    }

    private let lock = NSLock()
    private let spawner: any FabricPtySpawner
    private let config: Config
    private var sessions: [String: HostSession] = [:]
    private var closed = false

    var outbound: ((TerminalFabricFrame) -> Void)?

    init(spawner: any FabricPtySpawner = LocalPtySpawner(), config: Config = Config()) {
        self.spawner = spawner
        self.config = config
    }

    func handle(_ frame: TerminalFabricFrame) {
        switch frame.frameType {
        case .attach:
            self.attach(frame)
        case .data:
            self.write(frame)
        case .resize:
            self.resize(frame)
        case .detach:
            self.detach(frame)
        case .attached, .exit, .error:
            break
        }
    }

    func close() {
        lock.lock()
        closed = true
        let sessions = Array(self.sessions.values)
        self.sessions.removeAll()
        lock.unlock()
        for session in sessions {
            session.pty.terminate()
        }
    }

    var sessionIds: [String] {
        lock.lock()
        defer { lock.unlock() }
        return Array(sessions.keys).sorted()
    }

    private func attach(_ frame: TerminalFabricFrame) {
        guard let clientId = frame.clientId, !clientId.isEmpty else {
            respond(.error(frame.sessionId, frame.clientId, "attach is missing a client id"))
            return
        }
        lock.lock()
        if closed {
            lock.unlock()
            respond(.error(frame.sessionId, frame.clientId, "the terminal host is stopped"))
            return
        }
        var session: HostSession
        if let existing = sessions[frame.sessionId] {
            session = existing
        } else if sessions.count >= config.maximumSessions {
            lock.unlock()
            respond(.error(frame.sessionId, frame.clientId, "the terminal host session limit was reached"))
            return
        } else {
            lock.unlock()
            let pty: any FabricPtyHandle
            do {
                pty = try spawner.spawn()
            } catch {
                respond(.error(frame.sessionId, frame.clientId, describe(error)))
                return
            }
            let created = HostSession(id: frame.sessionId, pty: pty)
            pty.onOutput = { [weak self, weak created] data in
                self?.publish(created, data: data)
            }
            pty.onExit = { [weak self, weak created] code in
                self?.publishExit(created, code: code)
            }
            lock.lock()
            if closed {
                lock.unlock()
                pty.terminate()
                respond(.error(frame.sessionId, frame.clientId, "the terminal host is stopped"))
                return
            }
            sessions[frame.sessionId] = created
            session = created
        }

        let replay = session.replay.replay(after: frame.replayFromSequence)
        session.clientIds = [clientId]
        lock.unlock()

        respond(TerminalFabricFrame(
            frameType: .attached,
            sessionId: frame.sessionId,
            clientId: clientId,
            sequence: replay.nextSequence,
            oldestSequence: replay.oldestSequence,
            truncated: replay.truncated
        ))
        for chunk in replay.chunks {
            respond(TerminalFabricFrame(
                frameType: .data,
                sessionId: frame.sessionId,
                clientId: clientId,
                sequence: chunk.sequence,
                data: chunk.data
            ))
        }
    }

    private func write(_ frame: TerminalFabricFrame) {
        lock.lock()
        let session = sessions[frame.sessionId]
        lock.unlock()
        guard let session else {
            respond(.error(frame.sessionId, frame.clientId, "attach before writing to the terminal"))
            return
        }
        session.pty.write(frame.data)
    }

    private func resize(_ frame: TerminalFabricFrame) {
        lock.lock()
        let session = sessions[frame.sessionId]
        lock.unlock()
        guard let session else { return }
        do {
            try session.pty.resize(columns: frame.columns, rows: frame.rows)
        } catch {
            respond(.error(frame.sessionId, frame.clientId, describe(error)))
        }
    }

    private func detach(_ frame: TerminalFabricFrame) {
        lock.lock()
        sessions[frame.sessionId]?.clientIds.remove(frame.clientId ?? "")
        lock.unlock()
    }

    private func publish(_ session: HostSession?, data: Data) {
        guard let session else { return }
        lock.lock()
        guard !closed else {
            lock.unlock()
            return
        }
        let sequence = session.replay.append(data)
        let clientIds = session.clientIds
        lock.unlock()
        guard !clientIds.isEmpty else { return }
        for clientId in clientIds.sorted() {
            respond(TerminalFabricFrame(
                frameType: .data,
                sessionId: session.id,
                clientId: clientId,
                sequence: sequence,
                data: data
            ))
        }
    }

    private func publishExit(_ session: HostSession?, code: Int32) {
        guard let session else { return }
        lock.lock()
        guard !closed else {
            lock.unlock()
            return
        }
        let clientIds = session.clientIds
        sessions.removeValue(forKey: session.id)
        lock.unlock()
        for clientId in clientIds.sorted() {
            respond(TerminalFabricFrame(
                frameType: .exit,
                sessionId: session.id,
                clientId: clientId,
                exitCode: code
            ))
        }
    }

    private func respond(_ frame: TerminalFabricFrame) {
        outbound?(frame)
    }

    private func describe(_ error: Error) -> String {
        (error as? LocalizedError)?.errorDescription ?? String(describing: error)
    }
}

extension TerminalFabricFrame {
    static func error(_ sessionId: String, _ clientId: String?, _ message: String) -> TerminalFabricFrame {
        var frame = TerminalFabricFrame(frameType: .error, sessionId: sessionId)
        frame.clientId = clientId
        frame.message = message
        return frame
    }
}
