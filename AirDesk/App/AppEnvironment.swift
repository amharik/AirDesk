import Combine
import CryptoKit
import Foundation
import UIKit

@MainActor
final class AppEnvironment: ObservableObject {
    static let shared = AppEnvironment()

    let settings: AppSettings
    let diagnostics: PerformanceMetrics
    let display: DisplayCoordinator
    let cast: CastSessionCoordinator
    let entitlements: EntitlementManager
    let haptics: Haptics
    let fabric: IrohFabricPeer
    let browserEndpoint: BrowserEndpointService
    let terminalFabricTransport = IrohTerminalFabricTransport()
    let capabilityCatalog: CapabilityCatalog
    let deviceIdentityStore: DeviceIdentityStore
    let identity: DeviceIdentity?
    let identityError: String?
    let deviceRegistry: DeviceRegistry?
    let deviceRegistryError: String?
    lazy var session: SessionCoordinator = {
        SessionCoordinator(
            settings: settings,
            diagnostics: diagnostics,
            display: display,
            cast: cast,
            entitlements: entitlements,
            fabric: fabric,
            terminalFabricTransport: terminalFabricTransport
        )
    }()

    @Published var isSettingsPresented = false
    @Published var isDiagnosticsPresented = false
    @Published var isProPresented = false
    @Published private(set) var workspaceRestoreReport: WorkspaceRestoreReport?
    @Published private(set) var workspaceRestoreError: String?
    @Published private(set) var workspaceHostState: WorkspaceHostState = .active
    @Published private(set) var workspaceLifecycle: WorkspaceLifecycleStore?
    @Published private(set) var browserPairingBridge: AdPairRelayBridge?

    var workspaceStatusPresentation: WorkspaceStatusPresentation? {
        if let workspaceRestoreError {
            return WorkspaceStatusPresentation(
                title: "Workspace unavailable",
                detail: workspaceRestoreError,
                severity: .error
            )
        }
        return workspaceRestoreReport?.presentation ?? workspaceHostState.presentation
    }

    private var workspaceBootstrapper: WorkspaceBootstrapper?
    private(set) var workspaceSyncRuntime: WorkspaceSyncRuntime?
    private(set) var terminalHost: FabricTerminalHost?
    private var workspaceBootstrapKey: SymmetricKey?
    private var pendingKeyGrants: [String: Data] = [:]
    private let trustedPeerReconnectStore = TrustedPeerReconnectStore()
    private var trustedPeerReconnectTask: Task<Void, Never>?
    private var bootstrapped = false
    private var cancellables = Set<AnyCancellable>()
    #if DEBUG
    private static let externalSSHFixtureKey = "airdesk.debug.externalSSHFixture"
    private var remoteSSHTestServer: RemoteSSHTestServer?
    #endif

    private init() {
        let store = DeviceIdentityStore()
        var loadedIdentity: DeviceIdentity?
        var identityLoadError: String?
        do {
            loadedIdentity = try store.loadOrCreate()
        } catch {
            identityLoadError = error.localizedDescription
        }

        var registry: DeviceRegistry?
        var registryLoadError: String?
        do {
            registry = try DeviceRegistry.applicationSupport()
        } catch {
            registryLoadError = error.localizedDescription
        }

        deviceIdentityStore = store
        identity = loadedIdentity
        identityError = identityLoadError
        deviceRegistry = registry
        deviceRegistryError = registryLoadError
        capabilityCatalog = CapabilityCatalog(
            providerDeviceId: loadedIdentity?.deviceId ?? ""
        )

        settings = AppSettings()
        diagnostics = PerformanceMetrics()
        display = DisplayCoordinator()
        cast = CastSessionCoordinator()
        entitlements = EntitlementManager()
        haptics = Haptics.shared
        fabric = IrohFabricPeer()
        browserEndpoint = BrowserEndpointService()
        fabric.isTrustedPeerEndpoint = { [weak self] endpointId in
            self?.isTrustedFabricEndpoint(endpointId) == true
        }
    }

