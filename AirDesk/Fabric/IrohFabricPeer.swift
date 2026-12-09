import Combine
import Foundation

@MainActor
final class IrohFabricPeer: ObservableObject {
    enum State: String, Sendable {
        case stopped
        case starting
        case ready
        case connecting
        case connected
        case failed

        var title: String {
            switch self {
            case .stopped: return "Stopped"
            case .starting: return "Starting"
            case .ready: return "Ready"
            case .connecting: return "Connecting"
            case .connected: return "Connected"
            case .failed: return "Failed"
            }
        }
    }

    @Published private(set) var state: State = .stopped
    @Published private(set) var endpointID: String = ""
    @Published private(set) var ticket: String = ""
    @Published private(set) var directAddresses: [String] = []
    @Published private(set) var relayURL: String?
    @Published private(set) var relayPolicyLabel: String = IrohRelayPolicy.directOnly.diagnosticsLabel
    @Published private(set) var remoteEndpointID: String?
    @Published private(set) var paths: [IrohFabricPath] = []
    @Published private(set) var lastError: String?
    @Published private(set) var connectionCount: Int = 0

    var adfpSenderRole: AirDesk_Protocol__SenderRole = .controller
    var adfpHeaderLifetimeMillis: UInt64 = 30_000
    var onInputEvent: ((InputEvent) -> Void)?
    var onMovementFrame: ((PackedMovementFrame) -> Void)?
    var onSyncEnvelope: ((Data) -> Void)?
    var onPairingMessage: ((Data) -> Void)?
    var onTerminalFrame: ((Data) -> Void)?
    var onTerminalGrantMessage: ((String, Data) -> Void)?
    var isTrustedPeerEndpoint: ((String) -> Bool)?
    var onPeerConnected: ((String) -> Void)?
    var onPeerDisconnected: ((String) -> Void)?

    var isConnected: Bool { activeConnection != nil }
    var selectedPath: IrohFabricPath? { paths.first { $0.isSelected } }

    private struct SendQueueKey: Hashable {
        let remoteID: String
        let channel: UInt8
    }

    private struct PendingTerminalGrant {
        let endpointID: String
        let continuation: CheckedContinuation<TerminalGrantResponse, Error>
        var timeoutTask: Task<Void, Never>?
    }

    private struct PendingMovement {
        let connection: IrohFabricConnection
        let payload: Data
    }

    private let identitySeed: Data?
    private var transport: IrohFabricTransport?
    private var acceptTask: Task<Void, Never>?
    private var connections: [String: IrohFabricConnection] = [:]
    private var receiveTasks: [String: Task<Void, Never>] = [:]
    private var activeRemoteID: String?
    private var pairingRemoteID: String?
    private var pairingAdmissionEnabled = false
    private var pairingAdmissionDeadline: Date?
    private var pairingAdmissionID: UUID?
    private var pairingAdmissionTask: Task<Void, Never>?
    private var pairingOnlyConnections = Set<String>()
    private var reliableSendTails: [SendQueueKey: Task<Void, Never>] = [:]
    private var reliableSendTokens: [SendQueueKey: UUID] = [:]
    private var reliableSendTasks: [SendQueueKey: [UUID: Task<Void, Never>]] = [:]
    private var pendingTerminalGrants: [String: PendingTerminalGrant] = [:]
    private var pendingMovements: [String: PendingMovement] = [:]
    private var movementSendTasks: [String: Task<Void, Never>] = [:]
    private var movementSendTokens: [String: UUID] = [:]
    private var diagnosticsTimer: Timer?

    init(identitySeed: Data? = nil) {
        self.identitySeed = identitySeed
    }

    deinit {
        diagnosticsTimer?.invalidate()
    }

    func start(relayPolicy: IrohRelayPolicy) async {
        switch state {
        case .starting, .ready, .connected, .connecting:
            return
        case .stopped, .failed:
            break
        }

        state = .starting
        lastError = nil
        relayPolicyLabel = relayPolicy.diagnosticsLabel

        do {
            let seed = try identitySeed ?? IrohIdentityStore.loadOrCreate()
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
            directAddresses = info.directAddresses
            relayURL = info.relayURL
            relayPolicyLabel = info.relayPolicy
            state = .ready
            startAcceptLoop(transport)
        } catch {
            state = .failed
            lastError = error.localizedDescription
        }
    }

