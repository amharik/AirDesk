import Foundation
import Security

struct BrowserEndpointSurfaceImage: Sendable {
    let jpegData: Data
    let width: Int
    let height: Int
}

@MainActor
final class BrowserEndpointService: ObservableObject {
    enum State: Equatable {
        case stopped
        case starting
        case running
        case failed(String)

        var title: String {
            switch self {
            case .stopped: return "Stopped"
            case .starting: return "Starting"
            case .running: return "Listening"
            case .failed: return "Failed"
            }
        }
    }

    enum ServiceError: LocalizedError, Equatable {
        case tokenGenerationFailed(Int32)

        var errorDescription: String? {
            switch self {
            case .tokenGenerationFailed(let status):
                return "The browser endpoint token could not be generated (status \(status))."
            }
        }
    }

    @Published private(set) var state: State = .stopped
    @Published private(set) var endpointURL: URL?
    @Published private(set) var pairingURL: URL?
    @Published private(set) var presentationURL: URL?
    @Published private(set) var lastError: String?
    @Published private(set) var registeredDisplayCount = 0

    var surfaceImageProvider: (@MainActor () async -> BrowserEndpointSurfaceImage?)?
    var surfaceVideoProvider: (@MainActor () async -> [SurfaceVideoSample])?
    var videoFallbackInterval: Int = 4
    var videoTickInterval: Duration = .milliseconds(33)

    private var pairingBridge: AdPairRelayBridge?

    @discardableResult
    func attachPairingBridge(_ bridge: AdPairRelayBridge) -> Bool {
        guard let currentHost = host, state == .running else { return false }
        pairingBridge = bridge
        bridge.attach(to: currentHost)
        return true
    }

    func detachPairingBridge() {
        guard let bridge = pairingBridge else { return }
        if let currentHost = host {
            bridge.detach(from: currentHost)
        }
        pairingBridge = nil
    }

    private let tokenLifetime: TimeInterval
    private let now: () -> Date
    private let displaySessionId: String
    private let tickInterval: Duration
    private var host: BrowserEndpointHost?
    private var workspaceId = "workspace.local"
    private var surfaceTask: Task<Void, Never>?
    private var surfaceTaskId: UUID?
    private var videoTask: Task<Void, Never>?
    private var videoTaskId: UUID?
    private var surfaceRevision: UInt64 = 0

    init(
        tokenLifetime: TimeInterval = 3_600,
        now: @escaping () -> Date = Date.init,
        displaySessionId: String = "display.\(UUID().uuidString.lowercased())",
        tickInterval: Duration = .seconds(1)
    ) {
        self.tokenLifetime = tokenLifetime
        self.now = now
        self.displaySessionId = displaySessionId
        self.tickInterval = tickInterval
    }

