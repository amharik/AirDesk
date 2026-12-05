import AppKit
import SwiftUI

struct MacWorkspaceHomeView: View {
    @EnvironmentObject private var model: MacWorkspaceModel
    @State private var workspaceName = "Personal Workspace"

    var body: some View {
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
                .frame(maxWidth: .infinity, maxHeight: .infinity)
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

            Spacer(minLength: 24)
            footer
        }
        .padding(32)
        .frame(maxWidth: 760, maxHeight: .infinity, alignment: .topLeading)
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
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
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

            VStack(alignment: .leading, spacing: 6) {
                Toggle(
                    "Launch AirDesk at login",
                    isOn: Binding(
                        get: { model.launchAtLoginEnabled },
                        set: { model.setLaunchAtLogin($0) }
                    )
                )
                .accessibilityIdentifier("launch-at-login-toggle")
                Text("Reopens this local workspace after you sign in. macOS may ask you to approve it in System Settings → General → Login Items.")
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.top, 4)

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

            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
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
            Text("Local-only host MVP")
                .font(.subheadline.weight(.semibold))
            Text("Runtime launch, paired-device control, and workspace sync are not wired into this Mac app yet.")
                .font(.callout)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(.quaternary.opacity(0.35), in: RoundedRectangle(cornerRadius: 12))
    }
}
