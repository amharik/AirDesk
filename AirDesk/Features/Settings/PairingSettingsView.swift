import CoreImage.CIFilterBuiltins
import SwiftUI
import UIKit

struct PairingSettingsView: View {
    enum Role {
        case host
        case controller
    }

    @EnvironmentObject private var environment: AppEnvironment
    @EnvironmentObject private var settings: AppSettings
    @StateObject private var hostSession: AdPairLiveSession
    @StateObject private var controllerSession: AdPairLiveSession
    @State private var role: Role?
    @State private var enteredCode = ""
    @State private var isScanningQR = false
    @State private var isManualInviteExpanded = false
    @State private var controllerInviteMode: AdPairCode.Mode?
    @State private var inviteModeTask: Task<Void, Never>?
    @State private var enteredPin = ""
    @State private var notice: String?
    @State private var errorMessage: String?
    @State private var knownPeers: [PairedPeerRecord] = []
    @State private var pendingRevocation: PairedPeerRecord?
    @State private var pendingRemoval: PairedPeerRecord?

    init(
        identity: DeviceIdentity,
        registry: DeviceRegistry?,
        fabric: IrohFabricPeer,
        relayPolicy: IrohRelayPolicy
    ) {
        _hostSession = StateObject(wrappedValue: AdPairLiveSession(
            role: .host,
            identity: identity,
            peer: fabric,
            registry: registry,
            relayPolicy: relayPolicy,
            peerDisplayLabel: "Paired controller"
        ))
        _controllerSession = StateObject(wrappedValue: AdPairLiveSession(
            role: .controller,
            identity: identity,
            peer: fabric,
            registry: registry,
            relayPolicy: relayPolicy,
            peerDisplayLabel: "Paired host"
        ))
    }

