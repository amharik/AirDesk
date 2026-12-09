import Combine
import Foundation

@MainActor
final class MacPairingModel: ObservableObject {
    @Published private(set) var setupError: String?
    @Published private(set) var transportState: MacPairingFabricPeer.State = .stopped
    @Published private(set) var pairingState: AdPairLiveSession.State = .idle
    @Published private(set) var inviteCode: String?
    @Published private(set) var shortAuthenticationString: String?
    @Published private(set) var pairingError: String?
    @Published private(set) var deviceId: String?
    @Published private(set) var pairedPeers: [PairedPeerRecord] = []
    @Published private(set) var connectedPeerDeviceIDs: Set<String> = []
    @Published private(set) var reconnectingPeerDeviceIDs: Set<String> = []
    @Published private(set) var reconnectErrorByDeviceID: [String: String] = [:]
    @Published private(set) var remoteControlDeviceID: String?

    private let identityStore: DeviceIdentityStore
    private let workspaceIdProvider: () -> String?
    private let terminalRouteProvider: () -> TerminalRouteDescriptor?
    private var terminalGrantIssuer: MacTerminalGrantIssuer?
    private weak var runtime: MacWanixRuntime?
    private var remoteInputController: MacRemoteInputController?
    private let reconnectStore: TrustedPeerReconnectStore
    private(set) var registry: DeviceRegistry?
    private(set) var peer: MacPairingFabricPeer?
    private(set) var session: AdPairLiveSession?
    private var cancellables = Set<AnyCancellable>()

    init(
        identityStore: DeviceIdentityStore? = nil,
        registry: DeviceRegistry? = nil,
        peer: MacPairingFabricPeer? = nil,
        reconnectStore: TrustedPeerReconnectStore? = nil,
        runtime: MacWanixRuntime? = nil,
        workspaceIdProvider: @escaping () -> String? = { nil },
        terminalRouteProvider: @escaping () -> TerminalRouteDescriptor? = { nil }
    ) {
        let identityStore = identityStore ?? DeviceIdentityStore(
            secretStore: KeychainDeviceIdentitySecretStore(
                service: "com.airdesk.mac.identity",
                account: "device-identity-v1"
            )
        )
        self.identityStore = identityStore
        self.workspaceIdProvider = workspaceIdProvider
        self.terminalRouteProvider = terminalRouteProvider
        self.reconnectStore = reconnectStore ?? TrustedPeerReconnectStore(
            storage: KeychainTrustedPeerReconnectSecretStorage(
                service: "com.airdesk.mac.fabric.trusted-peer"
            )
        )

        do {
            let identity = try identityStore.loadOrCreate()
            terminalGrantIssuer = MacTerminalGrantIssuer(identity: identity)
            let registry: DeviceRegistry
            if let suppliedRegistry = registry {
                registry = suppliedRegistry
            } else {
                registry = try DeviceRegistry.applicationSupport()
            }
            let peer = peer ?? MacPairingFabricPeer()
            let session = AdPairLiveSession(
                role: .host,
                identity: identity,
                peer: peer,
                registry: registry,
                relayPolicy: .directOnly,
                peerDisplayLabel: "Mac workspace host"
            )

            self.registry = registry
            self.peer = peer
            self.session = session
            self.runtime = runtime
            let remoteInputController = runtime.map { MacRemoteInputController(registry: registry, runtime: $0) }
            self.remoteInputController = remoteInputController
            if let remoteInputController {
                peer.onInputMessage = { [weak remoteInputController] endpointID, message in
                    remoteInputController?.receive(endpointID: endpointID, message: message)
                }
            }
            peer.onTerminalGrantMessage = { [weak self] endpointID, payload in
                self?.handleTerminalGrantExchange(payload, from: endpointID)
            }
            deviceId = identity.deviceId
            pairedPeers = registry.peers

            session.$state
                .combineLatest(
                    session.$code,
                    session.$shortAuthenticationString,
                    session.$lastError
                )
                .sink { [weak self] state, code, sas, error in
                    self?.pairingState = state
                    self?.inviteCode = code
                    self?.shortAuthenticationString = sas
                    self?.pairingError = error
                    self?.refreshPairedPeers()
                }
                .store(in: &cancellables)
            peer.$state
                .sink { [weak self] state in self?.transportState = state }
                .store(in: &cancellables)
            peer.$connectedEndpointIDs
                .sink { [weak self] endpointIDs in
                    self?.remoteInputController?.updateConnectedEndpoints(endpointIDs)
                    self?.refreshConnectedPeers()
                }
                .store(in: &cancellables)
            runtime?.$state
                .sink { [weak self] state in
                    if state != .running { self?.reclaimRemoteControl() }
                }
                .store(in: &cancellables)

            refreshConnectedPeers()
            if registry.peers.contains(where: { $0.trustState == .trusted }) {
                Task { @MainActor [weak self] in
                    await Task.yield()
                    await self?.reconnectTrustedPeers()
                }
            }
        } catch {
            setupError = error.localizedDescription
        }
    }

