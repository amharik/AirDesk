import AppKit
import CoreImage.CIFilterBuiltins
import SwiftUI

struct MacPairingCenterView: View {
    @EnvironmentObject private var pairing: MacPairingModel
    @State private var enteredSAS = ""
    @State private var peerToRevoke: PairedPeerRecord?
    @State private var peerToRemove: PairedPeerRecord?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline) {
                Label("Paired Devices", systemImage: "qrcode")
                    .font(.title2.weight(.semibold))
                Spacer()
                Text(pairing.transportState.title)
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .accessibilityIdentifier("mac-pairing-transport-state")
            }

            Text("Pairing establishes device trust only. This Mac remains the workspace authority. Remote control is a separate, temporary grant for one connected device and can be reclaimed here at any time.")
                .font(.callout)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)

            if let setupError = pairing.setupError {
                Label(setupError, systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(.red)
                    .accessibilityIdentifier("mac-pairing-setup-error")
            } else if pairing.transportState == .stopped || pairing.transportState == .failed {
                Button("Create QR Invite") {
                    pairing.startPairing()
                }
                .keyboardShortcut(.defaultAction)
                .accessibilityIdentifier("mac-create-pairing-invite")
            } else {
                HStack {
                    Button(pairing.inviteCode == nil ? "Create QR Invite" : "New QR Invite") {
                        enteredSAS = ""
                        pairing.startPairing()
                    }
                    .accessibilityIdentifier("mac-create-pairing-invite")
                    Spacer()
                    Button("Stop Invitations", role: .destructive) {
                        enteredSAS = ""
                        pairing.stopPairing()
                    }
                    .accessibilityIdentifier("mac-disable-pairing")
                }
            }

            if let inviteCode = pairing.inviteCode,
               let qrImage = Self.qrImage(for: inviteCode) {
                HStack(alignment: .top, spacing: 18) {
                    Image(nsImage: qrImage)
                        .resizable()
                        .interpolation(.none)
                        .frame(width: 176, height: 176)
                        .padding(8)
                        .background(.white, in: RoundedRectangle(cornerRadius: 8))
                        .accessibilityLabel("Short-lived AirDesk pairing QR code")

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Scan with the iPhone or Android controller")
                            .font(.headline)
                        Text("This QR invite expires after one minute and contains no private device key.")
                            .font(.callout)
                            .foregroundStyle(.secondary)
                        Text(inviteCode)
                            .font(.system(size: 9, design: .monospaced))
                            .lineLimit(4)
                            .textSelection(.enabled)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(14)
                .background(.quaternary.opacity(0.28), in: RoundedRectangle(cornerRadius: 12))
            }

            if pairing.pairingState == .awaitingUserVerification,
               let shortAuthenticationString = pairing.shortAuthenticationString {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Compare this code on both devices")
                        .font(.headline)
                    Text(shortAuthenticationString)
                        .font(.system(size: 30, weight: .semibold, design: .monospaced))
                        .accessibilityIdentifier("mac-pairing-sas")
                    TextField("Enter the same six-digit code", text: $enteredSAS)
                        .textFieldStyle(.roundedBorder)
                        .frame(maxWidth: 260)
                        .accessibilityIdentifier("mac-pairing-sas-entry")
                    Button("Confirm Device Trust") {
                        pairing.confirmTrust(using: enteredSAS)
                        enteredSAS = ""
                    }
                    .disabled(enteredSAS.trimmingCharacters(in: .whitespacesAndNewlines) != shortAuthenticationString)
                    .accessibilityIdentifier("mac-confirm-device-trust")
                    Text("The device remains pending until you confirm the matching code.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(.quaternary.opacity(0.28), in: RoundedRectangle(cornerRadius: 12))
            }

            if let pairingError = pairing.pairingError {
                Label(pairingError, systemImage: "exclamationmark.triangle.fill")
                    .font(.callout)
                    .foregroundStyle(.red)
                    .accessibilityIdentifier("mac-pairing-error")
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("Known devices")
                    .font(.headline)
                if pairing.pairedPeers.isEmpty {
                    Text("No paired devices yet.")
                        .font(.callout)
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(pairing.pairedPeers, id: \.deviceId) { record in
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(record.displayLabel)
                                    .font(.subheadline.weight(.medium))
                                Text(record.deviceId)
                                    .font(.caption.monospaced())
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }
                            Spacer()
                            if record.trustState == .trusted {
                                VStack(alignment: .trailing, spacing: 4) {
                                    Text(pairing.isConnected(record) ? "Trusted · Connected" : "Trusted · Offline")
                                        .font(.caption.weight(.medium))
                                        .foregroundStyle(pairing.isConnected(record) ? Color.green : Color.secondary)
                                    Button {
                                        if pairing.isConnected(record) {
                                            pairing.disconnect(record)
                                        } else {
                                            Task { await pairing.reconnect(record) }
                                        }
                                    } label: {
                                        Text(pairing.isConnected(record) ? "Disconnect" : pairing.reconnectingPeerDeviceIDs.contains(record.deviceId) ? "Connecting…" : "Reconnect")
                                    }
                                    .buttonStyle(.borderless)
                                    .disabled(pairing.reconnectingPeerDeviceIDs.contains(record.deviceId))
                                    if let reconnectError = pairing.reconnectErrorByDeviceID[record.deviceId] {
                                        Text(reconnectError)
                                            .font(.caption2)
                                            .foregroundStyle(.red)
                                            .multilineTextAlignment(.trailing)
                                            .frame(maxWidth: 190, alignment: .trailing)
                                    }
                                    if pairing.hasRemoteControl(record) {
                                        Button("Reclaim Local Control") { pairing.reclaimRemoteControl() }
                                            .buttonStyle(.borderless)
                                            .accessibilityIdentifier("mac-reclaim-remote-control")
                                    } else {
                                        Button("Grant Remote Control") { pairing.grantRemoteControl(record) }
                                            .buttonStyle(.borderless)
                                            .disabled(!pairing.canGrantRemoteControl(record))
                                            .accessibilityIdentifier("mac-grant-remote-control")
                                    }
                                    Button("Revoke", role: .destructive) { peerToRevoke = record }
                                        .buttonStyle(.borderless)
                                }
                            } else {
                                VStack(alignment: .trailing, spacing: 4) {
                                    Text(trustTitle(record.trustState))
                                        .font(.caption.weight(.medium))
                                        .foregroundStyle(.secondary)
                                    Button("Remove", role: .destructive) { peerToRemove = record }
                                        .buttonStyle(.borderless)
                                }
                            }
                        }
                        .padding(.vertical, 6)
                        Divider()
                    }
                }
                Text("A remote-control grant only injects input into the Wanix desktop shell. It does not grant workspace ownership, macOS system-wide input access, or workspace-command routing.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(14)
            .background(.quaternary.opacity(0.2), in: RoundedRectangle(cornerRadius: 12))
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.quaternary.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
        .confirmationDialog(
            peerToRevoke.map { "Revoke trust for \($0.displayLabel)?" } ?? "Revoke device trust?",
            isPresented: Binding(
                get: { peerToRevoke != nil },
                set: { if !$0 { peerToRevoke = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Revoke Trust", role: .destructive) {
                if let peerToRevoke { pairing.revoke(peerToRevoke) }
                peerToRevoke = nil
            }
            Button("Cancel", role: .cancel) { peerToRevoke = nil }
        } message: {
            Text("This Mac will reject future pairing attempts from this device. The other device is not notified until a revocation channel is added.")
        }
        .confirmationDialog(
            peerToRemove.map { "Remove \($0.displayLabel)?" } ?? "Remove device record?",
            isPresented: Binding(
                get: { peerToRemove != nil },
                set: { if !$0 { peerToRemove = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Remove Record", role: .destructive) {
                if let peerToRemove { pairing.remove(peerToRemove) }
                peerToRemove = nil
            }
            Button("Cancel", role: .cancel) { peerToRemove = nil }
        } message: {
            Text("This removes the local pairing record. It does not change trust on the other device.")
        }
    }

    static func qrImage(for code: String) -> NSImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(code.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage,
              let cgImage = CIContext().createCGImage(output, from: output.extent) else {
            return nil
        }
        return NSImage(cgImage: cgImage, size: NSSize(width: 192, height: 192))
    }

    private func trustTitle(_ state: DeviceTrustState) -> String {
        switch state {
        case .pending: return "Pending"
        case .trusted: return "Trusted"
        case .revoked: return "Revoked"
        }
    }
}
