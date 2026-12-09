import Foundation

final class IrohTerminalFabricTransport: PersistentTerminalTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var continuations: [UUID: AsyncStream<TerminalFabricFrame>.Continuation] = [:]
    private var started = false
    private var lastErrorStorage: Error?
    private var route: TerminalRouteDescriptor?
    private var relayPolicy: IrohRelayPolicy = .directOnly
    private var fabricTransport: IrohFabricTransport?
    private var connection: IrohFabricConnection?
    private var receiveTask: Task<Void, Never>?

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

    func configure(route: TerminalRouteDescriptor, relayPolicy: IrohRelayPolicy) throws {
        try route.validate()
        lock.lock()
        defer { lock.unlock() }
        if started, self.route == route, self.relayPolicy == relayPolicy { return }
        guard !started else { throw AirdeskdTransportError.alreadyConnected }
        self.route = route
        self.relayPolicy = relayPolicy
    }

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
        guard !started else {
            lock.unlock()
            return
        }
        started = true
        let route = self.route
        let relayPolicy = self.relayPolicy
        lock.unlock()

        guard let route else { return }
        let identitySeed = try IrohIdentityStore.loadOrCreate()
        let configuration = try IrohFabricConfiguration(
            alpn: Data(TerminalRouteDescriptor.alpn.utf8),
            relayPolicy: relayPolicy,
            identitySeed: identitySeed
        )
        let transport = IrohFabricTransport(configuration: configuration)
        do {
            _ = try await transport.start()
            let connection = try await transport.connect(ticket: route.ticket)
            guard connection.remoteEndpointID == route.endpointId else {
                connection.close()
                throw IrohFabricError.endpointIdentityMismatch
            }
            lock.lock()
            fabricTransport = transport
            self.connection = connection
            lock.unlock()
            let messages = connection.messages
            receiveTask = Task { [weak self] in
                for await message in messages {
                    guard !Task.isCancelled else { return }
                    if case .reliable(.terminal, let payload) = message {
                        self?.ingest(payload)
                    }
                }
            }
        } catch {
            await transport.close()
            lock.lock()
            started = false
            lock.unlock()
            throw error
        }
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
        let connection = self.connection
        lock.unlock()
        let payload = try TerminalFabricCodec.encode(frame)
        if let connection {
            try await connection.send(payload, channel: .terminal)
            return
        }
        guard let outbound else {
            throw AirdeskdTransportError.notConnected
        }
        try await outbound(payload)
    }

    func close() async {
        lock.lock()
        let continuations = Array(self.continuations.values)
        self.continuations.removeAll()
        let transport = fabricTransport
        fabricTransport = nil
        connection?.close()
        connection = nil
        let receiveTask = self.receiveTask
        self.receiveTask = nil
        started = false
        lock.unlock()
        receiveTask?.cancel()
        if let transport { await transport.close() }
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