    func stop() async {
        acceptTask?.cancel()
        acceptTask = nil
        cancelQueuedSends()
        failTerminalGrantRequests()
        stopDiagnosticsTimer()

        let connectedIDs = connections.keys.filter { !pairingOnlyConnections.contains($0) }
        for connection in connections.values {
            connection.close()
        }
        connections.removeAll()
        pairingOnlyConnections.removeAll()
        pairingAdmissionTask?.cancel()
        pairingAdmissionTask = nil
        pairingAdmissionID = nil
        pairingAdmissionEnabled = false
        pairingAdmissionDeadline = nil
        receiveTasks.values.forEach { $0.cancel() }
        receiveTasks.removeAll()
        activeRemoteID = nil
        pairingRemoteID = nil
        connectionCount = 0
        paths = []
        remoteEndpointID = nil
        connectedIDs.forEach { onPeerDisconnected?($0) }

        if let transport {
            await transport.close()
        }
        transport = nil
        endpointID = ""
        ticket = ""
        directAddresses = []
        relayURL = nil
        state = .stopped
    }

    func connect(to ticket: String, expectedEndpointID: String? = nil) async throws {
        guard let transport else { throw IrohFabricError.notStarted }
        let trimmed = ticket.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { throw IrohFabricError.invalidTicket }

        state = .connecting
        lastError = nil
        do {
            let connection = try await transport.connect(ticket: trimmed)
            if let expectedEndpointID, connection.remoteEndpointID != expectedEndpointID {
                connection.close()
                throw IrohFabricError.endpointIdentityMismatch
            }
            let pairingOnly = isTrustedPeerEndpoint?(connection.remoteEndpointID) != true
            guard !pairingOnly || (pairingAdmissionIsOpen && pairingOnlyConnections.isEmpty) else {
                connection.close()
                throw IrohFabricError.pairingAdmissionRequired
            }
            adopt(connection, isOutgoing: true, pairingOnly: pairingOnly)
        } catch {
            state = transportStateAfterFailure()
            lastError = error.localizedDescription
            throw error
        }
    }

    func isConnected(to endpointID: String) -> Bool {
        connections[endpointID] != nil
    }

    func beginPairingAdmission(until deadline: Date? = nil) {
        endPairingAdmission()
        let admissionID = UUID()
        pairingAdmissionID = admissionID
        pairingAdmissionEnabled = true
        pairingAdmissionDeadline = deadline
        guard let deadline else { return }

        let delay = max(0, deadline.timeIntervalSinceNow)
        let nanoseconds = UInt64(min(delay, 86_400) * 1_000_000_000)
        pairingAdmissionTask = Task { @MainActor [weak self] in
            if nanoseconds > 0 {
                try? await Task.sleep(nanoseconds: nanoseconds)
            }
            guard !Task.isCancelled, self?.pairingAdmissionID == admissionID else { return }
            self?.endPairingAdmission()
        }
    }

    func promotePairingPeerToTrusted() {
        guard let endpointID = pairingRemoteID,
              pairingOnlyConnections.contains(endpointID),
              isTrustedPeerEndpoint?(endpointID) == true else { return }
        pairingOnlyConnections.remove(endpointID)
        if activeRemoteID == nil {
            activeRemoteID = endpointID
        }
        refreshDiagnostics()
        onPeerConnected?(endpointID)
    }

    func endPairingAdmission() {
        pairingAdmissionTask?.cancel()
        pairingAdmissionTask = nil
        pairingAdmissionID = nil
        pairingAdmissionEnabled = false
        pairingAdmissionDeadline = nil
        let untrusted = pairingOnlyConnections.filter {
            isTrustedPeerEndpoint?($0) != true
        }
        for endpointID in untrusted {
            connections[endpointID]?.close()
            removeConnection(endpointID)
        }
    }

    func disconnect(from endpointID: String) {
        guard let connection = connections[endpointID] else { return }
        cancelQueuedSends(for: endpointID)
        connection.close()
        removeConnection(endpointID)
    }

    func disconnect() {
        cancelQueuedSends()
        failTerminalGrantRequests()
        let connectedIDs = connections.keys.filter { !pairingOnlyConnections.contains($0) }
        for connection in connections.values {
            connection.close()
        }
        connections.removeAll()
        pairingOnlyConnections.removeAll()
        pairingAdmissionTask?.cancel()
        pairingAdmissionTask = nil
        pairingAdmissionID = nil
        pairingAdmissionEnabled = false
        pairingAdmissionDeadline = nil
        receiveTasks.values.forEach { $0.cancel() }
        receiveTasks.removeAll()
        activeRemoteID = nil
        pairingRemoteID = nil
        connectionCount = 0
        paths = []
        remoteEndpointID = nil
        connectedIDs.forEach { onPeerDisconnected?($0) }
        stopDiagnosticsTimer()
        state = transport == nil ? .stopped : .ready
    }