    func bootstrap() {
        guard !bootstrapped else { return }
        bootstrapped = true

        browserEndpoint.surfaceImageProvider = { [weak self] in
            guard let self,
                  let snapshot = await self.session.desktopSurface.captureBrowserSnapshot() else {
                return nil
            }
            return BrowserEndpointSurfaceImage(
                jpegData: snapshot.jpegData,
                width: snapshot.width,
                height: snapshot.height
            )
        }

        applyBrowserVideoProvider(enabled: settings.browserVideoEnabled)
        settings.$browserVideoEnabled
            .dropFirst()
            .receive(on: RunLoop.main)
            .sink { [weak self] enabled in
                Task { @MainActor in
                    self?.applyBrowserVideoProvider(enabled: enabled)
                }
            }
            .store(in: &cancellables)

        applyTerminalHost(enabled: settings.terminalHostEnabled)
        settings.$terminalHostEnabled
            .dropFirst()
            .receive(on: RunLoop.main)
            .sink { [weak self] enabled in
                Task { @MainActor in
                    self?.applyTerminalHost(enabled: enabled)
                }
            }
            .store(in: &cancellables)

        display.setPresentationMode(settings.displayMode)
        display.onExternalDisplayConnected = { [weak self] container in
            self?.session.externalDisplayDidConnect(container)
        }
        display.onExternalDisplayDisconnected = { [weak self] in
            self?.session.externalDisplayDidDisconnect()
        }
        display.onMirroringChanged = { [weak self] isMirroring in
            self?.session.displayMirroringDidChange(isMirroring)
        }

        settings.$displayMode
            .dropFirst()
            .receive(on: RunLoop.main)
            .sink { [weak self] mode in
                Task { @MainActor in
                    self?.display.setPresentationMode(mode)
                }
            }
            .store(in: &cancellables)

        Publishers.CombineLatest4(
            session.$phase,
            session.$mode,
            display.$isExternalDisplayConnected,
            cast.$state
        )
        .receive(on: RunLoop.main)
        .sink { [weak self] phase, mode, isExternalConnected, castState in
            Task { @MainActor in
                self?.updateIdleTimer(
                    phase: phase,
                    mode: mode,
                    isExternalConnected: isExternalConnected,
                    castState: castState
                )
            }
        }
        .store(in: &cancellables)

        cast.onInput = { [weak self] event in
            self?.session.castDidReceive(event)
        }

        fabric.onInputEvent = { [weak self] event in
            self?.session.fabricDidReceive(event)
        }
        fabric.onMovementFrame = { [weak self] frame in
            self?.session.fabricDidReceive(frame)
        }
        fabric.onTerminalFrame = { [weak self] payload in
            guard let self else { return }
            self.terminalFabricTransport.ingest(payload)
            if let frame = try? TerminalFabricCodec.decode(payload) {
                self.terminalHost?.handle(frame)
            }
        }
        terminalFabricTransport.outbound = { [weak self] payload in
            guard let self else { throw AirdeskdTransportError.notConnected }
            let sent = await MainActor.run { self.fabric.sendTerminal(payload) }
            guard sent else { throw AirdeskdTransportError.notConnected }
        }
        fabric.onPeerConnected = { [weak self] remoteEndpointID in
            guard let self, self.isTrustedFabricEndpoint(remoteEndpointID) else { return }
            self.session.fabricPeerDidConnect(remoteEndpointID)
            self.workspaceSyncRuntime?.peerDidConnect()
            self.sendPendingWorkspaceKeyGrant(to: remoteEndpointID)
            self.sendPendingWorkspaceKeyRotation(to: remoteEndpointID)
        }
        fabric.onPeerDisconnected = { [weak self] remoteEndpointID in
            self?.session.fabricPeerDidDisconnect(remoteEndpointID)
        }
        fabric.$paths
            .receive(on: RunLoop.main)
            .sink { [weak self] paths in
                Task { @MainActor in
                    self?.session.fabricPathsDidChange(paths)
                }
            }
            .store(in: &cancellables)
        fabric.onSyncEnvelope = { [weak self] data in
            guard let self else { return }
            if (try? WorkspaceSyncKeyRotationCrypto.decode(data)) != nil {
                self.handleWorkspaceKeyRotation(data)
            } else if (try? WorkspaceSyncKeyGrantCrypto.decode(data)) != nil {
                self.handleWorkspaceKeyGrant(data)
            } else {
                self.workspaceSyncRuntime?.handleEnvelope(data)
            }
        }

        settings.$fabricEnabled
            .dropFirst()
            .receive(on: RunLoop.main)
            .sink { [weak self] enabled in
                Task { @MainActor in
                    guard let self else { return }
                    if enabled {
                        await self.fabric.start(relayPolicy: self.settings.fabricRelayPolicy)
                        self.reconnectTrustedPeers()
                    } else {
                        self.trustedPeerReconnectTask?.cancel()
                        self.trustedPeerReconnectTask = nil
                        await self.fabric.stop()
                    }
                    self.session.fabricSettingsDidChange()
                }
            }
            .store(in: &cancellables)

        settings.$fabricInputForwardingEnabled
            .dropFirst()
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in
                self?.session.fabricSettingsDidChange()
            }
            .store(in: &cancellables)

