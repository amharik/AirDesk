import AppKit
import SwiftUI

struct MacWorkspaceHomeView: View {
    @EnvironmentObject private var model: MacWorkspaceModel
    @State private var workspaceName = "Personal Workspace"

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                header
                Divider()
                    .padding(.vertical, 24)

                if let bootstrapError = model.bootstrapError {
                    ContentUnavailableView(
                        "Workspace Host Unavailable",
                        systemImage: "externaldrive.badge.xmark",
                        description: Text(bootstrapError)
                    )
                    .frame(maxWidth: .infinity, minHeight: 280)
                } else if let workspace = model.workspace {
                    workspaceSummary(workspace)
                } else {
                    createWorkspaceForm
                }

                if let recoveryMessage = model.recoveryMessage {
                    Label(recoveryMessage, systemImage: "exclamationmark.triangle.fill")
                        .font(.callout)
                        .foregroundStyle(.orange)
                        .padding(.top, 18)
                        .accessibilityIdentifier("workspace-recovery-warning")
                }

                if let errorMessage = model.errorMessage {
                    Text(errorMessage)
                        .font(.callout)
                        .foregroundStyle(.red)
                        .padding(.top, 12)
                        .accessibilityIdentifier("workspace-error")
                }

                footer
                    .padding(.top, 24)
            }
            .padding(32)
            .frame(maxWidth: 900, alignment: .topLeading)
            .frame(maxWidth: .infinity, alignment: .topLeading)
        }
        .background(Color(nsColor: .windowBackgroundColor))
    }

    private var header: some View {
        HStack(alignment: .top, spacing: 16) {
            Image(systemName: "externaldrive.connected.to.line.below")
                .font(.system(size: 30, weight: .medium))
                .foregroundStyle(.tint)
                .frame(width: 48, height: 48)
                .background(.tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))

            VStack(alignment: .leading, spacing: 5) {
                Text("AirDesk Workspace Host")
                    .font(.largeTitle.weight(.semibold))
                Text("A durable, local workspace on \(model.hostName)")
                    .foregroundStyle(.secondary)
            }
            Spacer()
        }
    }

    private var createWorkspaceForm: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("No workspace yet", systemImage: "square.dashed")
                .font(.title2.weight(.semibold))

            Text("Create a local workspace. Its manifest and recovery journal stay on this Mac.")
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)

            HStack(spacing: 12) {
                TextField("Workspace name", text: $workspaceName)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("workspace-name-field")

                Button("Create Workspace") {
                    model.createWorkspace(named: workspaceName)
                }
                .keyboardShortcut(.defaultAction)
                .disabled(workspaceName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .accessibilityIdentifier("create-workspace-button")
            }
            .frame(maxWidth: 560)
        }
        .frame(maxWidth: .infinity, minHeight: 280, alignment: .topLeading)
    }

    private func workspaceSummary(_ workspace: WorkspaceManifest) -> some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack(spacing: 10) {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundStyle(.green)
                Text("Workspace available on this Mac")
                    .font(.headline)
            }

            Text(workspace.metadata.name)
                .font(.system(size: 30, weight: .semibold))
                .accessibilityIdentifier("workspace-name")

            HStack(spacing: 12) {
                metric(title: "Revision", value: "\(workspace.revision)")
                metric(title: "Workspace sequence", value: "\(workspace.workspaceSeq)")
                metric(title: "Host epoch", value: "\(workspace.recovery.hostEpoch)")
            }

            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    Label(model.desktopRuntimeState.title, systemImage: runtimeSymbol)
                        .font(.headline)
                        .accessibilityIdentifier("desktop-runtime-state")
                    Spacer()
                    if model.desktopRuntimeState == .stopped || model.desktopRuntimeState == .failed {
                        Button(model.desktopRuntimeState == .failed ? "Restart Desktop" : "Start Desktop") {
                            model.startDesktop()
                        }
                        .keyboardShortcut(.defaultAction)
                        .accessibilityIdentifier("start-desktop-button")
                    }
                    if model.desktopRuntimeState != .stopped {
                        Button("Stop") {
                            model.stopDesktop()
                        }
                        .accessibilityIdentifier("stop-desktop-button")
                    }
                }

                ZStack {
                    MacWanixRuntimeSurface(runtime: model.runtime)
                    if model.desktopRuntimeState == .stopped {
                        ContentUnavailableView(
                            "Desktop Stopped",
                            systemImage: "desktopcomputer",
                            description: Text("Start the foreground Wanix runtime to open this workspace.")
                        )
                        .background(Color(nsColor: .windowBackgroundColor))
                    } else if model.desktopRuntimeState == .failed {
                        ContentUnavailableView(
                            "Desktop Failed",
                            systemImage: "exclamationmark.triangle",
                            description: Text(model.desktopRuntimeError ?? "Restart the desktop to try again.")
                        )
                        .background(Color(nsColor: .windowBackgroundColor))
                    } else if model.desktopRuntimeState == .starting || model.desktopRuntimeState == .recovering {
                        ProgressView(model.desktopRuntimeState == .recovering ? "Recovering Wanix…" : "Starting Wanix…")
                            .padding(18)
                            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                    }
                }
                .frame(height: 440)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(.quaternary, lineWidth: 1))
                .accessibilityIdentifier("desktop-runtime-surface")

                if let runtimeError = model.desktopRuntimeError {
                    Label(runtimeError, systemImage: "exclamationmark.triangle.fill")
                        .font(.callout)
                        .foregroundStyle(.red)
                        .accessibilityIdentifier("desktop-runtime-error")
                }
                if let runtimeRecoveryMessage = model.runtimeRecoveryMessage {
                    Text(runtimeRecoveryMessage)
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("desktop-runtime-recovery")
                }
            }
            .padding(18)
            .background(.quaternary.opacity(0.25), in: RoundedRectangle(cornerRadius: 14))

            VStack(alignment: .leading, spacing: 6) {
                Toggle(
                    "Launch AirDesk at login",
                    isOn: Binding(
                        get: { model.launchAtLoginEnabled },
                        set: { model.setLaunchAtLogin($0) }
                    )
                )
                .accessibilityIdentifier("launch-at-login-toggle")
                Text("Reopens this host and restarts the desktop only when its saved desired state is running. macOS may ask you to approve the login item in System Settings → General → Login Items.")
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.top, 4)

            MacPairingCenterView()

            VStack(alignment: .leading, spacing: 6) {
                Text("Local storage")
                    .font(.subheadline.weight(.medium))
                Text(model.storageDescription)
                    .font(.callout.monospaced())
                    .foregroundStyle(.secondary)
            }
            .padding(.top, 4)

            Button("Reload Workspace") {
                model.reopenWorkspace()
            }
            .accessibilityIdentifier("reload-workspace-button")
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private var runtimeSymbol: String {
        switch model.desktopRuntimeState {
        case .stopped: return "stop.circle"
        case .starting: return "hourglass"
        case .running: return "checkmark.circle.fill"
        case .recovering: return "arrow.clockwise.circle"
        case .failed: return "exclamationmark.triangle.fill"
        }
    }

    private func metric(title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title)
                .font(.caption)
                .foregroundStyle(.secondary)
            Text(value)
                .font(.title3.monospacedDigit().weight(.medium))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 10))
    }

    private var footer: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text("Foreground local host")
                .font(.subheadline.weight(.semibold))
            Text("Wanix runs in a Mac-owned WebKit runtime using the bundled desktop shell. Pairing establishes device trust; remote input requires a separate temporary grant on this Mac. Workspace-command routing and sync remain unwired.")
                .font(.callout)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(.quaternary.opacity(0.35), in: RoundedRectangle(cornerRadius: 12))
    }
}

private struct MacWanixRuntimeSurface: NSViewRepresentable {
    let runtime: MacWanixRuntime

    func makeCoordinator() -> Coordinator {
        Coordinator(runtime: runtime)
    }

    func makeNSView(context: Context) -> NSView {
        let container = NSView()
        runtime.attach(to: container)
        return container
    }

    func updateNSView(_ nsView: NSView, context: Context) {
        runtime.attach(to: nsView)
    }

    static func dismantleNSView(_ nsView: NSView, coordinator: Coordinator) {
        coordinator.runtime.detach(from: nsView)
    }

    final class Coordinator {
        let runtime: MacWanixRuntime

        init(runtime: MacWanixRuntime) {
            self.runtime = runtime
        }
    }
}