    func startPairing() {
        guard let peer, let session else {
            pairingError = setupError ?? "Mac pairing is unavailable."
            return
        }
        if session.state != .idle { session.cancel() }
        pairingError = nil

        Task { @MainActor [weak self] in
            await peer.start(relayPolicy: .directOnly)
            guard peer.state != .failed else {
                self?.pairingError = peer.lastError ?? "The direct Iroh endpoint could not start."
                return
            }
            do {
                try await session.startHost(mode: .qrSecret, expiresIn: 60)
            } catch {
                self?.pairingError = error.localizedDescription
            }
        }
    }

    func stopPairing() {
        session?.cancel()
        pairingError = nil
        let trustedEndpointIDs = Set((registry?.peers ?? []).compactMap { record in
            record.trustState == .trusted ? record.endpointId : nil
        })
        peer?.retainConnections(to: trustedEndpointIDs)
        guard trustedEndpointIDs.isEmpty else { return }
        Task { @MainActor [weak self] in
            await self?.peer?.stop()
        }
    }

    func confirmTrust(using enteredCode: String) {
        guard let session else { return }
        let deviceId = session.peerDeviceId
        let endpointID = session.remoteEndpointID
        let ticket = session.peerEndpointTicket
        do {
            _ = try session.confirmShortAuthenticationString(enteredCode)
            pairingError = nil
            guard let deviceId,
                  let endpointID,
                  let record = registry?.peer(deviceId: deviceId),
                  record.trustState == .trusted,
                  record.endpointId == endpointID else {
                pairingError = "Device trust was saved, but its endpoint could not be matched for reconnection."
                refreshPairedPeers()
                return
            }
            guard let ticket else {
                pairingError = "Device trust was saved, but no reconnect ticket was provided. Pair again to restore reconnection."
                refreshPairedPeers()
                return
            }
            do {
                try reconnectStore.save(ticket: ticket, deviceId: deviceId, endpointId: endpointID)
            } catch {
                pairingError = "Device trust was saved, but reconnect information could not be stored: \(error.localizedDescription)"
            }
            refreshPairedPeers()
        } catch {
            pairingError = error.localizedDescription
        }
    }

    func reconnect(_ record: PairedPeerRecord) async {
        guard let peer,
              let currentRecord = registry?.peer(deviceId: record.deviceId),
              currentRecord.trustState == .trusted,
              let endpointID = currentRecord.endpointId,
              !endpointID.isEmpty else { return }
        guard !peer.isConnected(to: endpointID) else {
            reconnectErrorByDeviceID.removeValue(forKey: record.deviceId)
            refreshConnectedPeers()
            return
        }
        guard !reconnectingPeerDeviceIDs.contains(record.deviceId) else { return }

        reconnectingPeerDeviceIDs.insert(record.deviceId)
        reconnectErrorByDeviceID.removeValue(forKey: record.deviceId)
        defer {
            reconnectingPeerDeviceIDs.remove(record.deviceId)
            refreshConnectedPeers()
        }

        do {
            guard let ticket = try reconnectStore.ticket(
                deviceId: record.deviceId,
                expectedEndpointId: endpointID
            ) else {
                reconnectErrorByDeviceID[record.deviceId] = "No saved reconnect ticket. Pair this device again to refresh it."
                return
            }
            await peer.start(relayPolicy: .directOnly)
            guard peer.state == .ready || peer.state == .connected else {
                reconnectErrorByDeviceID[record.deviceId] = peer.lastError ?? "The direct Iroh endpoint could not start."
                return
            }
            guard registry?.isTrusted(deviceId: record.deviceId) == true else { return }
            try await peer.connect(to: ticket, expectedEndpointID: endpointID)
            guard registry?.isTrusted(deviceId: record.deviceId) == true else {
                peer.disconnect(from: endpointID)
                return
            }
            reconnectErrorByDeviceID.removeValue(forKey: record.deviceId)
        } catch {
            reconnectErrorByDeviceID[record.deviceId] = error.localizedDescription
        }
    }

