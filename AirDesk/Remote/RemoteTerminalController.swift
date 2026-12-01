import Foundation

enum RemoteTerminalEvent: Equatable, Sendable {
    case ready
    case data(Data)
    case exit(String?)
}

enum RemoteTerminalControllerError: LocalizedError {
    case configurationRequired

    var errorDescription: String? {
        switch self {
        case .configurationRequired:
            return "The SSH remote terminal requires a configuration."
        }
    }
}

@MainActor
final class RemoteTerminalController {
    static let maximumFlushSize = 64 * 1_024

    private(set) var isRunning = false
    var onEvent: ((RemoteTerminalEvent) -> Void)?

    private var session: SSHPTYSession?
    private var daemonLink: SSHDaemonTerminalLink?
    private var daemonSession: PersistentTerminalSession?
    private var readerTask: Task<Void, Never>?
    private var flushTask: Task<Void, Never>?
    private var pending = Data()
    private var generation = 0
    private var connectingToken: Int?

    func start(configuration: SSHPTYConfiguration?) async throws {
        guard let configuration else {
            throw RemoteTerminalControllerError.configurationRequired
        }
        stop()

        generation += 1
        let token = generation
        let session = SSHPTYSession(configuration: configuration)
        self.session = session
        pending.removeAll(keepingCapacity: true)

        readerTask = Task { [weak self] in
            do {
                for try await data in session.output {
                    guard !Task.isCancelled else { return }
                    self?.receive(data, token: token)
                }
                self?.finish(token: token, error: nil)
            } catch is CancellationError {
                return
            } catch {
                self?.finish(token: token, error: error)
            }
        }

        connectingToken = token
        do {
            try await session.connect()
        } catch {
            connectingToken = nil
            if token == generation {
                readerTask?.cancel()
                readerTask = nil
                self.session = nil
                generation += 1
            }
            throw error
        }

        guard token == generation else {
            connectingToken = nil
            await session.close()
            throw CancellationError()
        }

        connectingToken = nil
        isRunning = true
        onEvent?(.ready)
    }

    func startPersistent(configuration: SSHDaemonTerminalConfiguration) async throws {
        stop()

        generation += 1
        let token = generation
        let link = SSHDaemonTerminalLink(configuration: configuration)
        let session = PersistentTerminalSession(
            sessionId: configuration.sessionId,
            clientId: configuration.clientId,
            leaseId: configuration.leaseId,
            transport: link
        )
        daemonLink = link
        daemonSession = session
        pending.removeAll(keepingCapacity: true)

        readerTask = Task { [weak self] in
            do {
                for try await frame in link.frames {
                    guard !Task.isCancelled else { return }
                    let events = try await session.receive(frame)
                    for event in events {
                        self?.receive(event, token: token)
                    }
                }
                self?.finish(token: token, error: nil)
            } catch is CancellationError {
                return
            } catch {
                self?.finish(token: token, error: error)
            }
        }

        connectingToken = token
        do {
            try await link.connect()
            try await session.attach(after: configuration.afterSequence)
        } catch {
            connectingToken = nil
            if token == generation {
                readerTask?.cancel()
                readerTask = nil
                daemonLink = nil
                daemonSession = nil
                generation += 1
            }
            await link.close()
            throw error
        }

        guard token == generation else {
            connectingToken = nil
            await link.close()
            throw CancellationError()
        }

        connectingToken = nil
        isRunning = true
        onEvent?(.ready)
    }

    func write(_ data: Data) {
        if let daemonSession {
            guard isRunning, !data.isEmpty else { return }
            let token = generation
            Task { [weak self] in
                do {
                    try await daemonSession.write(data)
                } catch {
                    self?.finish(token: token, error: error)
                }
            }
            return
        }
        guard let session, isRunning, !data.isEmpty else { return }
        let token = generation
        Task { [weak self] in
            do {
                try await session.write(data)
            } catch {
                self?.finish(token: token, error: error)
            }
        }
    }

    func resize(columns: Int, rows: Int) {
        if let daemonSession {
            guard isRunning else { return }
            let token = generation
            Task { [weak self] in
                do {
                    try await daemonSession.resize(
                        columns: UInt32(clamping: columns),
                        rows: UInt32(clamping: rows)
                    )
                } catch {
                    self?.finish(token: token, error: error)
                }
            }
            return
        }
        guard let session, isRunning else { return }
        let token = generation
        Task { [weak self] in
            do {
                try await session.resize(columns: columns, rows: rows)
            } catch {
                self?.finish(token: token, error: error)
            }
        }
    }

    func stop() {
        generation += 1
        connectingToken = nil
        let session = self.session
        self.session = nil
        let daemonLink = self.daemonLink
        self.daemonLink = nil
        self.daemonSession = nil
        isRunning = false
        readerTask?.cancel()
        readerTask = nil
        flushTask?.cancel()
        flushTask = nil
        pending.removeAll(keepingCapacity: true)

        if let session {
            Task { await session.close() }
        }
        if let daemonLink {
            Task { await daemonLink.close() }
        }
    }

    private func receive(_ event: PersistentTerminalEvent, token: Int) {
        switch event {
        case .data(let data, _):
            receive(data, token: token)
        case .exit(_, let message):
            finish(token: token, message: message ?? "The remote terminal ended.")
        case .error(let message):
            finish(token: token, message: message)
        case .attached, .command, .detached:
            break
        }
    }

    private func receive(_ data: Data, token: Int) {
        guard token == generation else { return }
        pending.append(data)
        scheduleFlush(token: token)
    }

    private func scheduleFlush(token: Int) {
        guard flushTask == nil else { return }
        flushTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 16_000_000)
            guard !Task.isCancelled else { return }
            self?.flush(token: token)
        }
    }

    private func flush(token: Int) {
        flushTask = nil
        guard token == generation, !pending.isEmpty else { return }
        let data = pending
        pending.removeAll(keepingCapacity: true)

        var offset = data.startIndex
        while offset < data.endIndex {
            let end = min(offset + Self.maximumFlushSize, data.endIndex)
            onEvent?(.data(data.subdata(in: offset..<end)))
            offset = end
        }
    }

    private func finish(token: Int, error: Error?) {
        finish(token: token, message: error?.localizedDescription)
    }

    private func finish(token: Int, message: String?) {
        guard token == generation else { return }
        flush(token: token)

        let wasConnecting = connectingToken == token
        connectingToken = nil
        let session = self.session
        self.session = nil
        let daemonLink = self.daemonLink
        self.daemonLink = nil
        self.daemonSession = nil
        isRunning = false
        readerTask = nil
        flushTask?.cancel()
        flushTask = nil
        generation += 1

        if let session {
            Task { await session.close() }
        }
        if let daemonLink {
            Task { await daemonLink.close() }
        }
        if !wasConnecting {
            onEvent?(.exit(message))
        }
    }
}
