import Foundation
import XCTest
@testable import AirDesk

final class TerminalGrantExchangeTests: XCTestCase {
    func testGrantRequestAndResponseRoundTrip() throws {
        let request = TerminalGrantRequest(
            requestId: "request-1",
            workspaceId: "workspace-1",
            applicationId: "airdesk.wanix.desktop",
            sessionId: "term-device-1",
            epochId: 7
        )
        let encodedRequest = try TerminalGrantExchangeMessage.request(request).encode()
        XCTAssertEqual(try TerminalGrantExchangeMessage.decode(encodedRequest), .request(request))

        let response = TerminalGrantResponse(
            requestId: request.requestId,
            grantToken: "cose1.AA",
            expiresAtEpochMilliseconds: 2_000,
            route: TerminalRouteDescriptor(endpointId: "host-terminal-endpoint", ticket: "ticket")
        )
        let encodedResponse = try TerminalGrantExchangeMessage.grant(response).encode()
        XCTAssertEqual(try TerminalGrantExchangeMessage.decode(encodedResponse), .grant(response))
    }

    func testGrantExchangeRejectsMismatchedResponseIdsAndInvalidRoutes() throws {
        let response = TerminalGrantResponse(
            requestId: "",
            grantToken: "cose1.AA",
            expiresAtEpochMilliseconds: 2_000,
            route: TerminalRouteDescriptor(endpointId: "host-terminal-endpoint", ticket: "ticket")
        )
        let encoded = try JSONEncoder().encode(TerminalGrantExchangeMessage.grant(response))
        XCTAssertThrowsError(try TerminalGrantExchangeMessage.decode(encoded))

        XCTAssertThrowsError(try TerminalRouteDescriptor(endpointId: "", ticket: "ticket").validate())
    }

    func testGrantExchangeRejectsOversizedMessages() {
        XCTAssertThrowsError(try TerminalGrantExchangeMessage.decode(Data(repeating: 0x20, count: 16_385)))
    }
}