    @discardableResult
    func sendInput(_ event: InputEvent) -> Bool {
        guard let remoteID = activeRemoteID,
              isTrustedPeerEndpoint?(remoteID) == true,
              let connection = connections[remoteID] else { return false }

        let packet: IrohFabricInputPacket
        do {
            let header = ADFPHeader(
                messageId: UUID().uuidString.lowercased(),
                senderDeviceId: endpointID,
                senderRole: adfpSenderRole,
                correlationId: event.sessionId,
                idempotencyKey: "\(event.sessionId):\(event.generation ?? 0):\(event.seq)",
                expiresAtEpochMillis: UInt64(Date().timeIntervalSince1970 * 1000) + adfpHeaderLifetimeMillis,
                cancellationId: nil
            )
            packet = try IrohFabricInputCodec.encode(event, header: header)
        } catch {
            lastError = error.localizedDescription
            return false
        }

        if packet.channel == .movement {
            enqueueMovement(packet.payload, on: connection, remoteID: remoteID)
        } else {
            enqueueReliableSend(packet.payload, channel: packet.channel, on: connection, remoteID: remoteID)
        }
        return true
    }

    @discardableResult
    func sendSync(_ payload: Data) -> Bool {
        sendReliable(payload, channel: .sync)
    }

    @discardableResult
    func sendSync(_ payload: Data, to remoteEndpointID: String) -> Bool {
        sendReliable(payload, channel: .sync, to: remoteEndpointID)
    }

    @discardableResult
    func sendTerminal(_ payload: Data) -> Bool {
        sendReliable(payload, channel: .terminal)
    }

