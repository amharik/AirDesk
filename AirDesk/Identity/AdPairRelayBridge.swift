import Combine
import Foundation

@MainActor
final class AdPairRelayBridge: ObservableObject {
    enum State: Equatable {
        case idle
        case waitingForResponse
        case awaitingVerifierResponse
        case awaitingUserVerification
        case completed
        case failed(String)
    }

    @Published private(set) var state: State = .idle
    @Published private(set) var code: String?
    @Published private(set) var pin: String?
    @Published private(set) var shortAuthenticationString: String?
    @Published private(set) var peerDeviceId: String?
    @Published private(set) var lastError: String?

    private let identity: DeviceIdentity
    private let registry: DeviceRegistry?
    private let channelBinding: AdPairChannelBinding
    private let now: () -> Date
    private let randomBytes: (Int) throws -> Data
    private var coordinator: AdPairCoordinator?
    private var result: AdPairResult?
    private var outbound: ((String) -> Void)?

    init(
        identity: DeviceIdentity,
        registry: DeviceRegistry? = nil,
        channelBinding: AdPairChannelBinding,
        now: @escaping () -> Date = Date.init,
        randomBytes: @escaping (Int) throws -> Data = { try PairingNonce.random(count: $0) }
    ) {
        self.identity = identity
        self.registry = registry
        self.channelBinding = channelBinding
        self.now = now
        self.randomBytes = randomBytes
    }

    func attach(to host: BrowserEndpointHost) {
        host.onPairingText = { [weak self] text in
            Task { @MainActor [weak self] in
                self?.receive(text)
            }
        }
        outbound = { [weak host] text in
            host?.broadcastPairingText(text)
        }
    }

    func detach(from host: BrowserEndpointHost) {
        host.onPairingText = nil
        outbound = nil
    }

    func startHost(
        mode: AdPairCode.Mode,
        expiresIn: TimeInterval = 60,
        capabilities: [String] = []
    ) throws {
        guard state == .idle else {
            throw AdPairLiveError.invalidState
        }
        do {
            let coordinator = AdPairCoordinator(
                role: .initiator,
                identity: identity,
                registry: registry,
                now: now,
                randomBytes: randomBytes
            )
            let start = try coordinator.startInitiator(
                mode: mode,
                channelBinding: channelBinding,
                expiresIn: expiresIn,
                endpointHint: nil,
                capabilities: capabilities
            )
            self.coordinator = coordinator
            code = start.challenge.serialized
            pin = start.challenge.pin
            state = .waitingForResponse
        } catch {
            fail(error)
            throw error
        }
    }

    func confirmShortAuthenticationString(_ entered: String) throws -> PairingKeySchedule.Keys {
        guard state == .awaitingUserVerification, let result else {
            throw AdPairLiveError.invalidState
        }
        let normalized = entered.trimmingCharacters(in: .whitespacesAndNewlines)
        guard normalized == result.shortAuthenticationString else {
            throw AdPairLiveError.shortAuthenticationStringMismatch
        }
        if let registry, let peerDeviceId {
            try registry.trust(
                deviceId: peerDeviceId,
                at: now(),
                endpointId: nil
            )
        }
        state = .completed
        return result.sessionKeys
    }

    func cancel() {
        coordinator = nil
        result = nil
        code = nil
        pin = nil
        shortAuthenticationString = nil
        peerDeviceId = nil
        lastError = nil
        state = .idle
    }

    private func receive(_ text: String) {
        guard let coordinator else { return }
        do {
            let message = try AdPairWireMessage.decode(Data(text.utf8))
            switch (message.kind, state) {
            case (.response, .waitingForResponse):
                guard let response = message.response else {
                    throw AdPairLiveError.invalidState
                }
                let share = try coordinator.acceptResponse(response)
                try send(try AdPairWireMessage.share(share))
                state = .awaitingVerifierResponse
            case (.verifierResponse, .awaitingVerifierResponse):
                guard let share = message.share,
                      let confirmation = message.confirmation,
                      let signature = message.signature else {
                    throw AdPairLiveError.invalidState
                }
                let completion = try coordinator.finishInitiator(
                    shareV: share,
                    responderConfirmation: confirmation,
                    responderSignature: signature
                )
                try send(
                    try AdPairWireMessage.initiatorFinish(
                        confirmation: completion.confirmation,
                        signature: completion.signature
                    )
                )
                complete(with: completion.result)
            case (.responderFinish, .awaitingUserVerification):
                break
            default:
                throw AdPairLiveError.invalidState
            }
        } catch {
            fail(error)
        }
    }

    private func send(_ message: AdPairWireMessage) throws {
        guard let outbound else {
            throw AdPairLiveError.peerUnavailable("The pairing relay is not attached.")
        }
        let data = try message.encoded()
        guard let text = String(data: data, encoding: .utf8) else {
            throw AdPairLiveError.peerUnavailable("The pairing message is not valid text.")
        }
        outbound(text)
    }

    private func complete(with result: AdPairResult) {
        self.result = result
        shortAuthenticationString = result.shortAuthenticationString
        peerDeviceId = result.response.deviceId
        state = .awaitingUserVerification
    }

    private func fail(_ error: Error) {
        let message = error.localizedDescription
        lastError = message
        state = .failed(message)
    }
}
