import AppKit
import SwiftUI

@main
struct AirDeskMacApp: App {
    @NSApplicationDelegateAdaptor(AirDeskMacAppDelegate.self) private var appDelegate
    @StateObject private var workspaceModel = MacWorkspaceModel()

    var body: some Scene {
        WindowGroup {
            MacWorkspaceHomeView()
                .environmentObject(workspaceModel)
                .frame(minWidth: 620, minHeight: 480)
        }
        .defaultSize(width: 760, height: 620)
    }
}

@MainActor
private final class AirDeskMacAppDelegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }
}