    var body: some View {
        Form {
            if role == nil {
                Section {
                    Button(action: beginHostFlow) {
                        Label("Show a QR invite", systemImage: "qrcode")
                    }
                    Button(action: beginControllerFlow) {
                        Label("Scan a QR invite", systemImage: "qrcode.viewfinder")
                    }
                } header: {
                    Text("Connect a device")
                } footer: {
                    Text("Show an invite on one device and scan it on the other. Compare the six-digit codes, then confirm with one tap. Trusted devices reconnect automatically when this endpoint is enabled.")
                }
            }

            if let role {
                switch role {
                case .host:
                    hostSection
                    browserPairingSection
                case .controller:
                    controllerSection
                }
            }

            knownDevicesSection

            if let notice {
                Section {
                    Text(notice)
                        .font(.system(size: 12.5))
                        .foregroundStyle(ADTheme.accent)
                }
            }

            if let errorMessage {
                Section {
                    Text(errorMessage)
                        .font(.system(size: 12.5))
                        .foregroundStyle(.red)
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(AirDeskBackground(intensity: 0.45))
        .navigationTitle("Pair a Device")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarColorScheme(.dark, for: .navigationBar)
        .sheet(isPresented: $isScanningQR) {
            NavigationStack {
                QRCodeScannerView { code in
                    let scannedCode = code.trimmingCharacters(in: .whitespacesAndNewlines)
                    notice = nil
                    errorMessage = nil
                    enteredCode = scannedCode
                    enteredPin = ""
                    isScanningQR = false
                    let now = Date()
                    let localDeviceId = environment.identity?.deviceId
                    Task {
                        let modeValue = await Task.detached(priority: .userInitiated) {
                            try? AdPairCodec.parse(
                                scannedCode,
                                options: AdPairCodeParseOptions(now: now, localDeviceId: localDeviceId)
                            ).mode.rawValue
                        }.value
                        guard enteredCode == scannedCode else { return }
                        guard let modeValue, let mode = AdPairCode.Mode(rawValue: modeValue) else {
                            errorMessage = "This QR code is not a valid AirDesk pairing invite."
                            return
                        }
                        inviteModeTask?.cancel()
                        controllerInviteMode = mode
                        if mode == .qrSecret {
                            isManualInviteExpanded = false
                            Task { await join(code: scannedCode) }
                        } else {
                            isManualInviteExpanded = true
                            notice = "This older invite uses a PIN. Enter its six-digit PIN to connect."
                        }
                    }
                }
                .ignoresSafeArea()
                .navigationTitle("Scan Pairing Code")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { isScanningQR = false }
                    }
                }
            }
        }
        .confirmationDialog(
            pendingRevocation.map { "Revoke \($0.displayLabel)?" } ?? "Revoke device?",
            isPresented: Binding(
                get: { pendingRevocation != nil },
                set: { if !$0 { pendingRevocation = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Revoke trust", role: .destructive) {
                if let record = pendingRevocation { revoke(record) }
                pendingRevocation = nil
            }
            Button("Cancel", role: .cancel) { pendingRevocation = nil }
        } message: {
            Text("This device will no longer be trusted and its sync envelopes will be rejected.")
        }
        .confirmationDialog(
            pendingRemoval.map { "Remove \($0.displayLabel)?" } ?? "Remove device?",
            isPresented: Binding(
                get: { pendingRemoval != nil },
                set: { if !$0 { pendingRemoval = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Remove record", role: .destructive) {
                if let record = pendingRemoval { remove(record) }
                pendingRemoval = nil
            }
            Button("Cancel", role: .cancel) { pendingRemoval = nil }
        } message: {
            Text("This removes the local pairing record. It does not change trust on the other device.")
        }
        .onAppear {
            refreshPeers()
        }
        .onDisappear {
            resetFlow()
        }
    }

    @ViewBuilder
    private var knownDevicesSection: some View {
        Section {
            if knownPeers.isEmpty {
                Text("No paired devices yet.")
                    .font(.system(size: 12.5))
                    .foregroundStyle(ADTheme.textTertiary)
            }
            ForEach(knownPeers, id: \.deviceId) { record in
                VStack(alignment: .leading, spacing: 5) {
                    HStack {
                        Text(record.displayLabel)
                            .font(.system(size: 14, weight: .semibold))
                        Spacer()
                        Text(trustTitle(record.trustState))
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundStyle(trustTint(record.trustState))
                    }
                    Text(record.deviceId)
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundStyle(ADTheme.textTertiary)
                        .lineLimit(1)
                    HStack {
                        Text("Paired \(record.pairedAt.formatted(date: .abbreviated, time: .shortened))")
                            .font(.system(size: 11))
                            .foregroundStyle(ADTheme.textTertiary)
                        Spacer()
                        if record.trustState == .trusted {
                            Button("Revoke", role: .destructive) {
                                pendingRevocation = record
                            }
                        } else {
                            Button("Remove", role: .destructive) {
                                pendingRemoval = record
                            }
                        }
                    }
                    .buttonStyle(.borderless)
                }
                .padding(.vertical, 2)
            }
        } header: {
            Text("Known devices")
        } footer: {
            Text("Pending devices have completed the cryptographic exchange but not SAS verification.")
        }
    }

    @ViewBuilder
    private var hostSection: some View {
        if hostSession.state != .completed, let code = hostSession.code {
            Section {
                PairingQRCodeView(code: code)
                Text("Scan this short-lived invite with the other device.")
                    .font(.system(size: 12))
                    .foregroundStyle(ADTheme.textSecondary)
                DisclosureGroup("Can't scan? Copy invite") {
                    Text(code)
                        .font(.system(size: 9, design: .monospaced))
                        .foregroundStyle(ADTheme.textTertiary)
                        .lineLimit(4)
                        .textSelection(.enabled)
                    Button {
                        UIPasteboard.general.string = code
                        notice = "Pairing invite copied."
                    } label: {
                        Label("Copy pairing invite", systemImage: "doc.on.doc")
                    }
                }
            } header: {
                Text("Share invite")
            } footer: {
                Text("The invite expires automatically and contains no private device key.")
            }
        }

        sessionStatusSection(hostSession)
    }

    @ViewBuilder
    private var browserPairingSection: some View {
        if environment.browserEndpoint.state == .running || environment.browserPairingBridge != nil {
            Section {
                if let bridge = environment.browserPairingBridge {
                    browserPairingStatus(bridge)
                } else {
                    Button {
                        startBrowserPairing()
                    } label: {
                        Label("Pair a browser tab", systemImage: "globe")
                    }
                }
            } header: {
                Text("Browser pairing")
            } footer: {
                Text("Creates a short-lived code over the browser endpoint pairing relay. A tab opened from the pairing URL joins this pairing; compare the verification code before trusting it.")
            }
        }
    }

    @ViewBuilder
    private func browserPairingStatus(_ bridge: AdPairRelayBridge) -> some View {
        if let pin = bridge.pin {
            VStack(alignment: .leading, spacing: 8) {
                Text("PIN")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(ADTheme.textTertiary)
                Text(pin)
                    .font(.system(size: 34, weight: .bold, design: .monospaced))
                    .tracking(6)
                    .textSelection(.enabled)
            }
            .padding(.vertical, 6)
        }

        if let code = bridge.code {
            Text(code)
                .font(.system(size: 9, design: .monospaced))
                .foregroundStyle(ADTheme.textTertiary)
                .lineLimit(4)
                .textSelection(.enabled)

            Button {
                UIPasteboard.general.string = code
                notice = "Browser pairing code copied."
            } label: {
                Label("Copy browser pairing code", systemImage: "doc.on.doc")
            }
        }

        HStack {
            Text("Status")
            Spacer()
            Text(browserBridgeTitle(bridge.state))
                .foregroundStyle(ADTheme.textSecondary)
        }

        if bridge.state == .awaitingUserVerification,
           let sas = bridge.shortAuthenticationString {
            VStack(alignment: .leading, spacing: 8) {
                Text("Verification code")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(ADTheme.textTertiary)
                Text(sas)
                    .font(.system(size: 32, weight: .bold, design: .monospaced))
                    .tracking(5)
                    .textSelection(.enabled)
                Text("Both screens must show the same code.")
                    .font(.system(size: 11.5))
                    .foregroundStyle(ADTheme.textSecondary)
            }
            .padding(.vertical, 4)

            Button {
                confirmBrowserBridge(bridge, displayedCode: sas)
            } label: {
                Label("Codes match — trust browser", systemImage: "checkmark.shield")
            }
        }

        Button(role: .destructive) {
            environment.cancelBrowserPairingRelay()
        } label: {
            Label("Cancel browser pairing", systemImage: "xmark.circle")
        }
    }

    private func startBrowserPairing() {
        notice = nil
        errorMessage = nil
        do {
            try environment.activateBrowserPairingRelay(mode: .qrSecret)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func confirmBrowserBridge(_ bridge: AdPairRelayBridge, displayedCode: String) {
        notice = nil
        errorMessage = nil
        do {
            _ = try bridge.confirmShortAuthenticationString(displayedCode)
            notice = "Codes matched. Browser pairing verified and trusted."
            refreshPeers()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func browserBridgeTitle(_ state: AdPairRelayBridge.State) -> String {
        switch state {
        case .idle: return "Idle"
        case .waitingForResponse: return "Waiting for the browser tab"
        case .awaitingVerifierResponse: return "Exchanging keys"
        case .awaitingUserVerification: return "Awaiting verification"
        case .completed: return "Trusted"
        case .failed(let message): return "Failed: \(message)"
        }
    }

    @ViewBuilder
    private var controllerSection: some View {
        Section {
            Text("Scan the invite on the other device. Secure pairing starts automatically.")
                .font(.system(size: 12.5))
                .foregroundStyle(ADTheme.textSecondary)
            Button {
                isScanningQR = true
            } label: {
                Label("Scan pairing QR", systemImage: "qrcode.viewfinder")
            }
            .foregroundStyle(ADTheme.accent)
        } header: {
            Text("Join a device")
        }

        DisclosureGroup("Enter an invite manually", isExpanded: $isManualInviteExpanded) {
            TextField("Paste pairing invite", text: $enteredCode, axis: .vertical)
                .font(.system(size: 11, design: .monospaced))
                .lineLimit(2...5)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .onChange(of: enteredCode) { _, value in
                    updateControllerInviteMode(for: value)
                }

            Button {
                if let value = UIPasteboard.general.string {
                    enteredCode = value.trimmingCharacters(in: .whitespacesAndNewlines)
                }
            } label: {
                Label("Paste invite", systemImage: "doc.on.clipboard")
            }

            if controllerCodeRequiresPIN {
                TextField("Six-digit PIN", text: $enteredPin)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .font(.system(size: 18, design: .monospaced))
                    .onChange(of: enteredPin) { _, value in
                        let digits = String(value.filter { ("0"..."9").contains($0) }.prefix(AdPairCodec.pinDigits))
                        if digits != value { enteredPin = digits }
                    }
            }

            Button {
                Task { await join() }
            } label: {
                Label("Connect", systemImage: "arrow.right.circle")
            }
            .disabled(
                enteredCode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    || controllerSession.state != .idle
                    || (controllerCodeRequiresPIN && enteredPin.count != AdPairCodec.pinDigits)
            )
        }

        sessionStatusSection(controllerSession)
    }

    @ViewBuilder
    private func sessionStatusSection(_ session: AdPairLiveSession) -> some View {
        Section {
            HStack {
                Text("Status")
                Spacer()
                Text(statusTitle(session.state, session: session))
                    .foregroundStyle(statusTint(session.state))
            }

            if session.state == .awaitingUserVerification,
               let sas = session.shortAuthenticationString {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Compare verification codes")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(ADTheme.textTertiary)
                    Text(sas)
                        .font(.system(size: 32, weight: .bold, design: .monospaced))
                        .tracking(5)
                        .textSelection(.enabled)
                    Text("Continue only if both devices show the same code.")
                        .font(.system(size: 11.5))
                        .foregroundStyle(ADTheme.textSecondary)
                }
                .padding(.vertical, 4)

                Button {
                    confirm(session, displayedCode: sas)
                } label: {
                    Label("Codes match — trust and sync", systemImage: "checkmark.shield")
                }
            }

            if session.state == .completed {
                Button(action: resetFlow) {
                    Label("Pair another device", systemImage: "plus.circle")
                }
            } else if case .failed(_) = session.state {
                Button(action: resetFlow) {
                    Label("Start over", systemImage: "arrow.counterclockwise")
                }
            } else if session.state != .idle {
                Button(role: .destructive, action: resetFlow) {
                    Label("Cancel pairing", systemImage: "xmark.circle")
                }
            }
        } header: {
            Text("Pairing status")
        }
    }

    private func beginHostFlow() {
        reset()
        role = .host
        Task { await startHost() }
    }

    private func beginControllerFlow() {
        reset()
        role = .controller
        isScanningQR = true
    }

    private func resetFlow() {
        reset()
        role = nil
    }

    private func startHost() async {
        notice = nil
        errorMessage = nil
        controllerSession.cancel()
        do {
            try await hostSession.startHost(mode: .qrSecret)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func join(code: String? = nil) async {
        notice = nil
        errorMessage = nil
        hostSession.cancel()
        let pairingCode = (code ?? enteredCode).trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            try await controllerSession.join(
                code: pairingCode,
                pin: enteredPin.isEmpty ? nil : enteredPin
            )
            enteredCode = ""
            enteredPin = ""
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private var controllerCodeRequiresPIN: Bool {
        controllerInviteMode == .pin
    }

    private func updateControllerInviteMode(for code: String) {
        inviteModeTask?.cancel()
        controllerInviteMode = nil
        let normalizedCode = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !normalizedCode.isEmpty else { return }
        let now = Date()
        let localDeviceId = environment.identity?.deviceId
        inviteModeTask = Task {
            try? await Task.sleep(nanoseconds: 120_000_000)
            guard !Task.isCancelled else { return }
            let modeValue = await Task.detached(priority: .utility) {
                try? AdPairCodec.parse(
                    normalizedCode,
                    options: AdPairCodeParseOptions(now: now, localDeviceId: localDeviceId)
                ).mode.rawValue
            }.value
            guard !Task.isCancelled,
                  enteredCode.trimmingCharacters(in: .whitespacesAndNewlines) == normalizedCode else {
                return
            }
            controllerInviteMode = modeValue.flatMap(AdPairCode.Mode.init(rawValue:))
        }
    }

    private func confirm(_ session: AdPairLiveSession, displayedCode: String) {
        notice = nil
        errorMessage = nil
        do {
            let keys = try session.confirmShortAuthenticationString(displayedCode)
            settings.fabricEnabled = true
            environment.trustedPeerDidConfirm(endpointId: session.remoteEndpointID)
            var reconnectCredentialSaved = false
            var reconnectSaveError: String?
            do {
                reconnectCredentialSaved = try environment.saveTrustedPeerReconnectTicket(
                    session.isHost ? nil : session.peerEndpointTicket,
                    deviceId: session.peerDeviceId,
                    endpointId: session.remoteEndpointID
                )
            } catch {
                reconnectSaveError = error.localizedDescription
            }

            do {
                if session.isHost {
                    guard let endpointID = session.remoteEndpointID else {
                        throw AdPairLiveError.peerUnavailable(
                            "The paired peer endpoint is unavailable."
                        )
                    }
                    try environment.activateWorkspaceSyncForHost(
                        pairingKeys: keys,
                        remoteEndpointID: endpointID
                    )
                } else {
                    guard let hostDeviceId = session.peerDeviceId else {
                        throw AdPairLiveError.peerUnavailable(
                            "The paired host identity is unavailable."
                        )
                    }
                    try environment.activateWorkspaceSync(
                        pairingKeys: keys,
                        hostDeviceId: hostDeviceId
                    )
                }
                if let reconnectSaveError {
                    notice = "Pairing verified and workspace sync activated. Reconnect could not be saved: \(reconnectSaveError)"
                } else if reconnectCredentialSaved {
                    notice = "Pairing verified, workspace sync activated, and trusted-peer reconnect saved securely."
                } else if session.isHost {
                    notice = "Pairing verified. This host will accept trusted controllers while its endpoint is enabled."
                } else {
                    notice = "Pairing verified and workspace sync activated. Reconnect details were not available to save."
                }
            } catch {
                notice = "Pairing verified. Workspace sync is unavailable: \(error.localizedDescription)"
            }
            refreshPeers()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func revoke(_ record: PairedPeerRecord) {
        do {
            try environment.revokePairedDevice(deviceId: record.deviceId)
            notice = "Trust revoked for \(record.displayLabel)."
            errorMessage = nil
            refreshPeers()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func remove(_ record: PairedPeerRecord) {
        do {
            guard let registry = environment.deviceRegistry else {
                throw DeviceRegistryError.peerNotFound(record.deviceId)
            }
            try environment.removePairedDevice(deviceId: record.deviceId)
            notice = "Removed \(record.displayLabel) from this device."
            errorMessage = nil
            refreshPeers()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func refreshPeers() {
        knownPeers = environment.deviceRegistry?.peers ?? []
    }

    private func trustTitle(_ state: DeviceTrustState) -> String {
        switch state {
        case .pending: return "Awaiting SAS"
        case .trusted: return "Trusted"
        case .revoked: return "Revoked"
        }
    }

    private func trustTint(_ state: DeviceTrustState) -> Color {
        switch state {
        case .pending: return ADTheme.amber
        case .trusted: return ADTheme.accent
        case .revoked: return .red
        }
    }

    private func reset() {
        inviteModeTask?.cancel()
        inviteModeTask = nil
        controllerInviteMode = nil
        hostSession.cancel()
        controllerSession.cancel()
        enteredCode = ""
        enteredPin = ""
        isManualInviteExpanded = false
        notice = nil
        errorMessage = nil
    }

    private func statusTitle(
        _ state: AdPairLiveSession.State,
        session: AdPairLiveSession
    ) -> String {
        switch state {
        case .idle: return "Not started"
        case .waitingForController: return "Waiting for the other device to scan"
        case .awaitingShare: return session.isHost ? "Preparing secure invite" : "Connecting securely"
        case .awaitingVerifierResponse: return "Verifying peer"
        case .awaitingInitiatorFinish: return "Finishing verification"
        case .awaitingUserVerification: return "Compare codes"
        case .completed: return "Paired"
        case .failed: return "Failed"
        }
    }

    private func statusTint(_ state: AdPairLiveSession.State) -> Color {
        switch state {
        case .completed: return ADTheme.accent
        case .failed: return .red
        case .awaitingUserVerification: return ADTheme.amber
        default: return ADTheme.textSecondary
        }
    }

}

private struct PairingQRCodeView: View {
    let code: String
    @State private var image: UIImage?

    var body: some View {
        HStack {
            Spacer()
            Group {
                if let image {
                    Image(uiImage: image)
                        .interpolation(.none)
                        .resizable()
                        .scaledToFit()
                } else {
                    ProgressView("Preparing invite…")
                        .tint(ADTheme.accent)
                        .frame(width: 220, height: 220)
                }
            }
            .frame(width: 220, height: 220)
            .padding(12)
            .background(Color.white)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            Spacer()
        }
        .task(id: code) {
            image = nil
            let rendered = await Task.detached(priority: .userInitiated) {
                Self.makeImage(for: code)
            }.value
            guard !Task.isCancelled else { return }
            image = rendered
        }
    }

    private static let context = CIContext()

    private static func makeImage(for value: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(value.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        let scaled = output.transformed(by: CGAffineTransform(scaleX: 10, y: 10))
        guard let cgImage = context.createCGImage(scaled, from: scaled.extent) else {
            return nil
        }
        return UIImage(cgImage: cgImage)
    }
}