    func start(
        allowedOrigin: String,
        presentationBaseURL: URL? = nil,
        workspaceId: String? = nil
    ) throws {
        if host != nil, state == .running {
            return
        }

        let resolvedWorkspaceId = workspaceId ?? "workspace.local"
        if presentationBaseURL != nil,
           !BrowserEndpointValidation.isValidIdentifier(resolvedWorkspaceId) {
            throw BrowserEndpointProtocolError.invalidIdentifier("workspaceId")
        }

        stop()
        state = .starting
        lastError = nil

        do {
            let token = try Self.makeToken()
            let configuration = BrowserEndpointHostConfiguration(
                token: token,
                tokenExpiresAt: now().addingTimeInterval(tokenLifetime),
                allowedOrigin: allowedOrigin
            )
            let host = try BrowserEndpointHost(configuration: configuration)
            let address = try host.start()
            guard let endpointURL = Self.makeEndpointURL(address: address, token: token) else {
                host.stop()
                throw BrowserEndpointHostError.invalidConfiguration("endpoint URL")
            }
            let presentationURL = try presentationBaseURL.map {
                try Self.makePresentationURL(
                    baseURL: $0,
                    endpointURL: endpointURL,
                    token: token,
                    workspaceId: resolvedWorkspaceId,
                    displaySessionId: displaySessionId
                )
            }
            let pairingURL = try Self.makePairingURL(
                address: address,
                token: token,
                pairingPath: configuration.pairingPath
            )
            host.onDisplayRegistered = { [weak self, weak host] _ in
                Task { @MainActor [weak self, weak host] in
                    guard let self, let host, self.host === host else { return }
                    self.displayDidRegister()
                }
            }
            host.onConnectionClosed = { [weak self, weak host] _ in
                Task { @MainActor [weak self, weak host] in
                    guard let self, let host, self.host === host else { return }
                    self.displayDidClose()
                }
            }
            self.host = host
            self.workspaceId = resolvedWorkspaceId
            self.endpointURL = endpointURL
            self.pairingURL = pairingURL
            self.presentationURL = presentationURL
            state = .running
        } catch {
            stopSurfaceStream()
            let currentHost = host
            host = nil
            currentHost?.stop()
            registeredDisplayCount = 0
            surfaceRevision = 0
            endpointURL = nil
            pairingURL = nil
            presentationURL = nil
            lastError = error.localizedDescription
            state = .failed(error.localizedDescription)
            throw error
        }
    }

    func stop() {
        stopSurfaceStream()
        detachPairingBridge()
        let currentHost = host
        host = nil
        currentHost?.stop()
        registeredDisplayCount = 0
        surfaceRevision = 0
        endpointURL = nil
        pairingURL = nil
        presentationURL = nil
        lastError = nil
        state = .stopped
    }

    func markFailed(_ error: Error) {
        stop()
        lastError = error.localizedDescription
        state = .failed(error.localizedDescription)
    }

    private func displayDidRegister() {
        guard host != nil else { return }
        registeredDisplayCount += 1
        startSurfaceStreamIfNeeded()
        startVideoStreamIfNeeded()
    }

    private func displayDidClose() {
        guard host != nil else { return }
        registeredDisplayCount = max(0, registeredDisplayCount - 1)
        if registeredDisplayCount == 0 {
            stopSurfaceStream()
        }
    }

    private func startSurfaceStreamIfNeeded() {
        guard surfaceTask == nil,
              registeredDisplayCount > 0,
              surfaceImageProvider != nil else {
            return
        }
        let taskId = UUID()
        surfaceTaskId = taskId
        surfaceTask = Task { @MainActor [weak self] in
            defer {
                if let self, self.surfaceTaskId == taskId {
                    self.surfaceTask = nil
                    self.surfaceTaskId = nil
                }
            }
            var tickCount = 0
            while !Task.isCancelled {
                let tickStart = ContinuousClock.now
                guard let self,
                      self.registeredDisplayCount > 0 else {
                    return
                }
                tickCount += 1
                let fallbackDue = self.surfaceVideoProvider != nil
                    ? tickCount % max(1, self.videoFallbackInterval) == 0
                    : true
                if fallbackDue,
                   let provider = self.surfaceImageProvider,
                   !Task.isCancelled,
                   self.surfaceTaskId == taskId,
                   let host = self.host,
                   self.registeredDisplayCount > 0 {
                    if let image = await provider() {
                        self.surfaceRevision &+= 1
                        let frame = BrowserEndpointSurfaceFrame(
                            workspaceId: self.workspaceId,
                            revision: self.surfaceRevision,
                            width: image.width,
                            height: image.height,
                            mimeType: "image/jpeg",
                            payloadBase64: image.jpegData.base64EncodedString()
                        )
                        _ = host.broadcastSurface(frame)
                    }
                }
                let captureDuration = ContinuousClock.now - tickStart
                let remaining = self.tickInterval - captureDuration
                try? await Task.sleep(for: max(remaining, .zero))
            }
        }
    }

