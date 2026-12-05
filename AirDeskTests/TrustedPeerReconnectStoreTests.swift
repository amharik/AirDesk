import Foundation
import XCTest
@testable import AirDesk

final class TrustedPeerReconnectStoreTests: XCTestCase {
    func testCredentialRoundTripsAndIsBoundToTheRecordedEndpoint() throws {
        let storage = InMemoryTrustedPeerReconnectStorage()
        let store = TrustedPeerReconnectStore(storage: storage)
        let deviceId = "ad-device:trusted-peer"
        let endpointId = "iroh-endpoint-1"
        let ticket = "endpoint-ticket-value"

        try store.save(ticket: ticket, deviceId: deviceId, endpointId: endpointId)

        XCTAssertEqual(try store.ticket(deviceId: deviceId, expectedEndpointId: endpointId), ticket)
        XCTAssertThrowsError(try store.ticket(deviceId: deviceId, expectedEndpointId: "different-endpoint")) {
            XCTAssertEqual($0 as? TrustedPeerReconnectStore.StoreError, .endpointMismatch)
        }
        XCTAssertNil(try store.ticket(deviceId: "missing-peer", expectedEndpointId: endpointId))
    }

    func testRemovingCredentialDeletesStoredTicket() throws {
        let storage = InMemoryTrustedPeerReconnectStorage()
        let store = TrustedPeerReconnectStore(storage: storage)
        try store.save(ticket: "ticket", deviceId: "peer", endpointId: "endpoint")

        store.remove(deviceId: "peer")

        XCTAssertNil(try store.ticket(deviceId: "peer", expectedEndpointId: "endpoint"))
    }

    func testSaveRejectsBlankAndOversizedCredentials() {
        let store = TrustedPeerReconnectStore(storage: InMemoryTrustedPeerReconnectStorage())

        XCTAssertThrowsError(try store.save(ticket: "ticket", deviceId: "peer", endpointId: "  "))
        XCTAssertThrowsError(try store.save(ticket: "\(String(repeating: "x", count: 2049))", deviceId: "peer", endpointId: "endpoint"))
    }
}

private final class InMemoryTrustedPeerReconnectStorage: TrustedPeerReconnectSecretStorage {
    private var values: [String: Data] = [:]

    func load(deviceId: String) throws -> Data? { values[deviceId] }
    func save(_ data: Data, deviceId: String) throws { values[deviceId] = data }
    func delete(deviceId: String) { values.removeValue(forKey: deviceId) }
}
