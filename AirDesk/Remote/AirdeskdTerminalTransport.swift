import Foundation
import Network

enum AirdeskdTransportError: Error, Equatable {
    case notConnected
    case cancelled
    case alreadyConnected
}

final class ResumeOnceBox: @unchecked Sendable {
    private let lock = NSLock()
    private var continuation: CheckedContinuation<Void, Error>?

    func resume(_ continuation: CheckedContinuation<Void, Error>, with result: Result<Void, Error>) {
        lock.lock()
        let pending = self.continuation
        self.continuation = nil
        lock.unlock()
        guard pending != nil else { return }
        switch result {
        case .success: continuation.resume()
        case .failure(let error): continuation.resume(throwing: error)
        }
    }
}

protocol TerminalByteTransport: Sendable {
    func connect() async throws
    func sendBytes(_ data: Data) async throws
    func bytes() -> AsyncStream<Data>
    func close() async
}

final class FabricFrameChannel: @unchecked Sendable {
    private let byteTransport: any TerminalByteTransport
    private let stateLock = NSLock()
    private var continuations: [UUID: AsyncStream<TerminalFabricFrame>.Continuation] = [:]
    private var buffer = Data()
    private var started = false
    private var pumpTask: Task<Void, Never>?
    private var lastErrorStorage: Error?

    var lastError: Error? {
        get {
            stateLock.lock()
            defer { stateLock.unlock() }
            return lastErrorStorage
        }
        set {
            stateLock.lock()
            lastErrorStorage = newValue
            stateLock.unlock()
        }
    }

    init(byteTransport: any TerminalByteTransport) {
        self.byteTransport = byteTransport
    }

    func connect() async throws {
        stateLock.lock()
        if started {
            stateLock.unlock()
            return
        }
        started = true
        stateLock.unlock()
        try await byteTransport.connect()
        pumpTask = Task { [weak self] in
            await self?.pump()
        }
    }

    func frames() -> AsyncStream<TerminalFabricFrame> {
        AsyncStream { continuation in
            let id = UUID()
            stateLock.lock()
            continuations[id] = continuation
            stateLock.unlock()
            continuation.onTermination = { [weak self] _ in
                self?.removeContinuation(id)
            }
        }
    }

    func send(_ frame: TerminalFabricFrame) async throws {
        let encoded = try TerminalFabricCodec.encodeLengthPrefixed(frame)
        try await byteTransport.sendBytes(encoded)
    }

    func close() async {
        pumpTask?.cancel()
        pumpTask = nil
        await byteTransport.close()
        stateLock.lock()
        let continuations = Array(self.continuations.values)
        self.continuations.removeAll()
        stateLock.unlock()
        for continuation in continuations {
            continuation.finish()
        }
    }

    private func pump() async {
        for await chunk in byteTransport.bytes() {
            stateLock.lock()
            buffer.append(chunk)
            var decoded: [TerminalFabricFrame] = []
            do {
                while let frame = try TerminalFabricCodec.takeLengthPrefixedFrame(from: &buffer) {
                    decoded.append(frame)
                }
            } catch {
                stateLock.unlock()
                lastError = error
                finishAll()
                return
            }
            stateLock.unlock()
            for frame in decoded {
                for continuation in currentContinuations() {
                    continuation.yield(frame)
                }
            }
        }
    }

    private func currentContinuations() -> [AsyncStream<TerminalFabricFrame>.Continuation] {
        stateLock.lock()
        defer { stateLock.unlock() }
        return Array(continuations.values)
    }

    private func removeContinuation(_ id: UUID) {
        stateLock.lock()
        continuations.removeValue(forKey: id)
        stateLock.unlock()
    }

    private func finishAll() {
        let continuations = currentContinuations()
        for continuation in continuations {
            continuation.finish()
        }
    }
}

extension FabricFrameChannel: PersistentTerminalTransport {}

final class AirdeskdTerminalTransport: TerminalByteTransport, @unchecked Sendable {
    private let socketPath: String
    private let lock = NSLock()
    private var connection: NWConnection?
    private var continuations: [UUID: AsyncStream<Data>.Continuation] = [:]

    init(socketPath: String) {
        self.socketPath = socketPath
    }

    func connect() async throws {
        let endpoint = NWEndpoint.unix(path: socketPath)
        let connection = NWConnection(to: endpoint, using: .tcp)
        lock.lock()
        self.connection = connection
        lock.unlock()
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            let resumeBox = ResumeOnceBox()
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    resumeBox.resume(continuation, with: .success(()))
                case .failed(let error):
                    resumeBox.resume(continuation, with: .failure(error))
                case .cancelled:
                    resumeBox.resume(continuation, with: .failure(AirdeskdTransportError.cancelled))
                default:
                    break
                }
            }
            connection.start(queue: .global(qos: .userInitiated))
        }
        receiveLoop(connection)
    }

    func sendBytes(_ data: Data) async throws {
        let connection = try requireConnection()
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            connection.send(content: data, completion: .contentProcessed { error in
                if let error {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume()
                }
            })
        }
    }

    func bytes() -> AsyncStream<Data> {
        AsyncStream { continuation in
            let id = UUID()
            lock.lock()
            continuations[id] = continuation
            lock.unlock()
            continuation.onTermination = { [weak self] _ in
                self?.removeContinuation(id)
            }
        }
    }

    func close() async {
        lock.lock()
        let continuations = Array(self.continuations.values)
        self.continuations.removeAll()
        let connection = self.connection
        self.connection = nil
        lock.unlock()
        connection?.cancel()
        for continuation in continuations {
            continuation.finish()
        }
    }

    private func requireConnection() throws -> NWConnection {
        guard let connection else {
            throw AirdeskdTransportError.notConnected
        }
        return connection
    }

    private func removeContinuation(_ id: UUID) {
        lock.lock()
        continuations.removeValue(forKey: id)
        lock.unlock()
    }

    private func receiveLoop(_ connection: NWConnection) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 256 * 1_024) { [weak self] data, _, isComplete, error in
            if let data, !data.isEmpty {
                self?.yieldData(data)
            }
            if error != nil || (isComplete && data == nil) {
                self?.finishDataStreams()
                return
            }
            self?.receiveLoop(connection)
        }
    }

    private func yieldData(_ data: Data) {
        lock.lock()
        let continuations = Array(self.continuations.values)
        lock.unlock()
        for continuation in continuations {
            continuation.yield(data)
        }
    }

    private func finishDataStreams() {
        lock.lock()
        let continuations = Array(self.continuations.values)
        lock.unlock()
        for continuation in continuations {
            continuation.finish()
        }
    }
}
