import SwiftUI

@main
struct AirDeskMacApp: App {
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
