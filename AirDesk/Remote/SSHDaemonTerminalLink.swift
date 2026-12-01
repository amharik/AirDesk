import Foundation

enum SSHDaemonTerminalError: Error, Equatable, LocalizedError {
    case invalidConfiguration(String)
    case notConnected

    var errorDescription: String? {
        switch self {
        case .invalidConfiguration(let field):
            return "Invalid daemon terminal configuration: \(field)."
        case .notConnected:
            return "The daemon terminal transport is not connected."
        }
    }
}

struct SSHDaemonTerminalConfiguration: Sendable {
    var ssh: SSHPTYConfiguration
    var sessionId: String
    var clientId: String
    var leaseId: String
    var afterSequence: UInt64

    init(
        ssh: SSHPTYConfiguration,
        sessionId: String,
        clientId: String,
        leaseId: String,
        afterSequence: UInt64 = 0
    ) throws {
        var ssh = ssh
        guard let command = ssh.startupCommand, !command.isEmpty, !command.contains("\0") else {
            throw SSHDaemonTerminalError.invalidConfiguration("startup command")
        }
        try Self.validate(sessionId, field: "session id")
        try Self.validate(clientId, field: "client id")
        try Self.validate(leaseId, field: "lease id")
        ssh.requestPTY = false
        self.ssh = ssh
        self.sessionId = sessionId
        self.clientId = clientId
        self.leaseId = leaseId
        self.afterSequence = afterSequence
    }

    private static func validate(_ value: String, field: String) throws {
        guard !value.isEmpty, value.utf8.count <= 128, !value.contains("\0") else {
            throw SSHDaemonTerminalError.invalidConfiguration(field)
        }
    }
}

actor SSHDaemonTerminalLink: TerminalFabricTransport {
    nonisolated let frames: AsyncThrowingStream<TerminalFabricFrame, Error>

    private let session: SSHPTYSession
    private let continuation: AsyncThrowingStream<TerminalFabricFrame, Error>.Continuation
    private var buffer = Data()
    private var readTask: Task<Void, Never>?
    private var connected = false
    private var closed = false

    init(configuration: SSHDaemonTerminalConfiguration) {
        self.session = SSHPTYSession(configuration: configuration.ssh)
        let (stream, continuation) = AsyncThrowingStream<TerminalFabricFrame, Error>.makeStream()
        self.frames = stream
        self.continuation = continuation
    }

    func connect() async throws {
        guard !connected else { return }
        guard !closed else { throw SSHDaemonTerminalError.notConnected }
        do {
            try await session.connect()
        } catch {
            continuation.finish(throwing: error)
            throw error
        }
        connected = true
        readTask = Task { [weak self] in
            await self?.readFrames()
        }
    }

    func send(_ frame: TerminalFabricFrame) async throws {
        guard connected, !closed else { throw SSHDaemonTerminalError.notConnected }
        let data = try TerminalFabricCodec.encodeLengthPrefixed(frame)
        try await session.write(data)
    }

    func close() async {
        guard !closed else { return }
        closed = true
        connected = false
        readTask?.cancel()
        readTask = nil
        continuation.finish()
        await session.close()
    }

    private func readFrames() async {
        do {
            for try await data in session.output {
                let frames = try consume(data)
                for frame in frames {
                    continuation.yield(frame)
                }
            }
            continuation.finish()
        } catch is CancellationError {
            continuation.finish()
        } catch {
            continuation.finish(throwing: error)
        }
    }

    private func consume(_ data: Data) throws -> [TerminalFabricFrame] {
        buffer.append(data)
        var frames: [TerminalFabricFrame] = []
        while let frame = try TerminalFabricCodec.takeLengthPrefixedFrame(from: &buffer) {
            frames.append(frame)
        }
        return frames
    }
}
