import Combine
import Foundation
import ServiceManagement

@MainActor
final class MacWorkspaceModel: ObservableObject {
    @Published private(set) var workspace: WorkspaceManifest?
    @Published private(set) var recoveryMessage: String?
    @Published private(set) var bootstrapError: String?
    @Published var errorMessage: String?
    @Published private(set) var launchAtLoginEnabled = SMAppService.mainApp.status == .enabled

    let hostName: String
    let storageDescription = "Application Support/AirDesk/Workspace"

    private let store: NativeWorkspaceStore?
    private let host: WorkspaceHost?
    private let owner: WorkspaceOwner

    init(
        storageDirectory: URL? = nil,
        deviceId: String? = nil,
        hostName: String? = nil
    ) {
        let resolvedDeviceId = deviceId ?? Self.installationDeviceId()
        let localUserName = NSFullUserName().trimmingCharacters(in: .whitespacesAndNewlines)
        self.owner = WorkspaceOwner(
            identityId: "local.\(resolvedDeviceId)",
            displayName: localUserName.isEmpty ? "Local user" : localUserName
        )
        self.hostName = hostName ?? ProcessInfo.processInfo.hostName

        do {
            let store: NativeWorkspaceStore
            if let storageDirectory {
                store = try NativeWorkspaceStore(directory: storageDirectory)
            } else {
                store = try NativeWorkspaceStore.applicationSupport()
            }
            let host = try WorkspaceHost(store: store, deviceId: resolvedDeviceId)
            self.store = store
            self.host = host
            self.workspace = host.currentManifest
            self.recoveryMessage = store.lastRecoveryWarning?.localizedDescription
        } catch {
            self.store = nil
            self.host = nil
            self.workspace = nil
            self.recoveryMessage = nil
            self.bootstrapError = error.localizedDescription
        }
    }

    func createWorkspace(named name: String) {
        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else {
            errorMessage = "Enter a workspace name."
            return
        }
        guard workspace == nil else {
            errorMessage = "A workspace already exists on this Mac."
            return
        }
        guard let host else {
            errorMessage = bootstrapError ?? "The local workspace host is unavailable."
            return
        }

        do {
            workspace = try host.create(owner: owner, name: trimmedName)
            recoveryMessage = store?.lastRecoveryWarning?.localizedDescription
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func reopenWorkspace() {
        guard let host else {
            errorMessage = bootstrapError ?? "The local workspace host is unavailable."
            return
        }

        do {
            workspace = try host.load()
            recoveryMessage = store?.lastRecoveryWarning?.localizedDescription
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func setLaunchAtLogin(_ enabled: Bool) {
        do {
            if enabled {
                try SMAppService.mainApp.register()
            } else {
                try SMAppService.mainApp.unregister()
            }
            launchAtLoginEnabled = SMAppService.mainApp.status == .enabled
            errorMessage = nil
        } catch {
            launchAtLoginEnabled = SMAppService.mainApp.status == .enabled
            errorMessage = error.localizedDescription
        }
    }

    private static func installationDeviceId() -> String {
        let defaults = UserDefaults.standard
        let key = "com.airdesk.mac.local-host-id"
        if let existing = defaults.string(forKey: key) {
            return existing
        }
        let created = UUID().uuidString.lowercased()
        defaults.set(created, forKey: key)
        return created
    }
}
