import Foundation

final class IrohTerminalFabricTransport: PersistentTerminalTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var continuations: [UUID: AsyncStream<TerminalFabricFrame>.Continuation] = [:]
    private var started = false
    private var lastErrorStorage: Error?

    var lastError: Error? {
        get {
            lock.lock()
            defer { lock.unlock() }
            return lastErrorStorage
        }
        set {
            lock.lock()
            lastErrorStorage = newValue
            lock.unlock()
        }
    }

    var outbound: ((Data) async throws -> Void)?

    func ingest(_ payload: Data) {
        guard let frame = try? TerminalFabricCodec.decode(payload) else {
            lastError = TerminalFabricError.wrongPayload
            return
        }
        lock.lock()
        let continuations = Array(self.continuations.values)
        lock.unlock()
        for continuation in continuations {
            continuation.yield(frame)
        }
    }

    func connect() async throws {
        lock.lock()
        started = true
        lock.unlock()
    }

    func frames() -> AsyncStream<TerminalFabricFrame> {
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

    func send(_ frame: TerminalFabricFrame) async throws {
        lock.lock()
        let outbound = self.outbound
        lock.unlock()
        guard let outbound else {
            throw AirdeskdTransportError.notConnected
        }
        try await outbound(TerminalFabricCodec.encode(frame))
    }

    func close() async {
        lock.lock()
        let continuations = Array(self.continuations.values)
        self.continuations.removeAll()
        lock.unlock()
        for continuation in continuations {
            continuation.finish()
        }
    }

    private func removeContinuation(_ id: UUID) {
        lock.lock()
        continuations.removeValue(forKey: id)
        lock.unlock()
    }
}
