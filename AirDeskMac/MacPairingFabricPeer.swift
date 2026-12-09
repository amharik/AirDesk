import Combine
import Foundation

@MainActor
final class MacPairingFabricPeer: ObservableObject, AdPairLivePeer {
    enum State: String, Equatable {
        case stopped
        case starting
        case ready
        case connecting
        case connected
        case failed

        var title: String {
            switch self {
            case .stopped: return "Offline"
            case .starting: return "Starting"
            case .ready: return "Ready for pairing"
            case .connecting: return "Connecting"
            case .connected: return "Connected"
            case .failed: return "Unavailable"
            }
        }
    }

    @Published private(set) var state: State = .stopped
    @Published private(set) var endpointID = ""
    @Published private(set) var ticket = ""
    @Published private(set) var remoteEndpointID: String?
    @Published private(set) var connectedEndpointIDs: Set<String> = []
    @Published private(set) var lastError: String?

    var pairingState: AdPairLivePeerState {
        switch state {
        case .stopped: return .stopped
        case .starting: return .starting
        case .ready: return .ready
        case .connecting: return .connecting
        case .connected: return .connected
        case .failed: return .failed
        }
    }

    var onPairingMessage: ((Data) -> Void)?
    var onInputMessage: ((String, IrohFabricMessage) -> Void)?
    var onTerminalGrantMessage: ((String, Data) -> Void)?

    private let identitySeed: Data?
    private var transport: IrohFabricTransport?
    private var acceptTask: Task<Void, Never>?

    init(identitySeed: Data? = nil) {
        self.identitySeed = identitySeed
    }
    private var receiveTasks: [String: Task<Void, Never>] = [:]
    private var connections: [String: IrohFabricConnection] = [:]
    private var activeRemoteID: String?
    private var pairingRemoteID: String?
    private var pairingSendTails: [String: Task<Void, Never>] = [:]
    private var pairingSendTokens: [String: UUID] = [:]

    func start(relayPolicy: IrohRelayPolicy = .directOnly) async {
        guard state == .stopped || state == .failed else { return }
        state = .starting
        lastError = nil

        do {
            let seed = try identitySeed ?? IrohIdentityStore.loadOrCreate(
                serviceName: "com.airdesk.mac.iroh",
                accountName: "secret-key"
            )
            let configuration = try IrohFabricConfiguration(
                relayPolicy: relayPolicy,
                identitySeed: seed
            )
            let transport = IrohFabricTransport(configuration: configuration)
            let info: IrohFabricEndpointInfo
            do {
                info = try await transport.start()
            } catch {
                await transport.close()
                throw error
            }

            self.transport = transport
            endpointID = info.endpointID
            ticket = info.ticket
            state = .ready
            acceptTask = Task { @MainActor [weak self] in
                let incoming = await transport.incoming
                for await connection in incoming {
                    guard let self, !Task.isCancelled else { return }
                    self.adopt(connection)
                }
            }
        } catch {
            state = .failed
            lastError = error.localizedDescription
        }
    }

    func stop() async {
        acceptTask?.cancel()
        acceptTask = nil
        receiveTasks.values.forEach { $0.cancel() }
        receiveTasks.removeAll()
        pairingSendTails.values.forEach { $0.cancel() }
        pairingSendTails.removeAll()
        pairingSendTokens.removeAll()
        connections.values.forEach { $0.close() }
        connections.removeAll()
        connectedEndpointIDs = []
        activeRemoteID = nil
        pairingRemoteID = nil
        remoteEndpointID = nil

        let transport = self.transport
        self.transport = nil
        if let transport { await transport.close() }

        endpointID = ""
        ticket = ""
        state = .stopped
    }

    func connect(to ticket: String, expectedEndpointID: String? = nil) async throws {
        guard let transport else { throw IrohFabricError.notStarted }
        state = .connecting
        lastError = nil
        do {
            let connection = try await transport.connect(ticket: ticket)
            if let expectedEndpointID, connection.remoteEndpointID != expectedEndpointID {
                connection.close()
                throw IrohFabricError.endpointIdentityMismatch
            }
            pairingRemoteID = connection.remoteEndpointID
            adopt(connection)
        } catch {
            state = connections.isEmpty ? .ready : .connected
            lastError = error.localizedDescription
            throw error
        }
    }

    func isConnected(to endpointID: String) -> Bool {
        connections[endpointID] != nil
    }

