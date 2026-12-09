import Combine
import CoreGraphics
import Foundation
import OSLog
import UIKit

enum SessionPhase: String, Equatable, Sendable {
    case idle
    case connecting
    case ready
    case failed
}

enum ConnectionStage: String, Equatable, Sendable {
    case idle
    case discovering
    case pairing
    case launching
    case verifying
    case ready

    var title: String {
        switch self {
        case .idle: return "Preparing"
        case .discovering: return "Looking for the display"
        case .pairing: return "Establishing the session"
        case .launching: return "Launching Wanix"
        case .verifying: return "Verifying the desktop"
        case .ready: return "Desktop ready"
        }
    }

    var detail: String {
        switch self {
        case .idle: return "Getting things ready."
        case .discovering: return "Confirming the selected display is reachable."
        case .pairing: return "Negotiating the display and input channel."
        case .launching: return "Starting the desktop runtime and workspace."
        case .verifying: return "Waiting for the runtime to report readiness."
        case .ready: return "The Air Cursor is ready."
        }
    }

    var progress: Double {
        switch self {
        case .idle: return 0.05
        case .discovering: return 0.18
        case .pairing: return 0.38
        case .launching: return 0.66
        case .verifying: return 0.88
        case .ready: return 1
        }
    }
}

enum CursorAction: Equatable {
    case move(dx: CGFloat, dy: CGFloat)
    case moveTo(x: CGFloat, y: CGFloat)
    case click(count: Int)
    case rightClick
    case dragBegan
    case dragEnded
    case scroll(dx: CGFloat, dy: CGFloat)
    case cancel
}

@MainActor
final class SessionCoordinator: ObservableObject {
    @Published private(set) var phase: SessionPhase = .idle {
        didSet { refreshContinuity() }
    }
    @Published private(set) var stage: ConnectionStage = .idle {
        didSet { refreshContinuity() }
    }
    @Published private(set) var selectedDevice: DisplayDevice?
    @Published private(set) var mode: SessionMode = .preview
    @Published private(set) var profile: DisplayProfile = .preview
    @Published private(set) var runtimeState: RuntimeState = .idle {
        didSet { refreshContinuity() }
    }
    @Published private(set) var runtimeName = "Wanix"
    @Published private(set) var capabilities: RuntimeCapabilities = .wanixDesktop {
        didSet { refreshContinuity() }
    }
    @Published private(set) var lastError: String? {
        didSet { refreshContinuity() }
    }
    @Published private(set) var notice: String?
    @Published private(set) var sessionId = ""
    @Published private(set) var sessionGeneration = 0
    @Published private(set) var workspace: Workspace = .default
    @Published private(set) var modifiers: Set<InputModifier> = []
    private(set) var isDragging = false
    @Published private(set) var isDemoConnection = false
    @Published private(set) var isExternalConnected = false
    @Published private(set) var recoveryAttempts = 0 {
        didSet { refreshContinuity() }
    }
    @Published private(set) var sessionContinuity = SessionContinuityPresentation.hidden
    @Published var isPreviewPresented = false
    @Published private(set) var previewKeyboardShowRequest = 0
    @Published private(set) var previewKeyboardDismissRequest = 0
    @Published private(set) var debugJSLog = ""
    @Published private(set) var remoteTerminalStatus = "Idle"
    @Published private(set) var terminalCommandPhase: TerminalCommandPhase = .unknown
    @Published private(set) var fabricControllerID: String?
    @Published private(set) var fabricControllerHasLease = false

    private(set) var negotiatedInputProtocol = NegotiatedInputProtocol(
        version: .legacy,
        packedVersion: nil,
        usesReliableEdgeChannel: false
    )

    var leaseEpoch: UInt64 { inputLease.leaseEpoch }
    var activeInputControllerId: String? { inputLease.activeControllerId }
    var recoveryMaximumAttempts: Int { recovery.maximumAttempts }

    func validateIncomingEdge(
        _ event: InputEvent,
        controllerId: String,
        leaseEpoch: UInt64
    ) throws -> ValidatedInputEdge {
        try inputLease.validateEdge(
            event,
            on: inputContext(controllerId: controllerId, leaseEpoch: leaseEpoch)
        )
    }

    func acceptIncomingMovement(
        _ frame: PackedMovementFrame,
        controllerId: String,
        leaseEpoch: UInt64
    ) -> PackedMovementFrame? {
        inputLease.acceptMovement(
            frame,
            on: inputContext(controllerId: controllerId, leaseEpoch: leaseEpoch)
        )
    }

    func adoptBootWorkspace(_ workspace: Workspace) {
        guard phase == .idle else { return }
        self.workspace = workspace
    }

    let desktopSurface: DesktopSurface
    let dispatcher: InputDispatcher
    let localCursor = LocalCursorPresentation()
    private let inputTransport: SessionInputTransport
    private let host: SurfaceRuntimeHost
    private let endpointFactory: @MainActor (DisplayProfile) throws -> (any RuntimeEndpoint)?
    private let runtimeProviders: DesktopRuntimeProviderRegistry
    private let settings: AppSettings
    private let diagnostics: PerformanceMetrics
    private let display: DisplayCoordinator
    private let cast: CastSessionCoordinator
    private let entitlements: EntitlementManager
    private let fabric: (any IrohFabricInputRouting)?
    private let terminalLeases: CapabilityLeaseRegistry
    private let terminalFabricTransport: IrohTerminalFabricTransport?
    private let remoteTerminal: CapabilityScopedTerminal
    private var fabricTerminal: CapabilityScopedTerminal?
    private var fabricTerminalDriver: FabricTerminalDriver?
    private var fabricTerminalActive = false
    private var fabricControllerEndpointID: String?
    private let inputLease = InputLeaseManager()
    private var osc133Parser = OSC133Parser()
    private var localInputValidationEnabled = false
    private let logger = Logger(subsystem: "com.airdesk.ios", category: "Session")
    private static let localControllerId = "local"
    private static let remoteTerminalLeaseDuration: TimeInterval = 8 * 60 * 60

    private var endpoint: (any RuntimeEndpoint)?
    private var runtime: (any DesktopRuntime)?
    private var stopTask: Task<Void, Never>?
    private var connectTask: Task<Void, Never>?
    private var noticeTask: Task<Void, Never>?
    private var recoveryTask: Task<Void, Never>?
    private var pointer = PointerState()
    private var recovery = SessionRecovery()
    private var nativeInputCaptured = false
    private var previewKeyboardRouting = false
    private var remoteTerminalRevision = 0
    private var lastRemoteTerminalConfigurationKey = ""
    private let remoteTerminalMaximumReconnectAttempts = 3
    private var remoteTerminalReconnectTask: Task<Void, Never>?
    private var remoteTerminalReconnectAttempt = 0
    private var remoteTerminalRequested = false
    private var remoteTerminalResumeAfterBackground = false
    private var remoteTerminalLeaseId: String?
    private var continuityModel = SessionContinuityModel()
    private var fabricPaths: [IrohFabricPath] = []
    private var cancellables = Set<AnyCancellable>()

