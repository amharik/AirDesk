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

    private let identityStore: DeviceIdentityStore
    private(set) var registry: DeviceRegistry?
    private(set) var peer: MacPairingFabricPeer?
    private(set) var session: AdPairLiveSession?
    private var cancellables = Set<AnyCancellable>()

    init(
        identityStore: DeviceIdentityStore? = nil,
        registry: DeviceRegistry? = nil,
        peer: MacPairingFabricPeer? = nil
    ) {
        let identityStore = identityStore ?? DeviceIdentityStore(
            secretStore: KeychainDeviceIdentitySecretStore(
                service: "com.airdesk.mac.identity",
                account: "device-identity-v1"
            )
        )
        self.identityStore = identityStore

        do {
            let identity = try identityStore.loadOrCreate()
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
        Task { @MainActor [weak self] in
            await self?.peer?.stop()
        }
    }

    func confirmTrust(using enteredCode: String) {
        guard let session else { return }
        do {
            _ = try session.confirmShortAuthenticationString(enteredCode)
            pairingError = nil
            refreshPairedPeers()
        } catch {
            pairingError = error.localizedDescription
        }
    }

    func revoke(_ record: PairedPeerRecord) {
        do {
            _ = try registry?.revoke(
                deviceId: record.deviceId,
                reason: "Revoked from the Mac workspace host"
            )
            if let endpointId = record.endpointId {
                peer?.disconnect(from: endpointId)
            }
            refreshPairedPeers()
        } catch {
            pairingError = error.localizedDescription
        }
    }

    func remove(_ record: PairedPeerRecord) {
        do {
            try registry?.remove(deviceId: record.deviceId)
            refreshPairedPeers()
        } catch {
            pairingError = error.localizedDescription
        }
    }

    private func refreshPairedPeers() {
        pairedPeers = registry?.peers ?? []
    }
}
