import AppKit
import Combine
import Foundation
import WebKit

enum MacDesktopRuntimeState: Equatable {
    case stopped
    case starting
    case running
    case recovering
    case failed

    var title: String {
        switch self {
        case .stopped: return "Stopped"
        case .starting: return "Starting"
        case .running: return "Running"
        case .recovering: return "Recovering"
        case .failed: return "Failed"
        }
    }
}

@MainActor
final class MacWanixRuntime: NSObject, ObservableObject, WKNavigationDelegate {
    @Published private(set) var state: MacDesktopRuntimeState = .stopped
    @Published private(set) var errorMessage: String?
    @Published private(set) var terminalBackendReady = false

    let webView: WKWebView
    var onStateChange: ((MacDesktopRuntimeState, String?) -> Void)?

    private let terminalOutputStream = MacWanixTerminalStream()

    private let messageProxy: MacRuntimeMessageProxy
    private var generation = 0
    private var sessionId = ""
    private var workspaceName = ""
    private var deviceName = "Mac"
    private var preferredPort: UInt16 = 0
    private var recoveryAttempts = 0
    private var readyTimeoutTask: Task<Void, Never>?
    private var remoteInputSequence = 0

    override init() {
        let contentController = WKUserContentController()
        let proxy = MacRuntimeMessageProxy()
        contentController.add(proxy, name: "airdesk")

        let configuration = WKWebViewConfiguration()
        configuration.userContentController = contentController
        configuration.websiteDataStore = .default()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.defaultWebpagePreferences.preferredContentMode = .desktop
        configuration.allowsInlineMediaPlayback = true

        self.messageProxy = proxy
        self.webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        proxy.owner = self
        webView.navigationDelegate = self
    }

    func start(workspaceName: String, deviceName: String, preferredPort: UInt16) {
        guard state != .starting, state != .running, state != .recovering else { return }
        self.workspaceName = workspaceName
        self.deviceName = deviceName
        self.preferredPort = preferredPort
        recoveryAttempts = 0
        beginLoad(recovering: false)
    }

    func stop() {
        generation += 1
        remoteInputSequence = 0
        terminalBackendReady = false
        terminalOutputStream.reset()
        readyTimeoutTask?.cancel()
        readyTimeoutTask = nil
        sessionId = ""
        errorMessage = nil
        webView.stopLoading()
        if let blankURL = URL(string: "about:blank") {
            webView.load(URLRequest(url: blankURL))
        }
        updateState(.stopped)
    }

    @discardableResult
    func sendRemoteInput(_ remoteEvent: InputEvent) -> Bool {
        guard state == .running, !sessionId.isEmpty,
              let eventData = Self.remoteInputData(remoteEvent, sessionId: sessionId, generation: generation, sequence: nextRemoteInputSequence()) else {
            return false
        }
        let encoded = eventData.base64EncodedString()
        let script = "window.AirDeskBridge && window.AirDeskBridge.receive(JSON.parse(atob('\(encoded)')));"
        webView.evaluateJavaScript(script)
        return true
    }

    func terminalEvents(after sequence: UInt64 = 0) -> AsyncStream<MacWanixTerminalStreamEvent> {
        terminalOutputStream.events(after: sequence)
    }

    @discardableResult
    func sendTerminalInput(_ data: Data) -> Bool {
        guard state == .running,
              terminalBackendReady,
              !data.isEmpty,
              data.count <= MacWanixTerminalStream.maximumChunkBytes else {
            return false
        }
        let encoded = data.base64EncodedString()
        let script = "window.AirDeskMacTerminal && window.AirDeskMacTerminal.writeBase64 && window.AirDeskMacTerminal.writeBase64('" + encoded + "') === true"
        webView.evaluateJavaScript(script)
        return true
    }

    func releaseRemoteInput(_ events: [InputEvent]) {
        for event in events { _ = sendRemoteInput(event) }
    }