    private func startVideoStreamIfNeeded() {
        guard videoTask == nil,
              registeredDisplayCount > 0,
              surfaceVideoProvider != nil else {
            return
        }
        let taskId = UUID()
        videoTaskId = taskId
        videoTask = Task { @MainActor [weak self] in
            defer {
                if let self, self.videoTaskId == taskId {
                    self.videoTask = nil
                    self.videoTaskId = nil
                }
            }
            while !Task.isCancelled {
                let tickStart = ContinuousClock.now
                guard let self,
                      self.registeredDisplayCount > 0 else {
                    return
                }
                if let provider = self.surfaceVideoProvider,
                   !Task.isCancelled,
                   self.videoTaskId == taskId,
                   let host = self.host,
                   self.registeredDisplayCount > 0 {
                    for sample in await provider() {
                        if Task.isCancelled || self.videoTaskId != taskId { break }
                        self.surfaceRevision &+= 1
                        let frame = BrowserEndpointVideoFrame(
                            workspaceId: self.workspaceId,
                            revision: self.surfaceRevision,
                            codec: sample.codec,
                            payloadBase64: sample.data.base64EncodedString(),
                            keyFrame: sample.keyFrame,
                            timestampMicros: sample.timestampMicros,
                            descriptionBase64: sample.description?.base64EncodedString(),
                            codedWidth: sample.codedWidth,
                            codedHeight: sample.codedHeight
                        )
                        _ = host.broadcastVideo(frame)
                    }
                }
                let captureDuration = ContinuousClock.now - tickStart
                let remaining = self.videoTickInterval - captureDuration
                try? await Task.sleep(for: max(remaining, .zero))
            }
        }
    }

    private func stopSurfaceStream() {
        surfaceTask?.cancel()
        surfaceTask = nil
        surfaceTaskId = nil
        videoTask?.cancel()
        videoTask = nil
        videoTaskId = nil
    }

    private static func makeEndpointURL(
        address: BrowserEndpointHostAddress,
        token: String
    ) -> URL? {
        var components = URLComponents()
        components.scheme = "ws"
        components.host = address.host
        components.port = Int(address.port)
        components.path = address.path
        components.queryItems = [URLQueryItem(name: "token", value: token)]
        return components.url
    }

    private static func makePairingURL(
        address: BrowserEndpointHostAddress,
        token: String,
        pairingPath: String?
    ) throws -> URL {
        guard let pairingPath, !pairingPath.isEmpty else {
            throw BrowserEndpointHostError.invalidConfiguration("pairing URL")
        }
        var components = URLComponents()
        components.scheme = "ws"
        components.host = address.host
        components.port = Int(address.port)
        components.path = pairingPath
        components.queryItems = [URLQueryItem(name: "token", value: token)]
        guard let url = components.url else {
            throw BrowserEndpointHostError.invalidConfiguration("pairing URL")
        }
        return url
    }

    private static func makePresentationURL(
        baseURL: URL,
        endpointURL: URL,
        token: String,
        workspaceId: String,
        displaySessionId: String
    ) throws -> URL {
        var endpointComponents = URLComponents(
            url: endpointURL,
            resolvingAgainstBaseURL: false
        )
        endpointComponents?.queryItems = nil
        guard let endpoint = endpointComponents?.url?.absoluteString else {
            throw BrowserEndpointHostError.invalidConfiguration("presentation endpoint URL")
        }

        var components = URLComponents(
            url: baseURL.appendingPathComponent("endpoint.html"),
            resolvingAgainstBaseURL: false
        )
        components?.queryItems = [
            URLQueryItem(name: "endpoint", value: endpoint),
            URLQueryItem(name: "token", value: token),
            URLQueryItem(name: "workspace", value: workspaceId),
            URLQueryItem(name: "display", value: displaySessionId)
        ]
        guard let url = components?.url else {
            throw BrowserEndpointHostError.invalidConfiguration("presentation URL")
        }
        return url
    }

    private static func makeToken() throws -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        let status = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        guard status == errSecSuccess else {
            throw ServiceError.tokenGenerationFailed(status)
        }
        return Data(bytes)
            .base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}