    func disconnect(from endpointID: String) {
        guard let connection = connections.removeValue(forKey: endpointID) else { return }
        receiveTasks.removeValue(forKey: endpointID)?.cancel()
        cancelPairingSends(for: endpointID)
        connection.close()
        connectedEndpointIDs.remove(endpointID)
        if activeRemoteID == endpointID { activeRemoteID = connections.keys.sorted().first }
        if pairingRemoteID == endpointID { pairingRemoteID = nil }
        remoteEndpointID = activeRemoteID
        state = connections.isEmpty ? (transport == nil ? .stopped : .ready) : .connected
    }

    func retainConnections(to endpointIDs: Set<String>) {
        for remoteID in Array(connections.keys) where !endpointIDs.contains(remoteID) {
            disconnect(from: remoteID)
        }
    }

    func sendPairing(_ payload: Data) -> Bool {
        guard !payload.isEmpty,
              payload.count <= IrohFabricFrame.maximumReliablePayload,
              let remoteID = pairingRemoteID ?? activeRemoteID,
              let connection = connections[remoteID] else {
            return false
        }
        let token = UUID()
        let previous = pairingSendTails[remoteID]
        let task = Task { @MainActor [weak self] in
            _ = await previous?.value
            guard let self,
                  !Task.isCancelled,
                  self.connections[remoteID] === connection else {
                self?.finishPairingSend(remoteID, token: token)
                return
            }
            do {
                try await connection.send(payload, channel: .pairing)
            } catch {
                self.lastError = error.localizedDescription
            }
            self.finishPairingSend(remoteID, token: token)
        }
        pairingSendTails[remoteID] = task
        pairingSendTokens[remoteID] = token
        return true
    }

    func sendTerminalGrant(_ payload: Data, to endpointID: String) -> Bool {
        guard !payload.isEmpty,
              payload.count <= IrohFabricFrame.maximumReliablePayload,
              let connection = connections[endpointID] else { return false }
        Task { @MainActor [weak self] in
            guard let self, self.connections[endpointID] === connection else { return }
            do {
                try await connection.send(payload, channel: .terminalGrant)
            } catch {
                self.lastError = error.localizedDescription
            }
        }
        return true
    }

    private func adopt(_ connection: IrohFabricConnection) {
        let remoteID = connection.remoteEndpointID
        connections[remoteID] = connection
        connectedEndpointIDs.insert(remoteID)
        if activeRemoteID == nil { activeRemoteID = remoteID }
        remoteEndpointID = activeRemoteID
        state = .connected

        receiveTasks[remoteID]?.cancel()
        receiveTasks[remoteID] = Task { @MainActor [weak self, weak connection] in
            guard let connection else { return }
            for await message in connection.messages {
                guard let self else { return }
                switch message {
                case .reliable(let channel, let payload) where channel == .pairing:
                    self.activeRemoteID = remoteID
                    self.pairingRemoteID = remoteID
                    self.remoteEndpointID = remoteID
                    self.onPairingMessage?(payload)
                case .reliable(let channel, let payload) where channel == .terminalGrant:
                    self.onTerminalGrantMessage?(remoteID, payload)
                case .reliable(let channel, let payload) where channel == .inputEdges:
                    self.onInputMessage?(remoteID, .reliable(channel: channel, payload: payload))
                case .movement(let payload):
                    self.onInputMessage?(remoteID, .movement(payload))
                case .invalid(let reason):
                    self.lastError = reason
                default:
                    break
                }
            }
            self?.connectionEnded(remoteID)
        }
    }

    private func connectionEnded(_ remoteID: String) {
        guard connections.removeValue(forKey: remoteID) != nil else { return }
        connectedEndpointIDs.remove(remoteID)
        receiveTasks.removeValue(forKey: remoteID)?.cancel()
        cancelPairingSends(for: remoteID)
        if activeRemoteID == remoteID { activeRemoteID = connections.keys.sorted().first }
        if pairingRemoteID == remoteID { pairingRemoteID = nil }
        remoteEndpointID = activeRemoteID
        state = connections.isEmpty ? (transport == nil ? .stopped : .ready) : .connected
    }

    private func finishPairingSend(_ remoteID: String, token: UUID) {
        guard pairingSendTokens[remoteID] == token else { return }
        pairingSendTokens.removeValue(forKey: remoteID)
        pairingSendTails.removeValue(forKey: remoteID)
    }

    private func cancelPairingSends(for remoteID: String) {
        pairingSendTails.removeValue(forKey: remoteID)?.cancel()
        pairingSendTokens.removeValue(forKey: remoteID)
    }
}