    func attach(to container: NSView) {
        guard webView.superview !== container else { return }
        webView.removeFromSuperview()
        webView.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            webView.topAnchor.constraint(equalTo: container.topAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor)
        ])
    }

    func detach(from container: NSView) {
        guard webView.superview === container else { return }
        webView.removeFromSuperview()
    }

    fileprivate func receive(_ message: WKScriptMessage) {
        guard message.name == "airdesk",
              let body = message.body as? [String: Any],
              (body["version"] as? NSNumber)?.intValue == 1,
              (body["sessionId"] as? String) == sessionId,
              let type = body["type"] as? String else {
            return
        }
        if let messageGeneration = body["generation"] as? NSNumber,
           messageGeneration.intValue != generation {
            return
        }

        switch type {
        case "ready":
            readyTimeoutTask?.cancel()
            readyTimeoutTask = nil
            recoveryAttempts = 0
            errorMessage = nil
            updateState(.running)
        case "terminalReady":
            terminalBackendReady = true
        case "terminalStopped":
            terminalBackendReady = false
        case "terminalOutput":
            guard let encoded = body["data"] as? String,
                  encoded.utf8.count <= 44_000,
                  let data = Data(base64Encoded: encoded),
                  terminalOutputStream.publish(data) != nil else {
                return
            }
        case "error":
            fail((body["message"] as? String) ?? "The Wanix desktop reported an error.")
        case "state":
            let message = (body["message"] as? String) ?? ""
            if message == "wanix.recovering" {
                updateState(.recovering)
            } else if message == "wanix.failed" {
                fail("The Wanix runtime reported a boot failure.")
            }
        default:
            break
        }
    }

    private func beginLoad(recovering: Bool) {
        generation += 1
        remoteInputSequence = 0
        terminalBackendReady = false
        terminalOutputStream.reset()
        let loadGeneration = generation
        sessionId = UUID().uuidString.lowercased()
        errorMessage = nil
        updateState(recovering ? .recovering : .starting)

        guard let rootDirectory = Self.bundledDirectory() else {
            fail("The bundled DesktopShell resources are missing from the Mac app.")
            return
        }
        let port = preferredPort

        Task { [weak self] in
            do {
                let baseURL = try await Task.detached(priority: .userInitiated) {
                    try LocalAssetServer.shared.start(
                        rootDirectory: rootDirectory,
                        preferredPort: port
                    )
                }.value
                guard let self, self.generation == loadGeneration else { return }
                self.loadShell(from: baseURL, generation: loadGeneration)
            } catch {
                guard let self, self.generation == loadGeneration else { return }
                self.fail("The local Wanix asset server could not start: \(error.localizedDescription)")
            }
        }
    }

    private func loadShell(from baseURL: URL, generation: Int) {
        installBootstrap(generation: generation)

        var components = URLComponents(url: baseURL.appendingPathComponent("index.html"), resolvingAgainstBaseURL: false)
        components?.queryItems = [
            URLQueryItem(name: "session", value: sessionId),
            URLQueryItem(name: "runtime", value: "wanixDesktop"),
            URLQueryItem(name: "generation", value: String(generation)),
            URLQueryItem(name: "appearance", value: "dark"),
            URLQueryItem(name: "device", value: deviceName),
            URLQueryItem(name: "workspace", value: workspaceName)
        ]
        guard let url = components?.url else {
            fail("The local Wanix desktop URL is invalid.")
            return
        }

        webView.load(URLRequest(url: url))
        readyTimeoutTask?.cancel()
        readyTimeoutTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 90_000_000_000)
            guard let self,
                  self.generation == generation,
                  self.state == .starting || self.state == .recovering else {
                return
            }
            self.fail("The Wanix desktop did not report readiness within 90 seconds.")
        }
    }

    private func installBootstrap(generation: Int) {
        let controller = webView.configuration.userContentController
        controller.removeAllUserScripts()
        let source = """
        window.AIRDESK_SESSION_ID = \(Self.jsString(sessionId));
        window.AIRDESK_RUNTIME = "wanixDesktop";
        window.AIRDESK_GENERATION = \(generation);
        window.AIRDESK_APPEARANCE = "dark";
        window.AIRDESK_DEVICE_NAME = \(Self.jsString(deviceName));
        window.AIRDESK_NATIVE = true;
        window.AIRDESK_MAC_TERMINAL_BACKEND = true;
        window.AIRDESK_UITEST_PROBE = false;
        """
        controller.addUserScript(WKUserScript(
            source: source,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
    }

    private func recoverAfterWebProcessExit() {
        terminalBackendReady = false
        terminalOutputStream.reset()
        readyTimeoutTask?.cancel()
        readyTimeoutTask = nil
        guard recoveryAttempts < 2 else {
            fail("The Wanix web process exited repeatedly. Restart the desktop to try again.")
            return
        }
        recoveryAttempts += 1
        let failedGeneration = generation
        errorMessage = "The desktop web process exited. AirDesk is restarting the foreground runtime."
        updateState(.recovering)
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: 500_000_000)
            guard let self,
                  self.generation == failedGeneration,
                  self.state == .recovering else {
                return
            }
            self.beginLoad(recovering: true)
        }
    }

    private func fail(_ message: String) {
        terminalBackendReady = false
        readyTimeoutTask?.cancel()
        readyTimeoutTask = nil
        errorMessage = message
        updateState(.failed)
    }

    private func nextRemoteInputSequence() -> Int {
        remoteInputSequence = remoteInputSequence == Int.max ? 1 : remoteInputSequence + 1
        return remoteInputSequence
    }

    private static func remoteInputData(
        _ remoteEvent: InputEvent,
        sessionId: String,
        generation: Int,
        sequence: Int
    ) -> Data? {
        var event = remoteEvent
        event.sessionId = sessionId
        event.generation = generation
        event.seq = sequence
        guard (try? event.validated()) != nil else { return nil }
        return try? JSONEncoder().encode(event)
    }

    private func updateState(_ state: MacDesktopRuntimeState) {
        self.state = state
        onStateChange?(state, errorMessage)
    }

    private func installOriginPolicy(for url: URL) -> Bool {
        guard url.scheme == "http",
              url.host == "127.0.0.1",
              url.port == Int(preferredPort) else {
            return false
        }
        return true
    }

    private static func bundledDirectory() -> URL? {
        if let url = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "DesktopShell") {
            return url.deletingLastPathComponent()
        }
        guard let resourceURL = Bundle.main.resourceURL else { return nil }
        let directory = resourceURL.appendingPathComponent("DesktopShell", isDirectory: true)
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: directory.path, isDirectory: &isDirectory), isDirectory.boolValue else {
            return nil
        }
        return directory
    }

    private static func jsString(_ value: String) -> String {
        let data = try? JSONEncoder().encode(value)
        return data.flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if url.absoluteString == "about:blank" || installOriginPolicy(for: url) {
            decisionHandler(.allow)
            return
        }
        if navigationAction.navigationType == .linkActivated {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url,
           !installOriginPolicy(for: url),
           url.scheme != "about" {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled {
            fail(error.localizedDescription)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled {
            fail(error.localizedDescription)
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        recoverAfterWebProcessExit()
    }
}

@MainActor
private final class MacRuntimeMessageProxy: NSObject, WKScriptMessageHandler {
    weak var owner: MacWanixRuntime?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        owner?.receive(message)
    }
}
