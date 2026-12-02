import Foundation
import XCTest
@testable import AirDesk

final class AdPairRelayBridgeTests: XCTestCase {
    private let origin = "http://127.0.0.1:51236"
    private let token = "token_" + String(repeating: "e", count: 32)

    @MainActor
    func testRelayBridgeCompletesHostPairingThroughBrowserRelay() async throws {
        let host = try makeHost()
        defer { host.stop() }
        let address = try host.start()

        let bridge = AdPairRelayBridge(
            identity: try DeviceIdentity(),
            channelBinding: try AdPairChannelBinding(
                kind: .irohEndpoint,
                value: "test-endpoint-id"
            )
        )
        bridge.attach(to: host)
        try bridge.startHost(mode: .pin)

        let browser = try await BrowserEndpointTestClient.connect(
            port: address.port,
            target: "/pairing?token=\(token)",
            origin: origin
        )
        defer { browser.close() }

        let responder = AdPairCoordinator(
            role: .responder,
            identity: try DeviceIdentity()
        )
        let pin = try XCTUnwrap(bridge.pin)
        let join = try responder.joinResponder(
            code: try XCTUnwrap(bridge.code),
            pin: pin
        )
        browser.sendText(wireText(try AdPairWireMessage.response(join.responseData)))

        let shareMessage = try await receiveWire(browser)
        XCTAssertEqual(shareMessage.kind, .share)
        XCTAssertEqual(bridge.state, .awaitingVerifierResponse)

        let reply = try responder.respond(shareP: try XCTUnwrap(shareMessage.share))
        browser.sendText(
            wireText(
                try AdPairWireMessage.verifierResponse(
                    share: reply.share,
                    confirmation: reply.confirmation,
                    signature: reply.signature
                )
            )
        )

        let finishMessage = try await receiveWire(browser)
        XCTAssertEqual(finishMessage.kind, .initiatorFinish)
        XCTAssertEqual(bridge.state, .awaitingUserVerification)

        let responderCompletion = try responder.finishResponder(
            initiatorConfirmation: try XCTUnwrap(finishMessage.confirmation),
            initiatorSignature: try XCTUnwrap(finishMessage.signature)
        )
        XCTAssertEqual(
            bridge.shortAuthenticationString,
            responderCompletion.result.shortAuthenticationString
        )

        let keys = try bridge.confirmShortAuthenticationString(
            responderCompletion.result.shortAuthenticationString
        )
        XCTAssertEqual(bridge.state, .completed)
        XCTAssertNotNil(keys)
    }

    @MainActor
    func testRelayBridgeRejectsOutOfOrderMessage() async throws {
        let host = try makeHost()
        defer { host.stop() }
        let address = try host.start()

        let bridge = AdPairRelayBridge(
            identity: try DeviceIdentity(),
            channelBinding: try AdPairChannelBinding(
                kind: .irohEndpoint,
                value: "test-endpoint-id"
            )
        )
        bridge.attach(to: host)
        try bridge.startHost(mode: .pin)

        let browser = try await BrowserEndpointTestClient.connect(
            port: address.port,
            target: "/pairing?token=\(token)",
            origin: origin
        )
        defer { browser.close() }

        let share = try AdPairWireMessage.share(Data(repeating: 1, count: 32))
        browser.sendText(wireText(share))

        for _ in 0..<50 {
            if case .failed = bridge.state { return }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTFail("expected the bridge to fail on an out-of-order message")
    }

    private func makeHost() throws -> BrowserEndpointHost {
        try BrowserEndpointHost(
            configuration: BrowserEndpointHostConfiguration(
                token: token,
                tokenExpiresAt: Date().addingTimeInterval(60),
                allowedOrigin: origin
            )
        )
    }

    private func wireText(_ message: AdPairWireMessage) -> String {
        String(data: (try? message.encoded()) ?? Data(), encoding: .utf8) ?? ""
    }

    private func receiveWire(_ client: BrowserEndpointTestClient) async throws -> AdPairWireMessage {
        let text = try await client.nextText()
        return try AdPairWireMessage.decode(Data(text.utf8))
    }
}