    func requestTerminalGrant(
        _ request: TerminalGrantRequest,
        from endpointID: String
    ) async throws -> TerminalGrantResponse {
        guard isTrustedPeerEndpoint?(endpointID) == true,
              connections[endpointID] != nil else {
            throw TerminalGrantExchangeError.peerMismatch
        }
        let payload = try TerminalGrantExchangeMessage.request(request).encode()
        return try await withCheckedThrowingContinuation { continuation in
            guard pendingTerminalGrants[request.requestId] == nil else {
                continuation.resume(throwing: TerminalGrantExchangeError.invalidMessage)
                return
            }
            pendingTerminalGrants[request.requestId] = PendingTerminalGrant(
                endpointID: endpointID,
                continuation: continuation
            )
            guard sendReliable(payload, channel: .terminalGrant, to: endpointID) else {
                resolveTerminalGrant(
                    request.requestId,
                    result: .failure(TerminalGrantExchangeError.routeUnavailable)
                )
                return
            }
            pendingTerminalGrants[request.requestId]?.timeoutTask = Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 15_000_000_000)
                guard !Task.isCancelled else { return }
                self?.resolveTerminalGrant(
                    request.requestId,
                    result: .failure(TerminalGrantExchangeError.timedOut)
                )
            }
        }
    }

    func sendPairing(_ payload: Data) -> Bool {
        sendReliable(payload, channel: .pairing, to: pairingRemoteID ?? activeRemoteID)
    }

    private func sendReliable(
        _ payload: Data,
        channel: IrohFabricChannel,
        to remoteID: String? = nil
    ) -> Bool {
        guard let remoteID = remoteID ?? activeRemoteID,
              let connection = connections[remoteID],
              canSend(channel: channel, to: remoteID) else {
            return false
        }
        guard !payload.isEmpty, payload.count <= IrohFabricFrame.maximumReliablePayload else {
            lastError = IrohFabricError.frameTooLarge.localizedDescription
            return false
        }

        enqueueReliableSend(payload, channel: channel, on: connection, remoteID: remoteID)
        return true
    }

    private func enqueueReliableSend(
        _ payload: Data,
        channel: IrohFabricChannel,
        on connection: IrohFabricConnection,
        remoteID: String
    ) {
        let queueChannel = channel == .control || channel == .inputEdges
            ? UInt8.max
            : channel.rawValue
        let key = SendQueueKey(remoteID: remoteID, channel: queueChannel)
        let token = UUID()
        let previous = reliableSendTails[key]
        let task = Task { @MainActor [weak self] in
            _ = await previous?.value
            guard !Task.isCancelled,
                  self?.canSend(channel: channel, to: remoteID) == true else {
                self?.finishReliableSend(key, token: token)
                return
            }
            do {
                try await connection.send(payload, channel: channel)
            } catch {
                if !Task.isCancelled {
                    self?.lastError = error.localizedDescription
                }
            }
            self?.finishReliableSend(key, token: token)
        }
        reliableSendTails[key] = task
        reliableSendTokens[key] = token
        reliableSendTasks[key, default: [:]][token] = task
    }

    private func enqueueMovement(
        _ payload: Data,
        on connection: IrohFabricConnection,
        remoteID: String
    ) {
        pendingMovements[remoteID] = PendingMovement(connection: connection, payload: payload)
        guard movementSendTasks[remoteID] == nil else { return }

        let token = UUID()
        movementSendTokens[remoteID] = token
        movementSendTasks[remoteID] = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                guard let self,
                      let pending = self.pendingMovements.removeValue(forKey: remoteID) else {
                    break
                }
                guard self.isTrustedPeerEndpoint?(remoteID) == true else { continue }
                do {
                    try await pending.connection.send(pending.payload, channel: .movement)
                } catch {
                    if !Task.isCancelled {
                        self.lastError = error.localizedDescription
                    }
                }
            }
            self?.finishMovementSend(remoteID, token: token)
        }
    }

    private func finishReliableSend(_ key: SendQueueKey, token: UUID) {
        reliableSendTasks[key]?.removeValue(forKey: token)
        if reliableSendTasks[key]?.isEmpty == true {
            reliableSendTasks.removeValue(forKey: key)
        }
        guard reliableSendTokens[key] == token else { return }
        reliableSendTokens.removeValue(forKey: key)
        reliableSendTails.removeValue(forKey: key)
    }

    private func finishMovementSend(_ remoteID: String, token: UUID) {
        guard movementSendTokens[remoteID] == token else { return }
        movementSendTokens.removeValue(forKey: remoteID)
        movementSendTasks.removeValue(forKey: remoteID)
    }

    private func cancelQueuedSends(for remoteID: String? = nil) {
        for key in Array(reliableSendTasks.keys)
        where remoteID == nil || key.remoteID == remoteID {
            reliableSendTasks[key]?.values.forEach { $0.cancel() }
            reliableSendTasks.removeValue(forKey: key)
            reliableSendTails.removeValue(forKey: key)
            reliableSendTokens.removeValue(forKey: key)
        }
        for id in Array(movementSendTasks.keys)
        where remoteID == nil || id == remoteID {
            movementSendTasks.removeValue(forKey: id)?.cancel()
            movementSendTokens.removeValue(forKey: id)
            pendingMovements.removeValue(forKey: id)
        }
    }

    private var activeConnection: IrohFabricConnection? {
        guard let activeRemoteID else { return nil }
        return connections[activeRemoteID]
    }

    private func startAcceptLoop(_ transport: IrohFabricTransport) {
        acceptTask = Task { @MainActor [weak self] in
            let incoming = await transport.incoming
            for await connection in incoming {
                guard let self else { return }
                let isTrusted = self.isTrustedPeerEndpoint?(connection.remoteEndpointID) == true
                let pairingOnly = !isTrusted
                    && self.pairingAdmissionIsOpen
                    && self.pairingOnlyConnections.isEmpty
                guard isTrusted || pairingOnly else {
                    connection.close()
                    continue
                }
                self.adopt(connection, isOutgoing: false, pairingOnly: pairingOnly)
            }
        }
    }

    private func adopt(
        _ connection: IrohFabricConnection,
        isOutgoing: Bool,
        pairingOnly: Bool = false
    ) {
        let id = connection.remoteEndpointID
        connections[id] = connection
        if !pairingOnly, (activeRemoteID == nil || isOutgoing) {
            activeRemoteID = id
        }
        if isOutgoing || pairingOnly {
            pairingRemoteID = id
        }
        if pairingOnly {
            pairingOnlyConnections.insert(id)
        }
        connectionCount = connections.count
        state = .connected
        refreshDiagnostics()
        startDiagnosticsTimer()
        if !pairingOnly {
            onPeerConnected?(id)
        }

        receiveTasks[id]?.cancel()
        receiveTasks[id] = Task { @MainActor [weak self, weak connection] in
            guard let connection else { return }
            for await message in connection.messages {
                guard let self else { return }
                self.handle(message, from: id)
            }
            self?.removeConnection(id)
        }
    }

    private func handle(_ message: IrohFabricMessage, from remoteID: String) {
        if isTrustedPeerEndpoint?(remoteID) != true {
            guard pairingOnlyConnections.contains(remoteID),
                  pairingAdmissionIsOpen,
                  case .reliable(.pairing, let payload) = message else {
                connections[remoteID]?.close()
                removeConnection(remoteID)
                return
            }
            pairingRemoteID = remoteID
            onPairingMessage?(payload)
            return
        }

        switch message {
        case .invalid(let reason):
            lastError = reason
        case .reliable(let channel, let payload):
            if channel == .sync {
                onSyncEnvelope?(payload)
                return
            }
            if channel == .pairing {
                pairingRemoteID = remoteID
                onPairingMessage?(payload)
                return
            }
            if channel == .terminal {
                onTerminalFrame?(payload)
                return
            }
            if channel == .terminalGrant {
                onTerminalGrantMessage?(remoteID, payload)
                resolveTerminalGrantMessage(payload, from: remoteID)
                return
            }
            do {
                guard let event = try IrohFabricInputCodec.decodeReliable(message) else { return }
                onInputEvent?(event)
            } catch {
                lastError = error.localizedDescription
            }
        case .movement(let payload):
            do {
                onMovementFrame?(try PackedMovementFrame.decode(payload))
            } catch {
                lastError = error.localizedDescription
            }
        }
    }

    private func resolveTerminalGrantMessage(_ payload: Data, from endpointID: String) {
        guard let message = try? TerminalGrantExchangeMessage.decode(payload) else { return }
        switch message {
        case .grant(let response):
            guard pendingTerminalGrants[response.requestId]?.endpointID == endpointID else { return }
            resolveTerminalGrant(response.requestId, result: .success(response))
        case .refusal(let refusal):
            guard pendingTerminalGrants[refusal.requestId]?.endpointID == endpointID else { return }
            resolveTerminalGrant(
                refusal.requestId,
                result: .failure(TerminalGrantExchangeError.providerRefused(refusal.message))
            )
        case .request:
            break
        }
    }

    private func resolveTerminalGrant(
        _ requestID: String,
        result: Result<TerminalGrantResponse, Error>
    ) {
        guard let pending = pendingTerminalGrants.removeValue(forKey: requestID) else { return }
        pending.timeoutTask?.cancel()
        pending.continuation.resume(with: result)
    }

    private func failTerminalGrantRequests(endpointID: String? = nil) {
        let requestIDs = pendingTerminalGrants.compactMap { requestID, pending in
            endpointID == nil || pending.endpointID == endpointID ? requestID : nil
        }
        for requestID in requestIDs {
            resolveTerminalGrant(
                requestID,
                result: .failure(TerminalGrantExchangeError.peerMismatch)
            )
        }
    }

    private func removeConnection(_ id: String) {
        guard connections.removeValue(forKey: id) != nil else { return }
        for requestID in pendingTerminalGrants.compactMap({
            $0.value.endpointID == id ? $0.key : nil
        }) {
            resolveTerminalGrant(
                requestID,
                result: .failure(TerminalGrantExchangeError.peerMismatch)
            )
        }
        let wasPairingOnly = pairingOnlyConnections.remove(id) != nil
        cancelQueuedSends(for: id)
        receiveTasks.removeValue(forKey: id)?.cancel()
        connectionCount = connections.count
        if activeRemoteID == id {
            activeRemoteID = connections.keys
                .filter { !pairingOnlyConnections.contains($0) }
                .sorted()
                .first
        }
        if pairingRemoteID == id {
            pairingRemoteID = nil
        }
        refreshDiagnostics()
        if !wasPairingOnly {
            onPeerDisconnected?(id)
        }
        if connections.isEmpty {
            stopDiagnosticsTimer()
            state = transport == nil ? .stopped : .ready
        }
    }

    private var pairingAdmissionIsOpen: Bool {
        guard pairingAdmissionEnabled else { return false }
        return pairingAdmissionDeadline.map { $0 > Date() } ?? true
    }

    private func canSend(channel: IrohFabricChannel, to remoteID: String) -> Bool {
        if isTrustedPeerEndpoint?(remoteID) == true {
            return true
        }
        return channel == .pairing
            && pairingOnlyConnections.contains(remoteID)
            && pairingAdmissionIsOpen
    }

    private func refreshDiagnostics() {
        let connection = pairingRemoteID.flatMap { connections[$0] }
            ?? activeConnection
        guard let connection else {
            paths = []
            remoteEndpointID = nil
            return
        }
        let diagnostics = connection.diagnostics()
        paths = diagnostics.paths
        remoteEndpointID = diagnostics.remoteEndpointID
    }

    private func startDiagnosticsTimer() {
        guard diagnosticsTimer == nil else { return }
        diagnosticsTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.refreshDiagnostics()
            }
        }
    }

    private func stopDiagnosticsTimer() {
        diagnosticsTimer?.invalidate()
        diagnosticsTimer = nil
    }

    private func transportStateAfterFailure() -> State {
        transport == nil ? .failed : .ready
    }
}

extension IrohFabricPeer: AdPairLivePeer {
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
}