    func disconnect(_ record: PairedPeerRecord) {
        remoteInputController?.revokeControl(deviceID: record.deviceId)
        if remoteControlDeviceID == record.deviceId { remoteControlDeviceID = nil }
        if let endpointID = record.endpointId {
            peer?.disconnect(from: endpointID)
        }
        reconnectErrorByDeviceID.removeValue(forKey: record.deviceId)
        refreshConnectedPeers()
    }

    func revoke(_ record: PairedPeerRecord) {
        do {
            _ = try registry?.revoke(
                deviceId: record.deviceId,
                reason: "Revoked from the Mac workspace host"
            )
            reconnectStore.remove(deviceId: record.deviceId)
            remoteInputController?.revokeControl(deviceID: record.deviceId)
            if remoteControlDeviceID == record.deviceId { remoteControlDeviceID = nil }
            if let endpointID = record.endpointId {
                peer?.disconnect(from: endpointID)
            }
            reconnectErrorByDeviceID.removeValue(forKey: record.deviceId)
            refreshPairedPeers()
        } catch {
            pairingError = error.localizedDescription
        }
    }

    func remove(_ record: PairedPeerRecord) {
        do {
            try registry?.remove(deviceId: record.deviceId)
            reconnectStore.remove(deviceId: record.deviceId)
            remoteInputController?.revokeControl(deviceID: record.deviceId)
            if remoteControlDeviceID == record.deviceId { remoteControlDeviceID = nil }
            if let endpointID = record.endpointId {
                peer?.disconnect(from: endpointID)
            }
            reconnectErrorByDeviceID.removeValue(forKey: record.deviceId)
            refreshPairedPeers()
        } catch {
            pairingError = error.localizedDescription
        }
    }

    func isConnected(_ record: PairedPeerRecord) -> Bool {
        connectedPeerDeviceIDs.contains(record.deviceId)
    }

    func issueTerminalGrant(
        requesterEndpointID: String,
        workspaceId: String,
        applicationId: String,
        sessionId: String,
        epochId: UInt64,
        operations: Set<String>,
        validFor: TimeInterval = 60
    ) throws -> String {
        guard let record = registry?.peers.first(where: {
            $0.endpointId == requesterEndpointID && $0.trustState == .trusted
        }) else {
            throw MacTerminalGrantIssuerError.peerNotTrusted
        }
        guard peer?.isConnected(to: requesterEndpointID) == true else {
            throw MacTerminalGrantIssuerError.peerDisconnected
        }
        guard let terminalGrantIssuer else {
            throw MacTerminalGrantIssuerError.signerUnavailable
        }
        return try terminalGrantIssuer.issue(
            requesterDeviceId: record.deviceId,
            workspaceId: workspaceId,
            applicationId: applicationId,
            sessionId: sessionId,
            epochId: epochId,
            operations: operations,
            validFor: validFor
        )
    }