    init(
        settings: AppSettings,
        diagnostics: PerformanceMetrics,
        display: DisplayCoordinator,
        cast: CastSessionCoordinator,
        entitlements: EntitlementManager,
        fabric: (any IrohFabricInputRouting)? = nil,
        runtimeProviders: DesktopRuntimeProviderRegistry? = nil,
        terminalLeases: CapabilityLeaseRegistry = CapabilityLeaseRegistry(),
        terminalFabricTransport: IrohTerminalFabricTransport? = nil,
        endpointFactory: (@MainActor (DisplayProfile) throws -> (any RuntimeEndpoint)?)? = nil
    ) {
        let surface = DesktopSurface()
        let runtimeHost = SurfaceRuntimeHost(surface: surface)
        let providerRegistry = runtimeProviders ?? .standard()
        self.runtimeProviders = providerRegistry
        self.settings = settings
        self.diagnostics = diagnostics
        self.display = display
        self.cast = cast
        self.entitlements = entitlements
        self.fabric = fabric
        self.terminalLeases = terminalLeases
        self.terminalFabricTransport = terminalFabricTransport
        self.remoteTerminal = CapabilityScopedTerminal(leases: terminalLeases)
        if let terminalFabricTransport {
            let driver = FabricTerminalDriver(transport: terminalFabricTransport)
            self.fabricTerminalDriver = driver
            self.fabricTerminal = CapabilityScopedTerminal(controller: driver, leases: terminalLeases)
        }
        self.desktopSurface = surface
        self.dispatcher = InputDispatcher()
        self.inputTransport = SessionInputTransport()
        self.host = runtimeHost
        self.endpointFactory = endpointFactory ?? { profile in
            switch profile.runtime {
            case .castReceiver:
                return CastRuntimeEndpoint(cast: cast)
            case .phone:
                let provider = try providerRegistry.provider(for: settings.runtimeChoice)
                return LocalRuntimeEndpoint(
                    host: runtimeHost,
                    provider: provider,
                    choice: settings.runtimeChoice,
                    appearance: settings.desktopAppearance
                )
            case .androidDevice, .remote:
                return nil
            }
        }

        isExternalConnected = display.isExternalDisplayConnected
        inputTransport.cast = cast
        inputTransport.fabric = fabric
        applyFabricInputRoute()
        cast.addControlObserver { [weak self] message in
            self?.handleCastControl(message)
        }
        dispatcher.transport = inputTransport
        localCursor.onHostCursorVisibleChanged = { [weak self] visible in
            self?.desktopSurface.sendControl(
                type: "cursor",
                payload: [
                    "hostVisible": visible,
                    "shape": self?.localCursor.shape.rawValue ?? CursorShape.arrow.rawValue,
                    "hotspotX": self?.localCursor.hotspot.x ?? 0.5,
                    "hotspotY": self?.localCursor.hotspot.y ?? 0.5
                ]
            )
        }
        dispatcher.onEventSent = { [weak self] event in
            self?.diagnostics.recordSent(event)
        }
        dispatcher.validateOutgoing = { [weak self] event in
            self?.shouldSendLocalInput(event) ?? false
        }

        desktopSurface.onMessage = { [weak self] message in
            self?.handleBridgeMessage(message)
        }
        desktopSurface.onTerminalMessage = { [weak self] message in
            self?.handleTerminalMessage(message)
        }
        remoteTerminal.onEvent = { [weak self] event in
            self?.handleRemoteTerminalEvent(event)
        }
        fabricTerminal?.onEvent = { [weak self] event in
            self?.handleRemoteTerminalEvent(event)
        }
        diagnostics.$lastLatency
            .throttle(for: .seconds(1), scheduler: RunLoop.main, latest: true)
            .sink { [weak self] _ in
                Task { @MainActor in self?.refreshContinuity() }
            }
            .store(in: &cancellables)
        desktopSurface.onReady = { [weak self] in
            guard let self else { return }
            self.pushRemoteTerminalConfiguration()
            guard self.phase == .ready else { return }
            self.runtimeState = .ready
            self.pushInputRouting()
        }
        desktopSurface.onFailure = { [weak self] error in
            guard let self else { return }
            if let surfaceError = error as? DesktopSurfaceError, surfaceError == .processTerminated, self.phase == .ready {
                self.beginRecovery()
            }
        }
        pointer.setFilterBackend(settings.coreSelection(for: .movement).active)
        settings.$coreMovementPath
            .dropFirst()
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in
                Task { @MainActor in
                    guard let self else { return }
                    self.pointer.setFilterBackend(
                        self.settings.coreSelection(for: .movement).active
                    )
                }
            }
            .store(in: &cancellables)
    }

    var isBusy: Bool {
        phase == .connecting
    }

    var canUseDesktopControls: Bool {
        phase == .ready && (runtimeState == .ready || runtimeState == .recovering)
    }

    var canShowPreview: Bool {
        guard phase == .ready else { return false }
        if display.hasExternalDisplay { return false }
        if effectiveMode == .mirrored { return false }
        if mode == .cast { return false }
        return true
    }

    var effectiveMode: SessionMode {
        DisplayModeResolver.effectiveMode(
            current: mode,
            hasExternalDisplay: display.hasExternalDisplay,
            isMirroring: display.isMirroring
        )
    }

    var semanticInputAuthorization: SemanticInputAuthorizationContext {
        var available: Set<SemanticInputCapability> = [.sessionRecovery]
        if canUseDesktopControls {
            available.formUnion([.desktopControl, .keyboard, .pointer])
            if capabilities.desktopWindows {
                available.insert(.windowManagement)
            }
        }
        return SemanticInputAuthorizationContext(
            mode: SemanticContextMode.resolve(
                sessionMode: effectiveMode,
                isSessionReady: phase == .ready
            ),
            terminalPhase: terminalCommandPhase,
            availableCapabilities: available,
            activeControllerId: activeInputControllerId,
            localControllerId: Self.localControllerId,
            leaseEpoch: leaseEpoch,
            isSessionReady: phase == .ready
        )
    }

    var semanticInputLayout: SemanticInputDeckLayout {
        SemanticInputDeckLayout.resolve(context: semanticInputAuthorization)
    }

    func canPerformSemanticAction(_ action: SemanticInputAction) -> Bool {
        semanticInputAuthorization.allows(action)
    }

    @discardableResult
    func performSemanticAction(_ action: SemanticInputAction) -> Bool {
        guard canPerformSemanticAction(action) else { return false }
        switch action {
        case .escape:
            sendKey("Escape", code: "Escape")
        case .tab:
            sendKey("Tab", code: "Tab")
        case .returnKey:
            sendKey("Enter", code: "Enter")
        case .backspace:
            sendKey("Backspace", code: "Backspace")
        case .arrowLeft:
            sendKey("ArrowLeft", code: "ArrowLeft")
        case .arrowUp:
            sendKey("ArrowUp", code: "ArrowUp")
        case .arrowDown:
            sendKey("ArrowDown", code: "ArrowDown")
        case .arrowRight:
            sendKey("ArrowRight", code: "ArrowRight")
        case .interrupt:
            sendKey("c", code: "KeyC", eventModifiers: [.control])
        case .clearScreen:
            sendKey("l", code: "KeyL", eventModifiers: [.control])
        case .previousCommand:
            sendKey("ArrowUp", code: "ArrowUp")
        case .dock:
            dockAction()
        case .reconnect:
            retry()
        case .diagnostics:
            openDiagnosticsAction()
        case .endSession:
            disconnect()
        }
        return true
    }

    var connectionStage: ConnectionStage {
        phase == .ready ? .ready : stage
    }

    var shouldPresentRecoveryFallback: Bool {
        phase == .failed && recoveryAttempts > 0
    }

    var sessionSummary: String {
        guard phase != .idle else { return "No active session" }
        return "\(effectiveMode.shortTitle) · \(runtimeName) · \(runtimeState.title)"
    }

    func fabricPathsDidChange(_ paths: [IrohFabricPath]) {
        fabricPaths = paths
        refreshContinuity()
    }

    private func refreshContinuity() {
        let presentation = continuityModel.update(
            phase: phase,
            stage: stage,
            runtimeState: runtimeState,
            capabilities: capabilities,
            recoveryAttempts: recoveryAttempts,
            recoveryMaximumAttempts: recovery.maximumAttempts,
            lastError: lastError,
            selectedDeviceName: selectedDevice?.name,
            paths: fabricPaths,
            measuredLatencyMilliseconds: diagnostics.lastLatency
        )
        if presentation != sessionContinuity {
            sessionContinuity = presentation
        }
        guard presentation.isVisible, settings.hapticsEnabled else { return }
        switch presentation.haptic {
        case .none:
            break
        case .sessionReady:
            Haptics.shared.success()
        case .pathUpgraded:
            Haptics.shared.pathChanged()
        case .pathDegraded:
            Haptics.shared.warning()
        case .pathChanged:
            Haptics.shared.pathChanged()
        case .recovery:
            Haptics.shared.warning()
        case .failure:
            Haptics.shared.error()
        }
    }

    func beginConnection(to device: DisplayDevice) {
        guard phase != .connecting else { return }
        recoveryTask?.cancel()
        recoveryTask = nil
        connectTask?.cancel()
        connectTask = nil
        prepareForNewSession()
        selectedDevice = device
        lastError = nil
        notice = nil

        let requestedRuntime = settings.runtimeChoice
        if requestedRuntime.requiresPro && !entitlements.canUse(requestedRuntime) {
            settings.runtimeChoice = .wanixDesktop
            setNotice("\(requestedRuntime.title) requires AirDesk Pro. Using Wanix Desktop for this session.")
        }

        continuityModel.reset()
        phase = .connecting
        stage = .discovering
        sessionId = Self.makeSessionId()
        sessionGeneration += 1
        localInputValidationEnabled = false
        inputLease.beginSession(
            sessionId: sessionId,
            generation: UInt64(sessionGeneration)
        )
        negotiatedInputProtocol = NegotiatedInputProtocol(
            version: .legacy,
            packedVersion: nil,
            usesReliableEdgeChannel: false
        )

        do {
            let resolved = try DisplayProfileResolver.resolve(
                mode: resolvedMode(for: device),
                device: device
            )
            mode = resolved.mode
            profile = resolved
        } catch {
            phase = .failed
            stage = .idle
            lastError = friendlyMessage(for: error)
            invalidateInputLease()
            return
        }

        inputTransport.route = profile.input == .castChannel ? .cast : .endpoint
        applyFabricInputRoute()
        isDemoConnection = device.isDemo || device.kind == .preview
        isExternalConnected = display.isExternalDisplayConnected
        runtimeName = settings.runtimeChoice.title
        capabilities = settings.runtimeChoice == .wanixKernel ? .wanixKernel : .wanixDesktop
        diagnostics.beginSession(sessionId)
        diagnostics.mark("session.connect.\(device.kind.rawValue)")

        let chosenDevice = device
        connectTask = Task { [weak self] in
            await self?.performConnection(chosenDevice)
        }
    }

    func cancelConnection() {
        recoveryTask?.cancel()
        recoveryTask = nil
        recoveryAttempts = 0
        connectTask?.cancel()
        connectTask = nil
        dispatcher.endSession()
        localCursor.end()
        invalidateInputLease()
        stopRuntime()
        desktopSurface.onStateChange = nil
        phase = .idle
        stage = .idle
        selectedDevice = nil
        runtimeState = .idle
        mode = .preview
        profile = .preview
        inputTransport.route = .endpoint
        inputTransport.forwardsToFabric = false
        fabricControllerID = nil
        fabricControllerEndpointID = nil
        fabricControllerHasLease = false
        isDemoConnection = false
        isPreviewPresented = false
        sessionId = ""
        lastError = nil
        continuityModel.reset()
        diagnostics.endSession()
        desktopSurface.returnHome()
    }

    func disconnect() {
        localCursor.end()
        recoveryTask?.cancel()
        recoveryTask = nil
        recoveryAttempts = 0
        connectTask?.cancel()
        connectTask = nil
        dispatcher.endSession()
        invalidateInputLease()
        stopRuntime()
        desktopSurface.returnHome()
        display.detach(surface: desktopSurface)
        phase = .idle
        stage = .idle
        selectedDevice = nil
        runtimeState = .idle
        mode = .preview
        profile = .preview
        inputTransport.route = .endpoint
        inputTransport.forwardsToFabric = false
        fabricControllerID = nil
        fabricControllerEndpointID = nil
        fabricControllerHasLease = false
        isDemoConnection = false
        isPreviewPresented = false
        sessionId = ""
        lastError = nil
        notice = nil
        modifiers.removeAll()
        isDragging = false
        pointer.center()
        recovery.reset()
        continuityModel.reset()
        diagnostics.endSession()
    }

    func retry() {
        guard let device = selectedDevice else { return }
        recovery.reset()
        recoveryAttempts = 0
        beginConnection(to: device)
    }

    func dismissError() {
        lastError = nil
        if phase == .failed, selectedDevice == nil {
            phase = .idle
        }
    }

    func dismissNotice() {
        noticeTask?.cancel()
        notice = nil
    }

    func openPreview() {
        guard phase == .ready else { return }
        if display.hasExternalDisplay {
            setNotice("The desktop is already on the external display.")
            return
        }
        if effectiveMode == .mirrored {
            setNotice("The desktop is already visible in AirPlay mirroring mode.")
            return
        }
        if mode == .cast {
            setNotice("The Cast receiver is rendering this desktop on the display.")
            return
        }
        isPreviewPresented = true
        diagnostics.mark("preview.open")
    }

    func closePreview() {
        isPreviewPresented = false
        if display.hasExternalDisplay {
            display.present(surface: desktopSurface)
        } else {
            desktopSurface.returnHome()
        }
    }

    func externalDisplayDidConnect(_ container: UIView) {
        _ = container
        isExternalConnected = true
        guard phase == .ready else { return }
        guard selectedDevice?.kind != .cast, selectedDevice?.kind != .preview else { return }
        setMode(.extended)
        isPreviewPresented = false
        display.present(surface: desktopSurface)
        setNotice("Extended desktop connected.")
        diagnostics.mark("display.connected")
    }

    func externalDisplayDidDisconnect() {
        isExternalConnected = false
        guard phase == .ready else { return }
        desktopSurface.returnHome()
        if mode == .extended {
            setMode(fallbackMode())
        }
        setNotice("Display disconnected. The session is preserved.")
        diagnostics.mark("display.disconnected")
    }

    func displayMirroringDidChange(_ isMirroring: Bool) {
        isExternalConnected = display.isExternalDisplayConnected
        guard phase == .ready else { return }
        guard selectedDevice?.kind != .cast, selectedDevice?.kind != .preview else { return }

        if isMirroring {
            setMode(.mirrored)
            isPreviewPresented = false
            desktopSurface.returnHome()
            setNotice("AirPlay mirroring connected. Open Preview to show the desktop on the TV.")
            diagnostics.mark("display.mirroring.connected")
        } else {
            if mode == .mirrored {
                setMode(fallbackMode())
            }
            desktopSurface.returnHome()
            setNotice("AirPlay mirroring ended. The session is preserved.")
            diagnostics.mark("display.mirroring.disconnected")
        }
    }

    func handleCursor(_ action: CursorAction, viewport: CGSize) {
        guard canUseDesktopControls else { return }
        pointer.sensitivity = settings.pointerSensitivity
        pointer.accelerationEnabled = settings.pointerAcceleration

        switch action {
        case .move(let dx, let dy):
            let point = pointer.move(delta: CGSize(width: dx, height: dy), viewport: viewport)
            dispatcher.move(to: point)
            localCursor.move(to: point)
        case .moveTo(let x, let y):
            pointer.setPosition(CGPoint(x: x, y: y))
            dispatcher.move(to: pointer.position)
            localCursor.move(to: pointer.position)
        case .click(let count):
            dispatcher.click(button: 0, count: count)
            if settings.hapticsEnabled { Haptics.shared.click() }
        case .rightClick:
            dispatcher.click(button: 1, count: 1)
            if settings.hapticsEnabled { Haptics.shared.click() }
        case .dragBegan:
            dispatcher.pointerDown(button: 0)
            isDragging = true
            if settings.hapticsEnabled { Haptics.shared.dragStart() }
        case .dragEnded:
            dispatcher.pointerUp(button: 0)
            isDragging = false
        case .scroll(let dx, let dy):
            let (sx, sy) = PointerState.scrollDelta(
                dx: Double(dx),
                dy: Double(dy),
                naturalScrolling: settings.naturalScrolling
            )
            dispatcher.scroll(dx: sx, dy: sy)
            if settings.hapticsEnabled { Haptics.shared.scrollTick() }
        case .cancel:
            dispatcher.cancelAllInput()
            isDragging = false
        }
    }

    func applyCursorMetadata(_ metadata: CursorMetadata) {
        do {
            try localCursor.apply(metadata)
        } catch {
            logger.debug("Rejected cursor metadata: \(String(describing: error), privacy: .public)")
        }
    }

    func applyCursorMetadata(_ object: [String: Any]) {
        do {
            applyCursorMetadata(try CursorMetadata.decode(from: object))
        } catch {
            logger.debug("Rejected cursor metadata payload: \(String(describing: error), privacy: .public)")
        }
    }

    func sendKey(_ key: String, code: String? = nil, eventModifiers: Set<InputModifier>? = nil) {
        guard canUseDesktopControls else { return }
        dispatcher.tapKey(key, code: code, modifiers: eventModifiers ?? modifiers)
        if settings.hapticsEnabled { Haptics.shared.tap() }
    }

    func sendText(_ text: String, eventModifiers: Set<InputModifier>? = nil) {
        guard canUseDesktopControls, !text.isEmpty else { return }
        let activeModifiers = eventModifiers ?? modifiers
        if activeModifiers.isEmpty {
            dispatcher.textInput(text)
        } else {
            for character in text {
                let key = String(character)
                dispatcher.keyDown(key, modifiers: activeModifiers)
                dispatcher.keyUp(key, modifiers: activeModifiers)
            }
        }
    }

    func toggleModifier(_ modifier: InputModifier) {
        if modifiers.contains(modifier) {
            modifiers.remove(modifier)
        } else {
            modifiers.insert(modifier)
        }
        if settings.hapticsEnabled { Haptics.shared.tap() }
    }

    func clearModifiers() {
        modifiers.removeAll()
    }

    func dockAction() {
        guard canUseDesktopControls else { return }
        desktopSurface.sendControl(type: "action", payload: ["action": "dock"])
        if settings.hapticsEnabled { Haptics.shared.tap() }
    }

    func setNativeInputCaptured(_ captured: Bool) {
        if nativeInputCaptured != captured, captured {
            previewKeyboardDismissRequest += 1
        }
        nativeInputCaptured = captured
        pushInputRouting()
    }

    func setPreviewKeyboardRouting(_ enabled: Bool) {
        previewKeyboardRouting = enabled
        pushInputRouting()
    }

    private func pushInputRouting() {
        desktopSurface.sendControl(type: "inputMode", payload: ["captured": nativeInputCaptured])
        desktopSurface.sendControl(type: "previewInput", payload: ["enabled": previewKeyboardRouting])
    }

    func openDiagnosticsAction() {
        AppEnvironment.shared.isDiagnosticsPresented = true
    }



    func castDidReceive(_ event: InputEvent) {
        guard phase == .ready else { return }
        if isDemoConnection {
            desktopSurface.send(event)
        }
    }

    var canGrantFabricControl: Bool {
        phase == .ready && fabricControllerID != nil && !fabricControllerHasLease
    }

    var canReclaimLocalControl: Bool {
        phase == .ready && fabricControllerHasLease
    }

    func fabricPeerDidConnect(_ remoteEndpointID: String) {
        guard phase == .ready else { return }
        let controllerId = Self.fabricControllerID(for: remoteEndpointID)
        fabricControllerEndpointID = remoteEndpointID
        fabricControllerHasLease = false
        if fabricControllerID != controllerId {
            if let previous = fabricControllerID {
                inputLease.detach(controllerId: previous)
            }
            fabricControllerID = controllerId
        }
        try? inputLease.attach(
            controllerId: controllerId,
            deviceId: remoteEndpointID,
            role: .primaryDriver
        )
        applyFabricInputRoute()
        diagnostics.mark("fabric.peer.connected")
    }

    func fabricPeerDidDisconnect(_ remoteEndpointID: String) {
        let controllerId = Self.fabricControllerID(for: remoteEndpointID)
        guard fabricControllerID == controllerId else { return }
        let heldLease = fabricControllerHasLease
        inputLease.detach(controllerId: controllerId)
        fabricControllerID = nil
        fabricControllerEndpointID = nil
        fabricControllerHasLease = false
        if heldLease {
            try? inputLease.requestLease(
                controllerId: Self.localControllerId,
                forcePreempt: true,
                confirmed: true
            )
        }
        applyFabricInputRoute()
        diagnostics.mark("fabric.peer.disconnected")
    }

    func grantFabricControl() {
        guard phase == .ready, let controllerId = fabricControllerID else { return }
        do {
            _ = try inputLease.requestLease(
                controllerId: controllerId,
                forcePreempt: true,
                confirmed: true
            )
            fabricControllerHasLease = true
            diagnostics.mark("fabric.control.granted")
        } catch {
            notice = "Unable to grant Iroh control: \(error.localizedDescription)"
        }
    }

    func reclaimLocalControl() {
        guard phase == .ready else { return }
        do {
            _ = try inputLease.requestLease(
                controllerId: Self.localControllerId,
                forcePreempt: true,
                confirmed: true
            )
            fabricControllerHasLease = false
            diagnostics.mark("fabric.control.reclaimed")
        } catch {
            notice = "Unable to reclaim local control: \(error.localizedDescription)"
        }
    }

    func fabricSettingsDidChange() {
        applyFabricInputRoute()
    }

    func fabricDidReceive(_ event: InputEvent) {
        guard phase == .ready,
              let controllerId = fabricControllerID,
              fabricControllerHasLease else { return }
        var localEvent = event
        localEvent.sessionId = sessionId
        localEvent.generation = sessionGeneration
        guard let validated = try? inputLease.validateEdge(
            localEvent,
            on: inputContext(controllerId: controllerId, leaseEpoch: inputLease.leaseEpoch)
        ) else { return }
        dispatchFabricInput(validated.event)
    }

    func fabricDidReceive(_ frame: PackedMovementFrame) {
        guard phase == .ready,
              let controllerId = fabricControllerID,
              fabricControllerHasLease else { return }
        let adjusted = PackedMovementFrame(
            leaseEpochLow: UInt16(truncatingIfNeeded: inputLease.leaseEpoch),
            seq: frame.seq,
            x: frame.x,
            y: frame.y,
            buttonMask: frame.buttonMask,
            modifiers: frame.modifiers
        )
        guard let accepted = acceptIncomingMovement(
            adjusted,
            controllerId: controllerId,
            leaseEpoch: inputLease.leaseEpoch
        ) else { return }
        let event = InputEvent.make(
            .pointerMove,
            sessionId: sessionId,
            generation: sessionGeneration,
            seq: Int(accepted.seq),
            x: Double(accepted.x),
            y: Double(accepted.y)
        )
        dispatchFabricInput(event)
    }

    func settingsDidChange() {
        if let endpoint {
            endpoint.sendControl(.appearance(settings.desktopAppearance))
        } else {
            desktopSurface.sendControl(
                type: "appearance",
                payload: ["appearance": settings.desktopAppearance]
            )
        }
    }

    @discardableResult
    func authorizeRemoteTerminal(expiresAt: Date? = nil) throws -> String {
        guard phase == .ready, !sessionId.isEmpty else {
            throw CapabilityTerminalError.sessionRequired
        }
        let profile = settings.remoteTerminalProfile
        guard profile.enabled else {
            throw RemoteTerminalProfileError.disabled
        }
        guard profile.transport == .ssh else {
            throw CapabilityTerminalError.providerGrantUnavailable
        }
        _ = try profile.makeConfiguration()

        if let remoteTerminalLeaseId {
            terminalLeases.revoke(
                leaseId: remoteTerminalLeaseId,
                reason: "Superseded by a new terminal authorization"
            )
        }

        let leaseId = "terminal-" + UUID().uuidString.lowercased()
        let lease = CapabilityLease(
            leaseId: leaseId,
            capUri: CapabilityScopedTerminal.capabilityURI,
            workspaceId: workspace.id,
            applicationId: settings.runtimeChoice.rawValue,
            requesterDeviceId: localDeviceIdentifier,
            sessionId: sessionId,
            expiresAt: expiresAt ?? Date().addingTimeInterval(Self.remoteTerminalLeaseDuration),
            operations: Set(CapabilityTerminalOperation.allCases)
        )
        try terminalLeases.grant(lease)
        remoteTerminalLeaseId = leaseId
        return leaseId
    }

    func revokeRemoteTerminalLease() {
        if let remoteTerminalLeaseId {
            terminalLeases.revoke(
                leaseId: remoteTerminalLeaseId,
                reason: "Terminal authorization ended"
            )
        }
        remoteTerminalLeaseId = nil
    }

    func remoteTerminalSettingsDidChange() {
        revokeRemoteTerminalLease()
        guard phase == .ready else { return }
        remoteTerminalRequested = false
        cancelRemoteTerminalReconnect()
        stopRemoteTerminals()
        remoteTerminalStatus = "Idle"
        pushRemoteTerminalConfiguration(force: true)
    }

    func sceneBecameActive() {
        guard phase == .ready else { return }
        if remoteTerminalResumeAfterBackground {
            remoteTerminalResumeAfterBackground = false
            remoteTerminalRequested = true
            startRemoteTerminal()
        }
        if let endpoint {
            endpoint.sendControl(.resume)
            return
        }
        Task { [weak self] in
            guard let self, let runtime = self.runtime else { return }
            try? await runtime.resume()
        }
    }

    func sceneWillResignActive() {
        guard phase == .ready else { return }
        if remoteTerminalRequested || remoteTerminal.isRunning {
            remoteTerminalResumeAfterBackground = true
            remoteTerminalRequested = false
            cancelRemoteTerminalReconnect()
            stopRemoteTerminals()
            remoteTerminalStatus = "Paused while AirDesk is in the background"
            desktopSurface.sendControl(
                type: "terminalStatus",
                payload: ["message": remoteTerminalStatus]
            )
        }
        if let endpoint {
            endpoint.sendControl(.suspend)
            return
        }
        Task { [weak self] in
            await self?.runtime?.suspend()
        }
    }

    private func performConnection(_ device: DisplayDevice) async {
        if let stopTask {
            await stopTask.value
            self.stopTask = nil
        }

        let activeSessionId = sessionId
        let activeProfile = profile

        do {
            stage = .discovering
            try await pause(0.40)

            stage = .pairing
            if activeProfile.runtime == .castReceiver {
                let castDevice = CastDevice(
                    id: device.id,
                    name: device.name,
                    model: device.isDemo ? "AirDesk Demo Receiver" : "Cast device",
                    isDemo: device.isDemo
                )
                try await cast.connect(to: castDevice)
            } else {
                try await pause(0.55)
            }
            try Task.checkCancellation()

            inputTransport.route = activeProfile.input == .castChannel ? .cast : .endpoint

            runtimeState = .preparing
            stage = .launching
            let context = RuntimeContext(
                sessionId: activeSessionId,
                generation: sessionGeneration,
                workspace: workspace,
                appearance: settings.desktopAppearance
            )
            desktopSurface.remoteTerminalBootstrap = remoteTerminalControlPayload()

            guard let endpoint = try endpointFactory(activeProfile) else {
                throw RuntimeProviderError.noQualifiedProvider(
                    applicationId: settings.runtimeChoice.rawValue
                )
            }
            self.endpoint = endpoint
            inputTransport.endpoint = endpoint
            endpoint.onStateChange = { [weak self] state in
                guard let self, self.sessionId == activeSessionId else { return }
                self.runtimeState = state
            }
            runtimeName = endpoint.identifier
            capabilities = endpoint.capabilities

            try await endpoint.start(context: context)
            try Task.checkCancellation()
            guard self.sessionId == activeSessionId, self.phase == .connecting else {
                throw CancellationError()
            }

            runtimeName = endpoint.identifier
            capabilities = endpoint.capabilities
            runtimeState = endpoint.state

            stage = .verifying
            try await pause(0.35)

            if display.hasExternalDisplay, activeProfile.mode != .cast {
                setMode(.extended)
                display.present(surface: desktopSurface)
            } else if activeProfile.mode != .cast {
                desktopSurface.attachHomeIfNeeded()
            }

            try activateLocalInput()
            dispatcher.startSession(
                id: activeSessionId,
                generation: sessionGeneration,
                viewport: desktopSurface.lastViewport
            )
            localCursor.start(
                sessionId: activeSessionId,
                generation: sessionGeneration
            )
            pointer.center()
            localCursor.move(to: pointer.position)
            dispatcher.move(to: pointer.position)
            dispatcher.flushPendingMove()

            phase = .ready
            stage = .ready
            pushRemoteTerminalConfiguration()
            if remoteTerminalRequested {
                startRemoteTerminal()
            }
            recovery.reset()
            recoveryAttempts = 0
            diagnostics.mark("session.ready")
            logger.info("Session ready: \(self.sessionId, privacy: .public)")
        } catch is CancellationError {
            return
        } catch {
            logger.error("Session failed: \(String(describing: error), privacy: .public)")
            phase = .failed
            stage = .idle
            runtimeState = .failed
            lastError = friendlyMessage(for: error)
            diagnostics.mark("session.failed")
            stopRuntime()
            invalidateInputLease()
            inputTransport.route = .endpoint
            desktopSurface.returnHome()
        }
    }

    private func beginRecovery() {
        guard phase == .ready, recoveryTask == nil, selectedDevice != nil else { return }
        runtimeState = .recovering
        remoteTerminalRequested = false
        remoteTerminalResumeAfterBackground = false
        cancelRemoteTerminalReconnect()
        remoteTerminal.stop()
        remoteTerminalStatus = "Idle"
        lastRemoteTerminalConfigurationKey = ""
        setNotice("Desktop process restarted. Restoring the workspace…")
        diagnostics.mark("session.recovery.begin")
        recoveryTask = Task { [weak self] in
            await self?.performRecovery()
        }
    }

    private func performRecovery() async {
        while recovery.canRetry {
            guard let delay = recovery.beginAttempt() else { break }
            recoveryAttempts = recovery.attempts
            diagnostics.mark("session.recovery.attempt.\(recovery.attempts)")
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            guard !Task.isCancelled else { return }
            guard phase == .ready, runtimeState == .recovering, let device = selectedDevice else {
                recoveryTask = nil
                return
            }
            recoveryTask = nil
            beginConnection(to: device)
            return
        }

        recoveryTask = nil
        guard !Task.isCancelled, phase == .ready else { return }
        phase = .failed
        stage = .idle
        runtimeState = .failed
        lastError = "The desktop process stopped repeatedly. Reconnect to restore the workspace."
        inputTransport.route = .endpoint
        desktopSurface.returnHome()
        diagnostics.mark("session.recovery.failed")
    }

    private func prepareForNewSession() {
        dispatcher.endSession()
        localCursor.end()
        stopRuntime()
        desktopSurface.returnHome()
        isPreviewPresented = false
        modifiers.removeAll()
        isDragging = false
        pointer.center()
        runtimeState = .idle
        remoteTerminalStatus = "Idle"
        terminalCommandPhase = .unknown
        osc133Parser.reset()
        lastRemoteTerminalConfigurationKey = ""
    }

    private var localDeviceIdentifier: String {
        UIDevice.current.identifierForVendor?.uuidString ?? "device.local"
    }

    private func inputContext(
        controllerId: String,
        leaseEpoch: UInt64
    ) -> InputConnectionContext {
        InputConnectionContext(
            sessionId: sessionId,
            generation: UInt64(max(sessionGeneration, 0)),
            deviceId: localDeviceIdentifier,
            controllerId: controllerId,
            leaseEpoch: leaseEpoch
        )
    }

    private static func fabricControllerID(for remoteEndpointID: String) -> String {
        "iroh:\(remoteEndpointID)"
    }

    private func applyFabricInputRoute() {
        inputTransport.forwardsToFabric = settings.fabricInputForwardingEnabled
            && fabric?.isConnected == true
    }

    private func dispatchFabricInput(_ event: InputEvent) {
        if isDemoConnection {
            desktopSurface.send(event)
        } else {
            endpoint?.send(event)
        }
    }

    private func shouldSendLocalInput(_ event: InputEvent) -> Bool {
        guard localInputValidationEnabled else { return true }
        return (try? inputLease.validateEdge(
            event,
            on: inputContext(
                controllerId: Self.localControllerId,
                leaseEpoch: inputLease.leaseEpoch
            )
        )) != nil
    }

    private func activateLocalInput() throws {
        try inputLease.attach(
            controllerId: Self.localControllerId,
            deviceId: UIDevice.current.identifierForVendor?.uuidString ?? "device.local",
            role: .primaryDriver
        )
        _ = try inputLease.requestLease(controllerId: Self.localControllerId)
        localInputValidationEnabled = true
    }

    private func invalidateInputLease() {
        localInputValidationEnabled = false
        inputLease.endSession()
        negotiatedInputProtocol = NegotiatedInputProtocol(
            version: .legacy,
            packedVersion: nil,
            usesReliableEdgeChannel: false
        )
    }

    private func resolvedMode(for device: DisplayDevice) -> SessionMode {
        DisplayModeResolver.resolvedMode(
            for: device.kind,
            hasExternalDisplay: display.hasExternalDisplay,
            isMirroring: display.isMirroring
        )
    }

    private func fallbackMode() -> SessionMode {
        DisplayModeResolver.fallbackMode(
            for: selectedDevice?.kind,
            hasExternalDisplay: display.hasExternalDisplay,
            isMirroring: display.isMirroring
        )
    }

    private func setMode(_ newMode: SessionMode) {
        guard mode != newMode else { return }
        mode = newMode

        guard let device = selectedDevice else {
            profile = .preview
            inputTransport.route = .endpoint
            return
        }

        do {
            profile = try DisplayProfileResolver.resolve(mode: newMode, device: device)
        } catch {
            profile = .preview
            lastError = friendlyMessage(for: error)
        }
        inputTransport.route = profile.input == .castChannel ? .cast : .endpoint
    }

    private func stopRuntime() {
        remoteTerminalRequested = false
        remoteTerminalResumeAfterBackground = false
        cancelRemoteTerminalReconnect()
        stopRemoteTerminals()
        revokeRemoteTerminalLease()
        let endpoint = self.endpoint
        let runtime = self.runtime
        let hadEndpoint = endpoint != nil
        self.endpoint = nil
        self.runtime = nil
        inputTransport.endpoint = nil

        stopTask = Task {
            await endpoint?.stop()
            await runtime?.shutdown()
        }
        if !hadEndpoint, selectedDevice?.kind == .cast {
            cast.disconnect()
        }
    }

    private func remoteTerminalControlPayload() -> [String: Any] {
        let profile = settings.remoteTerminalProfile
        return [
            "enabled": profile.enabled,
            "host": profile.host,
            "username": profile.username,
            "port": profile.port,
            "startupCommand": profile.startupCommand
        ]
    }

    private func pushRemoteTerminalConfiguration(force: Bool = false) {
        let profile = settings.remoteTerminalProfile
        let key = [
            profile.enabled ? "1" : "0",
            profile.transport.rawValue,
            profile.host,
            String(profile.port),
            profile.username,
            profile.startupCommand
        ].joined(separator: "\u{1f}")

        guard force || key != lastRemoteTerminalConfigurationKey else { return }
        lastRemoteTerminalConfigurationKey = key
        remoteTerminalRevision += 1

        var payload = remoteTerminalControlPayload()
        payload["transport"] = profile.transport.rawValue
        payload["revision"] = remoteTerminalRevision
        payload["restart"] = force
        desktopSurface.sendControl(type: "terminalConfig", payload: payload)
    }

    private func handleTerminalMessage(_ message: TerminalBridgeMessage) {
        switch message.action {
        case "start":
            cancelRemoteTerminalReconnect()
            remoteTerminalRequested = true
            startRemoteTerminal()
        case "write":
            guard let encoded = message.data, let data = Data(base64Encoded: encoded) else { return }
            activeRemoteTerminal.write(data)
        case "resize":
            guard let columns = message.columns, let rows = message.rows else { return }
            activeRemoteTerminal.resize(columns: columns, rows: rows)
        case "stop":
            remoteTerminalRequested = false
            cancelRemoteTerminalReconnect()
            stopRemoteTerminals()
            remoteTerminalStatus = "Idle"
        default:
            break
        }
    }

    private var activeRemoteTerminal: CapabilityScopedTerminal {
        fabricTerminalActive ? (fabricTerminal ?? remoteTerminal) : remoteTerminal
    }

    private var remoteTerminalDestination: String {
        settings.remoteTerminalProfile.transport == .airdeskd
            ? "the paired host terminal"
            : settings.remoteTerminalProfile.destination
    }

    private static func fabricTerminalSessionId(clientId: String) -> String {
        let sanitized = clientId.map { character in
            character.isLetter || character.isNumber || character == "-" || character == "." ? character : "-"
        }
        return "term-" + String(sanitized)
    }

    private func stopRemoteTerminals() {
        fabricTerminalActive = false
        remoteTerminal.stop()
        fabricTerminal?.stop()
    }

    private func startRemoteTerminal() {
        guard phase == .ready else {
            remoteTerminalRequested = true
            remoteTerminalStatus = "Waiting for the desktop session…"
            desktopSurface.sendControl(
                type: "terminalStatus",
                payload: ["message": remoteTerminalStatus]
            )
            return
        }

        let profile = settings.remoteTerminalProfile
        guard profile.enabled else {
            sendRemoteTerminalExit("Remote terminal is disabled in Settings.")
            return
        }
        if profile.transport == .airdeskd {
            startFabricRemoteTerminal()
            return
        }
        guard profile.transport == .ssh else {
            sendRemoteTerminalExit(CapabilityTerminalError.providerGrantUnavailable.localizedDescription)
            return
        }

        guard let leaseId = remoteTerminalLeaseId else {
            sendRemoteTerminalExit(
                "Remote terminal requires an explicit capability lease. Open Settings → Remote Terminal to authorize this session."
            )
            return
        }

        #if DEBUG
        let debugPrivateKeySeed = remoteTerminalDebugPrivateKeySeed
        #else
        let debugPrivateKeySeed: Data? = nil
        #endif

        do {
            let configuration = try profile.makeConfiguration(privateKeySeed: debugPrivateKeySeed)
            let context = CapabilityTerminalContext(
                workspaceId: workspace.id,
                applicationId: settings.runtimeChoice.rawValue,
                requesterDeviceId: localDeviceIdentifier,
                sessionId: sessionId,
                leaseId: leaseId
            )
            remoteTerminalStatus = "Connecting to \(profile.destination)…"
            Task { [weak self] in
                guard let self else { return }
                do {
                    try await self.remoteTerminal.start(
                        configuration: configuration,
                        context: context
                    )
                    self.remoteTerminalReconnectAttempt = 0
                } catch is CancellationError {
                    return
                } catch let error as CapabilityTerminalError {
                    self.remoteTerminalStatus = "Authorization failed: \(error.localizedDescription)"
                    self.sendRemoteTerminalExit(error.localizedDescription)
                } catch {
                    self.remoteTerminalStatus = "Failed: \(error.localizedDescription)"
                    if self.remoteTerminalRequested {
                        self.scheduleRemoteTerminalReconnect(reason: error.localizedDescription)
                    } else {
                        self.sendRemoteTerminalExit(error.localizedDescription)
                    }
                }
            }
        } catch {
            remoteTerminalStatus = error.localizedDescription
            sendRemoteTerminalExit(error.localizedDescription)
        }
    }

    private func startFabricRemoteTerminal() {
        guard let fabricTerminal,
              let driver = fabricTerminalDriver,
              let terminalFabricTransport,
              let fabric,
              let endpointID = fabricControllerEndpointID else {
            sendRemoteTerminalExit(
                "Connect to a trusted paired host with the Iroh fabric enabled before opening its terminal."
            )
            return
        }
        guard fabric.isConnected else {
            sendRemoteTerminalExit("The paired host connection is unavailable.")
            return
        }

        let terminalSessionId = Self.fabricTerminalSessionId(clientId: localDeviceIdentifier)
        let applicationId = TerminalGrantRequest.desktopApplicationId
        let activeSessionId = sessionId
        let activeGeneration = UInt64(max(sessionGeneration, 1))
        let activeWorkspaceId = workspace.id
        let makeRequest = {
            TerminalGrantRequest(
                workspaceId: activeWorkspaceId,
                applicationId: applicationId,
                sessionId: terminalSessionId,
                epochId: activeGeneration
            )
        }
        let request = makeRequest()
        remoteTerminalStatus = "Requesting a signed terminal grant from the paired host…"
        Task { [weak self] in
            guard let self else { return }
            do {
                let response = try await fabric.requestTerminalGrant(request, from: endpointID)
                guard self.sessionId == activeSessionId,
                      self.remoteTerminalRequested,
                      self.phase == .ready else { return }
                try terminalFabricTransport.configure(
                    route: response.route,
                    relayPolicy: self.settings.fabricRelayPolicy
                )
                if let previous = self.remoteTerminalLeaseId {
                    self.terminalLeases.revoke(
                        leaseId: previous,
                        reason: "Superseded by a new provider terminal grant"
                    )
                }
                let localLeaseId = "terminal-provider-" + UUID().uuidString.lowercased()
                let localLease = CapabilityLease(
                    leaseId: localLeaseId,
                    capUri: CapabilityScopedTerminal.capabilityURI,
                    workspaceId: self.workspace.id,
                    applicationId: applicationId,
                    requesterDeviceId: self.localDeviceIdentifier,
                    sessionId: terminalSessionId,
                    operations: Set(CapabilityTerminalOperation.allCases)
                )
                try self.terminalLeases.grant(localLease)
                self.remoteTerminalLeaseId = localLeaseId
                let expiry = Date(
                    timeIntervalSince1970: Double(response.expiresAtEpochMilliseconds) / 1_000
                )
                driver.descriptor = FabricTerminalDescriptor(
                    sessionId: terminalSessionId,
                    clientId: self.localDeviceIdentifier,
                    leaseId: response.grantToken,
                    grantExpiresAt: expiry,
                    route: response.route
                )
                driver.grantRefresher = { [weak self] in
                    guard let self,
                          let fabric = self.fabric,
                          self.fabricControllerEndpointID == endpointID,
                          fabric.isConnected else {
                        throw TerminalGrantExchangeError.peerMismatch
                    }
                    return try await fabric.requestTerminalGrant(
                        makeRequest(),
                        from: endpointID
                    )
                }
                let context = CapabilityTerminalContext(
                    workspaceId: self.workspace.id,
                    applicationId: applicationId,
                    requesterDeviceId: self.localDeviceIdentifier,
                    sessionId: terminalSessionId,
                    leaseId: localLeaseId
                )
                self.fabricTerminalActive = true
                self.remoteTerminalStatus = "Connecting to the paired host terminal…"
                try await fabricTerminal.start(configuration: nil, context: context)
                self.remoteTerminalReconnectAttempt = 0
            } catch is CancellationError {
                return
            } catch {
                self.fabricTerminalActive = false
                self.remoteTerminalStatus = "Authorization failed: \(error.localizedDescription)"
                self.sendRemoteTerminalExit(error.localizedDescription)
            }
        }
    }

    private func handleRemoteTerminalEvent(_ event: RemoteTerminalEvent) {
        switch event {
        case .ready:
            remoteTerminalReconnectAttempt = 0
            remoteTerminalStatus = "Connected to \(remoteTerminalDestination)"
            desktopSurface.sendControl(type: "terminalReady")
        case .data(let data):
            if let event = osc133Parser.consume(data).last {
                terminalCommandPhase = event.phase
            }
            desktopSurface.sendControl(
                type: "terminalData",
                payload: ["data": data.base64EncodedString()]
            )
        case .exit(let message):
            if let message, remoteTerminalRequested {
                remoteTerminalStatus = "Connection lost: \(message)"
                scheduleRemoteTerminalReconnect(reason: message)
            } else {
                sendRemoteTerminalExit(message ?? "The SSH session ended.")
            }
        }
    }

    private func scheduleRemoteTerminalReconnect(reason: String) {
        guard remoteTerminalRequested, phase == .ready else {
            sendRemoteTerminalExit(reason)
            return
        }
        guard remoteTerminalReconnectTask == nil else { return }
        guard remoteTerminalReconnectAttempt < remoteTerminalMaximumReconnectAttempts else {
            sendRemoteTerminalExit(reason)
            return
        }

        remoteTerminalReconnectAttempt += 1
        let attempt = remoteTerminalReconnectAttempt
        let delay = min(8, 1 << (attempt - 1))
        remoteTerminalStatus = "Reconnecting to \(remoteTerminalDestination) (\(attempt)/\(remoteTerminalMaximumReconnectAttempts))…"
        desktopSurface.sendControl(
            type: "terminalStatus",
            payload: ["message": remoteTerminalStatus]
        )

        remoteTerminalReconnectTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delay) * 1_000_000_000)
            guard !Task.isCancelled, let self else { return }
            self.remoteTerminalReconnectTask = nil
            guard self.remoteTerminalRequested, self.phase == .ready else { return }
            self.startRemoteTerminal()
        }
    }

    private func cancelRemoteTerminalReconnect() {
        remoteTerminalReconnectTask?.cancel()
        remoteTerminalReconnectTask = nil
        remoteTerminalReconnectAttempt = 0
    }

    private func sendRemoteTerminalExit(_ message: String) {
        remoteTerminalRequested = false
        remoteTerminalResumeAfterBackground = false
        cancelRemoteTerminalReconnect()
        remoteTerminalStatus = message
        desktopSurface.sendControl(type: "terminalExit", payload: ["message": message])
    }

    private func handleBridgeMessage(_ message: BridgeMessage) {
        switch message.type {
        case "ack":
            if let seq = message.seq {
                diagnostics.recordAck(seq: seq)
            }
        case "action":
            switch message.action {
            case "preview": openPreview()
            case "disconnect": disconnect()
            case "diagnostics": openDiagnosticsAction()
            case "keyboard":
                previewKeyboardShowRequest += 1
            case "keyboardDismiss":
                previewKeyboardDismissRequest += 1
            default: break
            }
        case "log":
            #if DEBUG
            let text = message.message ?? ""
            if ProcessInfo.processInfo.arguments.contains("-AirDeskUITestProbe") {
                let combined = debugJSLog.isEmpty ? text : debugJSLog + " | " + text
                debugJSLog = String(combined.suffix(4_000))
            }
            #endif
            break
        case "notice":
            if let text = message.message, !text.isEmpty {
                setNotice(String(text.prefix(180)))
            }
        case "error":
            if let text = message.message, !text.isEmpty {
                setNotice(String(text.prefix(180)))
            }
        default:
            break
        }
    }

    private func setNotice(_ text: String) {
        notice = text
        noticeTask?.cancel()
        noticeTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 3_500_000_000)
            guard !Task.isCancelled else { return }
            self?.notice = nil
        }
    }

    private func handleCastControl(_ message: CastControlMessage) {
        guard message.sessionId == sessionId, message.generation == sessionGeneration else { return }

        switch message.type {
        case .ack:
            if let seq = message.lastAcceptedInputSeq {
                diagnostics.recordAck(seq: seq)
            }
        case .notice:
            if let text = message.message, !text.isEmpty {
                setNotice(String(text.prefix(180)))
            }
        case .error:
            if let text = message.message, !text.isEmpty {
                lastError = String(text.prefix(180))
            }
        default:
            break
        }
    }

    private func pause(_ seconds: TimeInterval) async throws {
        try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
        try Task.checkCancellation()
    }

    private func friendlyMessage(for error: Error) -> String {
        if let surfaceError = error as? DesktopSurfaceError {
            switch surfaceError {
            case .readyTimeout:
                return "The Wanix desktop did not report readiness. Check the network and try again."
            case .processTerminated:
                return "The desktop process stopped unexpectedly. Retry to restore the workspace."
            case .missingResource(let name):
                return "A required desktop resource is missing: \(name)."
            case .navigationFailed:
                return "The desktop could not load. Check the display connection and try again."
            }
        }
        if let profileError = error as? DisplayProfileError {
            return profileError.localizedDescription
        }
        if let castError = error as? CastAdapterError {
            return castError.localizedDescription
        }
        return error.localizedDescription
    }

    private static func makeSessionId() -> String {
        "ads-" + UUID().uuidString.prefix(8).lowercased()
    }
}


#if DEBUG
private extension SessionCoordinator {
    var remoteTerminalDebugPrivateKeySeed: Data? {
        let environment = ProcessInfo.processInfo.environment
        guard ProcessInfo.processInfo.arguments.contains("-AirDeskRemoteSSHExternal"),
              let encoded = environment["AIRDESK_SSH_PRIVATE_KEY_B64"],
              let data = Data(base64Encoded: encoded) else {
            return nil
        }
        return data
    }
}
#endif
