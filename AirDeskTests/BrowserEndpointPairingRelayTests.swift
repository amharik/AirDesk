import Foundation
import XCTest
@testable import AirDesk

final class BrowserEndpointPairingRelayTests: XCTestCase {
    private let origin = "http://127.0.0.1:51234"
    private let token = "token_" + String(repeating: "d", count: 32)

    func testRelaysSignalsBetweenPairingConnections() async throws {
        let host = try makeHost()
        defer { host.stop() }
        let address = try host.start()

        let initiator = try await BrowserEndpointTestClient.connect(
            port: address.port,
            target: "/pairing?token=\(token)",
            origin: origin
        )
        defer { initiator.close() }
        let responder = try await BrowserEndpointTestClient.connect(
            port: address.port,
            target: "/pairing?token=\(token)",
            origin: origin
        )
        defer { responder.close() }

        initiator.sendText("signal-offer")
        let received = try jsonText(try await responder.nextText())
        XCTAssertEqual(received, "signal-offer")

        responder.sendText("signal-answer")
        let back = try jsonText(try await initiator.nextText())
        XCTAssertEqual(back, "signal-answer")
    }

    func testRegisteredDisplayIsExcludedFromPairingRelay() async throws {
        let host = try makeHost()
        defer { host.stop() }
        let address = try host.start()

        let display = try await BrowserEndpointTestClient.connect(
            port: address.port,
            target: "/endpoint?token=\(token)",
            origin: origin
        )
        defer { display.close() }
        display.sendText(try registrationMessage())
        _ = try json(from: try await display.nextText())

        let initiator = try await BrowserEndpointTestClient.connect(
            port: address.port,
            target: "/pairing?token=\(token)",
            origin: origin
        )
        defer { initiator.close() }
        let responder = try await BrowserEndpointTestClient.connect(
            port: address.port,
            target: "/pairing?token=\(token)",
            origin: origin
        )
        defer { responder.close() }

        initiator.sendText("signal-offer")
        let received = try jsonText(try await responder.nextText())
        XCTAssertEqual(received, "signal-offer")

        do {
            _ = try await display.nextText(timeout: 0.4)
            XCTFail("Registered display must not receive pairing signals.")
        } catch {
            // Expected: the display connection has no relay traffic.
        }
    }

    func testPairingConnectionRequiresValidTokenAndDoesNotRegisterDisplays() async throws {
        let host = try makeHost()
        defer { host.stop() }
        let address = try host.start()

        let client = try await BrowserEndpointTestClient.open(
            port: address.port,
            request: BrowserEndpointTestClient.validRequest(
                port: address.port,
                target: "/pairing?token=token_wrong",
                origin: origin
            )
        )
        defer { client.close() }
        let response = try await client.readHTTPResponse(timeout: 2)
        XCTAssertNotEqual(response.statusCode, 101)

        XCTAssertTrue(host.registeredDisplays().isEmpty)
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

    private func registrationMessage() throws -> String {
        let object: [String: Any] = [
            "type": "display.register",
            "role": "display",
            "authority": "none",
            "workspaceId": "workspace-alpha",
            "displaySessionId": "display-1",
            "viewport": ["width": 1024, "height": 768],
            "focusTarget": NSNull(),
            "generation": 0,
            "canWriteWorkspace": false
        ]
        let data = try JSONSerialization.data(withJSONObject: object)
        return String(data: data, encoding: .utf8)!
    }

    private func json(from text: String) throws -> [String: Any] {
        let object = try JSONSerialization.jsonObject(with: Data(text.utf8))
        return try XCTUnwrap(object as? [String: Any])
    }

    private func jsonText(_ text: String) throws -> String {
        try XCTUnwrap(String(data: Data(text.utf8), encoding: .utf8))
    }
}