    private func handleTerminalGrantExchange(_ payload: Data, from endpointID: String) {
        guard let message = try? TerminalGrantExchangeMessage.decode(payload),
              case .request(let request) = message else { return }

        let reply: TerminalGrantExchangeMessage
        do {
            let allowedOperations: Set<String> = ["attach", "write", "resize", "detach"]
            guard Set(request.operations) == allowedOperations,
                  request.operations.count == allowedOperations.count,
                  request.epochId > 0,
                  request.sessionId.hasPrefix("term-") else {
                throw MacTerminalGrantIssuerError.invalidClaim("request scope")
            }
            guard let workspaceId = workspaceIdProvider(),
                  request.workspaceId == workspaceId,
                  request.applicationId == MacWorkspaceModel.desktopApplicationId else {
                throw MacTerminalGrantIssuerError.invalidClaim("workspace or application")
            }
            guard runtime?.state == .running else {
                throw MacTerminalGrantIssuerError.peerDisconnected
            }
            guard let route = terminalRouteProvider() else {
                throw TerminalGrantExchangeError.routeUnavailable
            }
            try route.validate()

            let issuedAt = Date()
            let grantToken = try issueTerminalGrant(
                requesterEndpointID: endpointID,
                workspaceId: workspaceId,
                applicationId: request.applicationId,
                sessionId: request.sessionId,
                epochId: request.epochId,
                operations: allowedOperations,
                validFor: 90
            )
            let expiresAt = UInt64(max(0, issuedAt.timeIntervalSince1970 * 1_000)) + 85_000
            reply = .grant(TerminalGrantResponse(
                requestId: request.requestId,
                grantToken: grantToken,
                expiresAtEpochMilliseconds: expiresAt,
                route: route
            ))
        } catch {
            reply = .refusal(TerminalGrantRefusal(
                requestId: request.requestId,
                message: String(error.localizedDescription.prefix(256))
            ))
        }

        guard registry?.peers.contains(where: {
            $0.endpointId == endpointID && $0.trustState == .trusted
        }) == true,
        peer?.isConnected(to: endpointID) == true,
        let response = try? reply.encode() else { return }
        _ = peer?.sendTerminalGrant(response, to: endpointID)
    }

    func canGrantRemoteControl(_ record: PairedPeerRecord) -> Bool {
        runtime?.state == .running
            && record.trustState == .trusted
            && isConnected(record)
            && (remoteControlDeviceID == nil || remoteControlDeviceID == record.deviceId)
    }

    func hasRemoteControl(_ record: PairedPeerRecord) -> Bool {
        remoteControlDeviceID == record.deviceId
    }

    func grantRemoteControl(_ record: PairedPeerRecord) {
        guard canGrantRemoteControl(record),
              registry?.isTrusted(deviceId: record.deviceId) == true,
              let remoteInputController else {
            pairingError = "Start the Wanix desktop and connect a trusted device before granting remote control."
            return
        }
        do {
            try remoteInputController.grantControl(deviceID: record.deviceId)
            remoteControlDeviceID = record.deviceId
            pairingError = nil
        } catch {
            pairingError = error.localizedDescription
        }
    }

    func reclaimRemoteControl() {
        remoteInputController?.reclaimControl()
        remoteControlDeviceID = nil
    }

    private func reconnectTrustedPeers() async {
        guard let peer else { return }
        let trustedPeers = (registry?.peers ?? []).filter { $0.trustState == .trusted }
        guard !trustedPeers.isEmpty else { return }

        await peer.start(relayPolicy: .directOnly)
        guard peer.state == .ready || peer.state == .connected else {
            let message = peer.lastError ?? "The direct Iroh endpoint could not start."
            for record in trustedPeers {
                reconnectErrorByDeviceID[record.deviceId] = message
            }
            return
        }
        for record in trustedPeers {
            guard !Task.isCancelled else { return }
            await reconnect(record)
        }
    }

    private func refreshPairedPeers() {
        pairedPeers = registry?.peers ?? []
        refreshConnectedPeers()
    }

    private func refreshConnectedPeers() {
        let connectedEndpointIDs = peer?.connectedEndpointIDs ?? []
        remoteInputController?.updateConnectedEndpoints(connectedEndpointIDs)
        connectedPeerDeviceIDs = Set((registry?.peers ?? []).compactMap { record in
            guard record.trustState == .trusted,
                  let endpointID = record.endpointId,
                  connectedEndpointIDs.contains(endpointID) else { return nil }
            return record.deviceId
        })
        remoteControlDeviceID = remoteInputController?.grantedDeviceID
    }
}