        settings.$browserEndpointEnabled
            .dropFirst()
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in
                Task { @MainActor in
                    self?.applyBrowserEndpointSettings()
                }
            }
            .store(in: &cancellables)

        fabric.$state
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in
                self?.session.fabricSettingsDidChange()
            }
            .store(in: &cancellables)

        session.$phase
            .receive(on: RunLoop.main)
            .sink { [weak self] phase in
                guard let self, phase == .ready,
                      let remoteEndpointID = self.fabric.remoteEndpointID,
                      self.isTrustedFabricEndpoint(remoteEndpointID) else { return }
                self.session.fabricPeerDidConnect(remoteEndpointID)
            }
            .store(in: &cancellables)

        if settings.fabricEnabled {
            Task { @MainActor in
                await fabric.start(relayPolicy: settings.fabricRelayPolicy)
                session.fabricSettingsDidChange()
                reconnectTrustedPeers()
            }
        }

        entitlements.start()
        Haptics.shared.prepare()
        diagnostics.mark("app.launch")
        bootstrapWorkspace()

        if settings.browserEndpointEnabled {
            applyBrowserEndpointSettings()
        }

        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        let externalFixture = arguments.contains("-AirDeskRemoteSSHExternal")
        let remoteFixture = arguments.contains("-AirDeskRemoteSSHTest")
            || arguments.contains("-AirDeskRemoteSSHReconnectTest")
        if externalFixture {
            UserDefaults.standard.set(true, forKey: Self.externalSSHFixtureKey)
            let environment = ProcessInfo.processInfo.environment
            settings.remoteTerminalEnabled = true
            settings.remoteTerminalHost = environment["AIRDESK_SSH_HOST"] ?? "127.0.0.1"
            settings.remoteTerminalPort = Int(environment["AIRDESK_SSH_PORT"] ?? "") ?? 22
            settings.remoteTerminalUsername = environment["AIRDESK_SSH_USERNAME"] ?? ""
            settings.remoteTerminalHostKey = environment["AIRDESK_SSH_HOST_KEY"] ?? ""
            settings.remoteTerminalStartupCommand = environment["AIRDESK_SSH_STARTUP"] ?? ""
            settings.remoteTerminalPassword = ""
            try? settings.saveRemoteTerminalPassword()
            scheduleAutoDemo(arguments: arguments)
        } else if remoteFixture {
            Task { @MainActor in
                do {
                    let server = try await RemoteSSHTestServer.start(
                        dropFirstSession: arguments.contains("-AirDeskRemoteSSHReconnectTest")
                    )
                    self.remoteSSHTestServer = server
                    self.settings.remoteTerminalEnabled = true
                    self.settings.remoteTerminalHost = "127.0.0.1"
                    self.settings.remoteTerminalPort = server.port
                    self.settings.remoteTerminalUsername = "tester"
                    self.settings.remoteTerminalHostKey = server.hostKeyString
                    self.settings.remoteTerminalStartupCommand = "tmux new -A -s airdesk"
                    self.settings.remoteTerminalPassword = "secret"
                    try? self.settings.saveRemoteTerminalPassword()
                } catch {
                    self.settings.remoteTerminalEnabled = false
                }

                if arguments.contains("-AirDeskAutoDemo") {
                    try? await Task.sleep(nanoseconds: 900_000_000)
                    guard self.session.phase == .idle else { return }
                    self.session.beginConnection(to: .previewDevice)
                }
            }
        } else {
            let hadExternalFixture = UserDefaults.standard.bool(forKey: Self.externalSSHFixtureKey)
            if hadExternalFixture {
                UserDefaults.standard.removeObject(forKey: Self.externalSSHFixtureKey)
            }
            if hadExternalFixture || settings.remoteTerminalHost == "127.0.0.1" {
                clearRemoteTerminalSettings()
            }
            scheduleAutoDemo(arguments: arguments)
        }
        NativeSmokeTest.runIfRequested(session: session)
        #endif
    }

    func applyBrowserEndpointSettings() {
        guard settings.browserEndpointEnabled else {
            browserEndpoint.stop()
            browserPairingBridge = nil
            return
        }

        do {
            let directory = try DesktopSurface.bundledDirectory()
            let baseURL = try LocalAssetServer.shared.start(rootDirectory: directory)
            try browserEndpoint.start(
                allowedOrigin: baseURL.absoluteString,
                presentationBaseURL: baseURL,
                workspaceId: workspaceRestoreReport?.workspaceId ?? "workspace.local"
            )
        } catch {
            browserEndpoint.markFailed(error)
        }
    }

    func activateBrowserPairingRelay(mode: AdPairCode.Mode) throws {
        guard let identity else {
            throw AdPairLiveError.peerUnavailable("This device identity is unavailable.")
        }
        let endpointID = fabric.endpointID
        guard !endpointID.isEmpty else {
            throw AdPairLiveError.peerUnavailable("The fabric endpoint is not ready.")
        }
        let bridge = AdPairRelayBridge(
            identity: identity,
            registry: deviceRegistry,
            channelBinding: try AdPairChannelBinding(kind: .irohEndpoint, value: endpointID)
        )
        guard browserEndpoint.attachPairingBridge(bridge) else {
            throw AdPairLiveError.peerUnavailable("The browser endpoint host is not running.")
        }
        do {
            try bridge.startHost(mode: mode)
        } catch {
            browserEndpoint.detachPairingBridge()
            throw error
        }
        browserPairingBridge = bridge
    }

    func cancelBrowserPairingRelay() {
        browserPairingBridge?.cancel()
        browserEndpoint.detachPairingBridge()
        browserPairingBridge = nil
    }

    func applyTerminalHost(enabled: Bool) {
        guard enabled else {
            terminalHost?.close()
            terminalHost = nil
            return
        }
        guard terminalHost == nil else { return }
        let host = FabricTerminalHost(spawner: LocalPtySpawner())
        host.outbound = { [weak self] frame in
            guard let self,
                  let payload = try? TerminalFabricCodec.encode(frame) else { return }
            DispatchQueue.main.async {
                _ = self.fabric.sendTerminal(payload)
            }
        }
        terminalHost = host
    }

    func applyBrowserVideoProvider(enabled: Bool) {
        guard enabled else {
            browserEndpoint.surfaceVideoProvider = nil
            return
        }
        let videoEncoder = VideoToolboxSurfaceEncoder()
        var videoFrameCount: Int64 = 0
        var videoEpoch = ContinuousClock.now
        browserEndpoint.surfaceVideoProvider = { [weak self] in
            guard let self,
                  let image = await self.session.desktopSurface.captureBrowserImage(),
                  let cgImage = image.cgImage,
                  let pixelBuffer = SurfaceVideoPixelBuffer.make(from: cgImage) else {
                return []
            }
            videoFrameCount += 1
            let elapsed = videoEpoch.duration(to: ContinuousClock.now)
            let timestampMicros = elapsed.components.seconds * 1_000_000
                + elapsed.components.attoseconds / 1_000_000_000
            videoEncoder.encode(
                pixelBuffer: pixelBuffer,
                timestampMicros: timestampMicros,
                keyFrame: videoFrameCount % 90 == 1
            )
            return videoEncoder.drain()
        }
    }

    func applyFabricSettings() async {
        let policy = settings.fabricRelayPolicy
        if settings.fabricEnabled {
            if fabric.state == .stopped || fabric.state == .failed {
                await fabric.start(relayPolicy: policy)
            } else if fabric.relayPolicyLabel != policy.diagnosticsLabel {
                await fabric.stop()
                await fabric.start(relayPolicy: policy)
            }
            reconnectTrustedPeers()
        } else {
            trustedPeerReconnectTask?.cancel()
            trustedPeerReconnectTask = nil
            await fabric.stop()
        }
        session.fabricSettingsDidChange()
    }

    func sceneDidBecomeActive() {
        session.sceneBecameActive()
        reconnectTrustedPeers()
    }

    @discardableResult
    func saveTrustedPeerReconnectTicket(
        _ ticket: String?,
        deviceId: String?,
        endpointId: String?
    ) throws -> Bool {
        guard let ticket, let deviceId, let endpointId,
              let deviceRegistry,
              deviceRegistry.isTrusted(deviceId: deviceId),
              deviceRegistry.peer(deviceId: deviceId)?.endpointId == endpointId else {
            return false
        }
        try trustedPeerReconnectStore.save(
            ticket: ticket,
            deviceId: deviceId,
            endpointId: endpointId
        )
        return true
    }

    func removePairedDevice(deviceId: String) throws {
        guard let deviceRegistry else {
            throw DeviceRegistryError.peerNotFound(deviceId)
        }
        try deviceRegistry.remove(deviceId: deviceId)
        trustedPeerReconnectStore.remove(deviceId: deviceId)
    }

    func trustedPeerDidConfirm(endpointId: String?) {
        guard let endpointId,
              isTrustedFabricEndpoint(endpointId),
              fabric.isConnected(to: endpointId) else { return }
        session.fabricPeerDidConnect(endpointId)
        workspaceSyncRuntime?.peerDidConnect()
        sendPendingWorkspaceKeyGrant(to: endpointId)
        sendPendingWorkspaceKeyRotation(to: endpointId)
    }

    private func isTrustedFabricEndpoint(_ endpointId: String) -> Bool {
        deviceRegistry?.peers.contains(where: {
            $0.endpointId == endpointId && $0.trustState == .trusted
        }) == true
    }

    private func reconnectTrustedPeers() {
        guard settings.fabricEnabled,
              trustedPeerReconnectTask == nil,
              let deviceRegistry else { return }

        trustedPeerReconnectTask = Task { @MainActor [weak self] in
            guard let self else { return }
            defer { self.trustedPeerReconnectTask = nil }

            if self.fabric.state == .stopped || self.fabric.state == .failed {
                await self.fabric.start(relayPolicy: self.settings.fabricRelayPolicy)
            }
            guard self.settings.fabricEnabled,
                  self.fabric.state == .ready || self.fabric.state == .connected else { return }

            for record in deviceRegistry.peers where record.trustState == .trusted {
                guard !Task.isCancelled,
                      let endpointId = record.endpointId,
                      !self.fabric.isConnected(to: endpointId) else { continue }
                let ticket: String
                do {
                    guard let savedTicket = try self.trustedPeerReconnectStore.ticket(
                        deviceId: record.deviceId,
                        expectedEndpointId: endpointId
                    ) else { continue }
                    ticket = savedTicket
                } catch {
                    continue
                }
                do {
                    try await self.fabric.connect(to: ticket, expectedEndpointID: endpointId)
                } catch {
                    // A failed or stale ticket is retried on the next foreground activation.
                }
            }
            self.session.fabricSettingsDidChange()
        }
    }

    private func bootstrapWorkspace() {
        let deviceId = UIDevice.current.identifierForVendor?.uuidString ?? "device.local"
        do {
            let bootstrapper = try WorkspaceBootstrapper.applicationSupport(deviceId: deviceId)
            let report = try bootstrapper.restore(
                owner: WorkspaceOwner(identityId: "person.local", displayName: "Local User"),
                name: "Wanix"
            )
            workspaceBootstrapper = bootstrapper
            workspaceRestoreReport = report
            workspaceHostState = bootstrapper.host.state
            workspaceLifecycle = WorkspaceLifecycleStore(host: bootstrapper.host)
            session.adoptBootWorkspace(
                Workspace(
                    id: report.workspaceId,
                    name: report.workspaceName,
                    runtime: settings.runtimeChoice.title,
                    createdAt: report.createdAt
                )
            )
            configureWorkspaceSyncIfAvailable(bootstrapper: bootstrapper, report: report)
        } catch {
            workspaceRestoreError = error.localizedDescription
        }
    }

    func activateWorkspaceSync(key: SymmetricKey) throws {
        guard let workspaceBootstrapper,
              let report = workspaceRestoreReport else {
            throw WorkspaceSyncControllerError.workspaceMissing
        }
        let keyStore = KeychainWorkspaceSyncKeyStore()
        try keyStore.saveKey(key, workspaceId: report.workspaceId)
        let state = try keyStore.loadState(workspaceId: report.workspaceId)
        try keyStore.saveState(state, workspaceId: report.workspaceId)
        try installWorkspaceSync(
            key: key,
            bootstrapper: workspaceBootstrapper,
            report: report
        )
    }

    @discardableResult
    func revokePairedDevice(deviceId: String) throws -> PairedPeerRecord {
        guard let deviceRegistry else {
            throw DeviceRegistryError.peerNotFound(deviceId)
        }
        let record = try deviceRegistry.revoke(
            deviceId: deviceId,
            reason: "Revoked from Settings"
        )
        trustedPeerReconnectStore.remove(deviceId: deviceId)
        if let endpointId = record.endpointId {
            fabric.disconnect(from: endpointId)
        }
        try workspaceSyncRuntime?.revokeSender(deviceId)
        try rotateWorkspaceSyncKey(revoking: deviceId)
        return record
    }

    func activateWorkspaceSync(
        pairingKeys: PairingKeySchedule.Keys,
        hostDeviceId: String
    ) throws {
        guard let report = workspaceRestoreReport else {
            throw WorkspaceSyncControllerError.workspaceMissing
        }
        let key = try WorkspaceSyncCrypto.derivePairingKey(
            secret: pairingKeys.transport.bytes
        )
        workspaceBootstrapKey = key
        try activateWorkspaceSync(key: key)
        try workspaceSyncRuntime?.setRotationIssuerDeviceId(hostDeviceId)
    }

    func activateWorkspaceSyncForHost(
        pairingKeys: PairingKeySchedule.Keys,
        remoteEndpointID: String
    ) throws {
        guard let workspaceBootstrapper,
              let report = workspaceRestoreReport else {
            throw WorkspaceSyncControllerError.workspaceMissing
        }
        let bootstrapKey = try WorkspaceSyncCrypto.derivePairingKey(
            secret: pairingKeys.transport.bytes
        )
        let keyStore = KeychainWorkspaceSyncKeyStore()
        let storedKey = try keyStore.loadKey(workspaceId: report.workspaceId)
        if let storedKey {
            if workspaceSyncRuntime == nil {
                try installWorkspaceSync(
                    key: storedKey,
                    bootstrapper: workspaceBootstrapper,
                    report: report
                )
            }
        } else {
            try keyStore.saveKey(bootstrapKey, workspaceId: report.workspaceId)
            let state = try keyStore.loadState(workspaceId: report.workspaceId)
            try keyStore.saveState(state, workspaceId: report.workspaceId)
            try installWorkspaceSync(
                key: bootstrapKey,
                bootstrapper: workspaceBootstrapper,
                report: report
            )
        }
        guard let runtime = workspaceSyncRuntime else {
            throw WorkspaceSyncControllerError.workspaceMissing
        }
        try runtime.setRotationIssuerDeviceId(nil)
        let grant = try WorkspaceSyncKeyGrantCrypto.grant(
            currentKey: runtime.currentKey,
            bootstrapKey: bootstrapKey,
            workspaceId: report.workspaceId,
            issuerDeviceId: workspaceBootstrapper.host.deviceId,
            generation: runtime.keyGeneration
        )
        let data = try JSONEncoder().encode(grant)
        if fabric.sendSync(data, to: remoteEndpointID) {
            try? runtime.markRotationSent(for: remoteEndpointID)
        } else {
            pendingKeyGrants[remoteEndpointID] = data
        }
    }

    private func configureWorkspaceSyncIfAvailable(
        bootstrapper: WorkspaceBootstrapper,
        report: WorkspaceRestoreReport
    ) {
        let keyStore = KeychainWorkspaceSyncKeyStore()
        guard let key = try? keyStore.loadKey(workspaceId: report.workspaceId) else {
            return
        }
        try? installWorkspaceSync(key: key, bootstrapper: bootstrapper, report: report)
    }

    private func installWorkspaceSync(
        key: SymmetricKey,
        bootstrapper: WorkspaceBootstrapper,
        report: WorkspaceRestoreReport
    ) throws {
        let runtime = try WorkspaceSyncRuntime(
            key: key,
            workspaceId: report.workspaceId,
            senderDeviceId: bootstrapper.host.deviceId,
            hostEpoch: bootstrapper.host.hostEpoch ?? 1,
            host: bootstrapper.host,
            fabric: fabric,
            stateURL: bootstrapper.store.syncStateURL,
            keyStore: KeychainWorkspaceSyncKeyStore()
        )
        workspaceSyncRuntime = runtime
        try runtime.publishLocalSnapshot()
        runtime.peerDidConnect()
    }

    private func rotateWorkspaceSyncKey(revoking deviceId: String) throws {
        guard let runtime = workspaceSyncRuntime, let deviceRegistry else { return }
        let endpoints = deviceRegistry.peers
            .filter { $0.trustState == .trusted && $0.deviceId != deviceId }
            .compactMap(\.endpointId)
        _ = try runtime.rotateKey(for: endpoints)
        try runtime.publishLocalSnapshot()
        for endpointId in endpoints {
            sendPendingWorkspaceKeyRotation(to: endpointId)
        }
    }

    private func sendPendingWorkspaceKeyGrant(to endpointId: String) {
        guard let data = pendingKeyGrants[endpointId] else { return }
        if fabric.sendSync(data, to: endpointId) {
            pendingKeyGrants.removeValue(forKey: endpointId)
            try? workspaceSyncRuntime?.markRotationSent(for: endpointId)
        }
    }

    private func handleWorkspaceKeyGrant(_ data: Data) {
        guard let runtime = workspaceSyncRuntime,
              let bootstrapKey = workspaceBootstrapKey,
              let issuerDeviceId = runtime.rotationIssuerDeviceId,
              let deviceRegistry,
              let message = try? WorkspaceSyncKeyGrantCrypto.decode(data),
              message.issuerDeviceId == issuerDeviceId,
              deviceRegistry.isTrusted(deviceId: issuerDeviceId) else {
            return
        }
        do {
            if try runtime.acceptKeyGrant(
                message,
                bootstrapKey: bootstrapKey,
                expectedIssuerDeviceId: issuerDeviceId
            ) {
                try runtime.publishLocalSnapshot()
            }
        } catch {
            // A stale or unauthenticated grant must not disturb the active key.
        }
    }

    private func sendPendingWorkspaceKeyRotation(to endpointId: String) {
        guard let runtime = workspaceSyncRuntime,
              let deviceRegistry,
              deviceRegistry.peers.contains(where: {
                  $0.endpointId == endpointId && $0.trustState == .trusted
              }),
              let data = runtime.pendingRotation(for: endpointId) else {
            return
        }
        if fabric.sendSync(data, to: endpointId) {
            try? runtime.markRotationSent(for: endpointId)
        }
    }

    private func handleWorkspaceKeyRotation(_ data: Data) {
        guard let runtime = workspaceSyncRuntime,
              let issuerDeviceId = runtime.rotationIssuerDeviceId,
              let deviceRegistry,
              let message = try? WorkspaceSyncKeyRotationCrypto.decode(data),
              message.issuerDeviceId == issuerDeviceId,
              deviceRegistry.isTrusted(deviceId: issuerDeviceId) else {
            return
        }
        do {
            if try runtime.acceptRotation(
                message,
                expectedIssuerDeviceId: issuerDeviceId
            ) {
                try runtime.publishLocalSnapshot()
            }
        } catch {
            // A stale or unauthenticated rotation must not disturb the active key.
        }
    }

    #if DEBUG
    private func clearRemoteTerminalSettings() {
        settings.remoteTerminalEnabled = false
        settings.remoteTerminalHost = ""
        settings.remoteTerminalHostKey = ""
        settings.remoteTerminalUsername = ""
        settings.remoteTerminalPassword = ""
        try? settings.saveRemoteTerminalPassword()
    }

    private func scheduleAutoDemo(arguments: [String]) {
        guard arguments.contains("-AirDeskAutoDemo") else { return }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 900_000_000)
            guard session.phase == .idle else { return }
            session.beginConnection(to: .previewDevice)
        }
    }
    #endif

    private func updateIdleTimer(
        phase: SessionPhase,
        mode: SessionMode,
        isExternalConnected: Bool,
        castState: CastConnectionState
    ) {
        let keepAwake = phase == .ready &&
            (isExternalConnected || mode == .cast || castState == .connected)
        UIApplication.shared.isIdleTimerDisabled = keepAwake
    }
}
