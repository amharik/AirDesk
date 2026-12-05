import Combine
import Foundation
import ServiceManagement

@MainActor
final class MacWorkspaceModel: ObservableObject {
    static let desktopApplicationId = "airdesk.wanix.desktop"
    static let desktopInstanceId = "wanix.desktop"

    @Published private(set) var workspace: WorkspaceManifest?
    @Published private(set) var recoveryMessage: String?
    @Published private(set) var bootstrapError: String?
    @Published var errorMessage: String?
    @Published private(set) var launchAtLoginEnabled = SMAppService.mainApp.status == .enabled
    @Published private(set) var desktopRuntimeState: MacDesktopRuntimeState = .stopped
    @Published private(set) var desktopRuntimeError: String?
    @Published private(set) var runtimeRecoveryMessage: String?

    let hostName: String
    let storageDescription = "Application Support/AirDesk/Workspace"
    let runtime: MacWanixRuntime

    private let store: NativeWorkspaceStore?
    private let host: WorkspaceHost?
    private let owner: WorkspaceOwner
    private let assetServerPort: UInt16

    init(
        storageDirectory: URL? = nil,
        deviceId: String? = nil,
        hostName: String? = nil,
        autoResumeDesiredRuntime: Bool = true
    ) {
        let resolvedDeviceId = deviceId ?? Self.installationDeviceId()
        let localUserName = NSFullUserName().trimmingCharacters(in: .whitespacesAndNewlines)
        self.owner = WorkspaceOwner(
            identityId: "local.\(resolvedDeviceId)",
            displayName: localUserName.isEmpty ? "Local user" : localUserName
        )
        self.hostName = hostName ?? ProcessInfo.processInfo.hostName
        self.assetServerPort = Self.installationAssetServerPort()
        let runtime = MacWanixRuntime()
        self.runtime = runtime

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

        runtime.onStateChange = { [weak self] state, error in
            self?.desktopRuntimeState = state
            self?.desktopRuntimeError = error
        }

        if Self.desktopInstance(in: workspace)?.desiredState == .running {
            runtimeRecoveryMessage = "AirDesk restarted the Wanix runtime from its saved running intent. The previous live process did not survive app termination."
            if autoResumeDesiredRuntime {
                Task { @MainActor [weak self] in
                    await Task.yield()
                    self?.startDesktop(recovering: true)
                }
            }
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

    func startDesktop(recovering: Bool = false) {
        guard let workspace else {
            errorMessage = "Create or open a workspace before starting the desktop."
            return
        }
        guard desktopRuntimeState != .starting,
              desktopRuntimeState != .running,
              desktopRuntimeState != .recovering else {
            return
        }

        do {
            _ = try persistDesktopIntent(.running)
            errorMessage = nil
            if !recovering {
                runtimeRecoveryMessage = "The Wanix runtime is running in this Mac process. Workspace state and the live shell process have separate lifecycles."
            }
            runtime.start(
                workspaceName: workspace.metadata.name,
                deviceName: hostName,
                preferredPort: assetServerPort
            )
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func stopDesktop() {
        guard desktopRuntimeState != .stopped else { return }
        do {
            _ = try persistDesktopIntent(.stopped)
            runtime.stop()
            runtimeRecoveryMessage = "The desktop is stopped. Its workspace manifest remains saved on this Mac."
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    @discardableResult
    func persistDesktopIntent(_ desiredState: WorkspaceDesiredState) throws -> WorkspaceManifest {
        guard let host else {
            throw WorkspaceHostError.hostUnavailable(reason: bootstrapError ?? "The local workspace host is unavailable.")
        }
        guard let current = try host.load() else {
            throw WorkspaceHostError.workspaceMissing
        }

        let application = Self.desktopApplication
        let expectedPlacement = WorkspacePlacement(deviceId: host.deviceId, providerId: "wanix")
        let existingInstance = current.instances.first { $0.id == Self.desktopInstanceId }
        var instance = existingInstance ?? WorkspaceApplicationInstance(
            id: Self.desktopInstanceId,
            applicationId: Self.desktopApplicationId,
            desiredState: desiredState,
            placement: expectedPlacement,
            configuration: [:]
        )
        instance.applicationId = Self.desktopApplicationId
        instance.desiredState = desiredState
        instance.placement = expectedPlacement

        let expectedBinding = WorkspaceExecutionBinding(
            instanceId: Self.desktopInstanceId,
            preferredProviderId: "wanix",
            fallbackPolicy: .localOnly,
            pinnedWorld: "wasip1"
        )
        let existingBinding = current.executionBindings.first { $0.instanceId == Self.desktopInstanceId }
        let needsMutation = current.applications.first { $0.id == Self.desktopApplicationId } != application
            || existingInstance != instance
            || existingBinding != expectedBinding
        guard needsMutation else { return current }

        let updated = try host.mutate(expectedWorkspaceSeq: current.workspaceSeq) { manifest in
            if let index = manifest.applications.firstIndex(where: { $0.id == Self.desktopApplicationId }) {
                manifest.applications[index] = application
            } else {
                manifest.applications.append(application)
            }
            if let index = manifest.instances.firstIndex(where: { $0.id == Self.desktopInstanceId }) {
                manifest.instances[index] = instance
            } else {
                manifest.instances.append(instance)
            }
            if let index = manifest.executionBindings.firstIndex(where: { $0.instanceId == Self.desktopInstanceId }) {
                manifest.executionBindings[index] = expectedBinding
            } else {
                manifest.executionBindings.append(expectedBinding)
            }
        }
        workspace = updated
        return updated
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

    private static var desktopApplication: WorkspaceApplication {
        WorkspaceApplication(
            id: desktopApplicationId,
            version: "1.0",
            name: "AirDesk Wanix Desktop",
            entrypoint: "DesktopShell/index.html",
            runtimeTargets: [WorkspaceRuntimeTarget(
                provider: "wanix",
                world: "wasip1",
                architectures: ["wasm32"]
            )],
            requiredCapabilities: ["windows", "terminal", "filesystem", "persistent-storage"],
            presentation: .foreground,
            permissions: [],
            quotas: nil
        )
    }

    private static func desktopInstance(in workspace: WorkspaceManifest?) -> WorkspaceApplicationInstance? {
        workspace?.instances.first { $0.id == desktopInstanceId }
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

    private static func installationAssetServerPort() -> UInt16 {
        let defaults = UserDefaults.standard
        let key = "com.airdesk.mac.local-assets-port"
        if let saved = defaults.object(forKey: key) as? Int,
           (20_000...60_000).contains(saved) {
            return UInt16(saved)
        }
        let created = UInt16.random(in: 20_000...60_000)
        defaults.set(Int(created), forKey: key)
        return created
    }
}
