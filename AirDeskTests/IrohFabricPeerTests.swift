import XCTest
@testable import AirDesk

@MainActor
final class IrohFabricPeerTests: XCTestCase {
    func testPeerForwardsReliableInputAndMovement() async throws {
        let host = IrohFabricPeer(identitySeed: Data(repeating: 0x33, count: 32))
        let controller = IrohFabricPeer(identitySeed: Data(repeating: 0x44, count: 32))
        defer {
            Task { @MainActor in
                await host.stop()
                await controller.stop()
            }
        }

        let connected = expectation(description: "peer connected")
        host.onPeerConnected = { _ in connected.fulfill() }
        let inputReceived = expectation(description: "reliable input")
        let movementReceived = expectation(description: "movement")
        let syncReceived = expectation(description: "sync envelope")
        let pairingReceived = expectation(description: "pairing message")
        host.onInputEvent = { event in
            if event.type == .keyDown, event.key == "a" {
                inputReceived.fulfill()
            }
        }
        host.onMovementFrame = { frame in
            if frame.x == 0.25, frame.y == 0.75 {
                movementReceived.fulfill()
            }
        }
        host.onSyncEnvelope = { payload in
            if payload == Data("sync-envelope".utf8) {
                syncReceived.fulfill()
            }
        }
        host.onPairingMessage = { payload in
            if payload == Data("pairing-message".utf8) {
                pairingReceived.fulfill()
            }
        }

        await host.start(relayPolicy: .directOnly)
        await controller.start(relayPolicy: .directOnly)
        host.isTrustedPeerEndpoint = { $0 == controller.endpointID }
        controller.isTrustedPeerEndpoint = { $0 == host.endpointID }
        XCTAssertEqual(host.state, .ready)
        XCTAssertEqual(controller.state, .ready)
        XCTAssertFalse(host.ticket.isEmpty)

        try await controller.connect(to: host.ticket)
        await fulfillment(of: [connected], timeout: 10)
        XCTAssertTrue(host.isConnected)
        XCTAssertTrue(controller.isConnected)
        XCTAssertNotNil(host.selectedPath)

        XCTAssertTrue(controller.sendInput(InputEvent.make(
            .keyDown,
            sessionId: "ads-peer",
            generation: 1,
            seq: 1,
            key: "a"
        )))
        await fulfillment(of: [inputReceived], timeout: 5)

        XCTAssertTrue(controller.sendInput(InputEvent.make(
            .pointerMove,
            sessionId: "ads-peer",
            generation: 1,
            seq: 2,
            x: 0.25,
            y: 0.75
        )))
        await fulfillment(of: [movementReceived], timeout: 5)

        XCTAssertTrue(controller.sendSync(Data("sync-envelope".utf8)))
        await fulfillment(of: [syncReceived], timeout: 5)

        XCTAssertTrue(controller.sendPairing(Data("pairing-message".utf8)))
        await fulfillment(of: [pairingReceived], timeout: 5)
    }

    func testReliableInputKeepsControlAndEdgeEventOrder() async throws {
        let host = IrohFabricPeer(identitySeed: Data(repeating: 0x69, count: 32))
        let controller = IrohFabricPeer(identitySeed: Data(repeating: 0x6a, count: 32))
        defer {
            Task { @MainActor in
                await host.stop()
                await controller.stop()
            }
        }

        var receivedTypes: [InputEvent.Kind] = []
        let eventsReceived = expectation(description: "ordered control and edge events")
        host.onInputEvent = { event in
            receivedTypes.append(event.type)
            if receivedTypes.count == 2 {
                eventsReceived.fulfill()
            }
        }

        await host.start(relayPolicy: .directOnly)
        await controller.start(relayPolicy: .directOnly)
        host.isTrustedPeerEndpoint = { $0 == controller.endpointID }
        controller.isTrustedPeerEndpoint = { $0 == host.endpointID }
        try await controller.connect(to: host.ticket, expectedEndpointID: host.endpointID)

        XCTAssertTrue(controller.sendInput(InputEvent.make(
            .sessionStart,
            sessionId: "fabric-order",
            generation: 1,
            seq: 0
        )))
        XCTAssertTrue(controller.sendInput(InputEvent.make(
            .keyDown,
            sessionId: "fabric-order",
            generation: 1,
            seq: 1,
            key: "a"
        )))

        await fulfillment(of: [eventsReceived], timeout: 5)
        XCTAssertEqual(receivedTypes, [.sessionStart, .keyDown])
    }

    func testMovementRemainsLiveAlongsideLargeReliableSyncSend() async throws {
        let host = IrohFabricPeer(identitySeed: Data(repeating: 0x71, count: 32))
        let controller = IrohFabricPeer(identitySeed: Data(repeating: 0x72, count: 32))
        defer {
            Task { @MainActor in
                await host.stop()
                await controller.stop()
            }
        }

        let payloadSize = 512 * 1024
        let syncReceived = expectation(description: "large sync payload")
        let movementReceived = expectation(description: "movement during sync send")
        host.onSyncEnvelope = { payload in
            if payload.count == payloadSize {
                syncReceived.fulfill()
            }
        }
        host.onMovementFrame = { frame in
            if abs(frame.x - 0.91) < 0.0001, abs(frame.y - 0.47) < 0.0001 {
                movementReceived.fulfill()
            }
        }

        await host.start(relayPolicy: .directOnly)
        await controller.start(relayPolicy: .directOnly)
        host.isTrustedPeerEndpoint = { $0 == controller.endpointID }
        controller.isTrustedPeerEndpoint = { $0 == host.endpointID }
        try await controller.connect(to: host.ticket, expectedEndpointID: host.endpointID)

        XCTAssertTrue(controller.sendSync(Data(repeating: 0x5a, count: payloadSize)))
        XCTAssertTrue(controller.sendInput(InputEvent.make(
            .pointerMove,
            sessionId: "fabric-perf",
            generation: 1,
            seq: 1,
            x: 0.91,
            y: 0.47
        )))

        await fulfillment(of: [movementReceived], timeout: 5)
        await fulfillment(of: [syncReceived], timeout: 10)
    }

    func testIncomingUntrustedEndpointIsClosedWithoutPeerConnectedCallback() async throws {
        let host = IrohFabricPeer(identitySeed: Data(repeating: 0x31, count: 32))
        let controller = IrohFabricPeer(identitySeed: Data(repeating: 0x32, count: 32))
        var hostConnected = false
        host.onPeerConnected = { _ in hostConnected = true }
        defer {
            Task { @MainActor in
                await host.stop()
                await controller.stop()
            }
        }

        await host.start(relayPolicy: .directOnly)
        await controller.start(relayPolicy: .directOnly)
        host.isTrustedPeerEndpoint = { _ in false }
        controller.beginPairingAdmission(until: Date().addingTimeInterval(5))
        try await controller.connect(to: host.ticket)
        let deadline = Date().addingTimeInterval(5)
        while controller.isConnected(to: host.endpointID), Date() < deadline {
            try await Task.sleep(nanoseconds: 20_000_000)
        }

        XCTAssertFalse(controller.isConnected(to: host.endpointID))
        XCTAssertFalse(hostConnected)
        XCTAssertFalse(host.isConnected(to: controller.endpointID))
        XCTAssertEqual(host.state, .ready)
    }

    func testPairingAdmissionOnlyForwardsPairingFramesFromUntrustedPeers() async throws {
        let host = IrohFabricPeer(identitySeed: Data(repeating: 0x29, count: 32))
        let controller = IrohFabricPeer(identitySeed: Data(repeating: 0x2a, count: 32))
        var receivedSync = false
        host.onSyncEnvelope = { _ in receivedSync = true }
        let disconnected = expectation(description: "untrusted sync peer disconnected")
        controller.onPeerDisconnected = { _ in disconnected.fulfill() }
        defer {
            Task { @MainActor in
                await host.stop()
                await controller.stop()
            }
        }

        await host.start(relayPolicy: .directOnly)
        await controller.start(relayPolicy: .directOnly)
        controller.isTrustedPeerEndpoint = { $0 == host.endpointID }
        host.beginPairingAdmission(until: Date().addingTimeInterval(5))
        try await controller.connect(to: host.ticket)
        XCTAssertTrue(controller.sendSync(Data("must-not-pass".utf8)))
        await fulfillment(of: [disconnected], timeout: 5)

        XCTAssertFalse(receivedSync)
        XCTAssertEqual(host.state, .ready)
    }

    func testPairingAdmissionClosesTheUntrustedConnectionAtExpiry() async throws {
        let host = IrohFabricPeer(identitySeed: Data(repeating: 0x2b, count: 32))
        let controller = IrohFabricPeer(identitySeed: Data(repeating: 0x2c, count: 32))
        defer {
            Task { @MainActor in
                await host.stop()
                await controller.stop()
            }
        }

        await host.start(relayPolicy: .directOnly)
        await controller.start(relayPolicy: .directOnly)
        let deadline = Date().addingTimeInterval(0.2)
        host.beginPairingAdmission(until: deadline)
        controller.beginPairingAdmission(until: deadline)
        try await controller.connect(to: host.ticket)

        let closeDeadline = Date().addingTimeInterval(3)
        while host.isConnected(to: controller.endpointID), Date() < closeDeadline {
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        XCTAssertFalse(host.isConnected(to: controller.endpointID))
        XCTAssertFalse(controller.isConnected(to: host.endpointID))
        XCTAssertFalse(controller.sendPairing(Data("late".utf8)))
    }

    func testUntrustedOutgoingConnectRequiresPairingAdmission() async throws {
        let host = IrohFabricPeer(identitySeed: Data(repeating: 0x39, count: 32))
        let controller = IrohFabricPeer(identitySeed: Data(repeating: 0x40, count: 32))
        defer {
            Task { @MainActor in
                await host.stop()
                await controller.stop()
            }
        }

        await host.start(relayPolicy: .directOnly)
        await controller.start(relayPolicy: .directOnly)
        do {
            try await controller.connect(to: host.ticket)
            XCTFail("An untrusted outgoing connection should require an invitation")
        } catch {
            XCTAssertEqual(error as? IrohFabricError, .pairingAdmissionRequired)
        }
        XCTAssertFalse(controller.isConnected(to: host.endpointID))
    }

    func testPairingPromotionEmitsTrustedPeerConnectedCallback() async throws {
        let host = IrohFabricPeer(identitySeed: Data(repeating: 0x3a, count: 32))
        let controller = IrohFabricPeer(identitySeed: Data(repeating: 0x3b, count: 32))
        var hostTrustsController = false
        let pairedMessage = expectation(description: "pairing message received")
        let connected = expectation(description: "trusted connection promoted")
        host.isTrustedPeerEndpoint = { $0 == controller.endpointID && hostTrustsController }
        controller.isTrustedPeerEndpoint = { _ in false }
        host.onPairingMessage = { _ in pairedMessage.fulfill() }
        host.onPeerConnected = { id in
            if id == controller.endpointID { connected.fulfill() }
        }
        defer {
            Task { @MainActor in
                await host.stop()
                await controller.stop()
            }
        }

        await host.start(relayPolicy: .directOnly)
        await controller.start(relayPolicy: .directOnly)
        host.beginPairingAdmission(until: Date().addingTimeInterval(5))
        controller.beginPairingAdmission(until: Date().addingTimeInterval(5))
        try await controller.connect(to: host.ticket, expectedEndpointID: host.endpointID)
        XCTAssertTrue(controller.sendPairing(Data("pairing".utf8)))
        await fulfillment(of: [pairedMessage], timeout: 5)

        hostTrustsController = true
        host.promotePairingPeerToTrusted()
        await fulfillment(of: [connected], timeout: 2)
        XCTAssertTrue(host.isConnected(to: controller.endpointID))
    }

    func testConnectRejectsUnexpectedEndpointIdentity() async throws {
        let host = IrohFabricPeer(identitySeed: Data(repeating: 0x35, count: 32))
        let controller = IrohFabricPeer(identitySeed: Data(repeating: 0x45, count: 32))
        await host.start(relayPolicy: .directOnly)
        await controller.start(relayPolicy: .directOnly)
        defer {
            Task { @MainActor in
                await host.stop()
                await controller.stop()
            }
        }

        do {
            try await controller.connect(to: host.ticket, expectedEndpointID: "unexpected-endpoint")
            XCTFail("Expected an endpoint identity mismatch")
        } catch {
            XCTAssertEqual(error as? IrohFabricError, .endpointIdentityMismatch)
        }
        XCTAssertFalse(controller.isConnected)
    }

    func testPairingRepliesToIncomingPeerWhileAnotherConnectionIsActive() async throws {
        let host = IrohFabricPeer(identitySeed: Data(repeating: 0x55, count: 32))
        let controller = IrohFabricPeer(identitySeed: Data(repeating: 0x66, count: 32))
        let syncPeer = IrohFabricPeer(identitySeed: Data(repeating: 0x77, count: 32))
        defer {
            Task { @MainActor in
                await host.stop()
                await controller.stop()
                await syncPeer.stop()
            }
        }

        await host.start(relayPolicy: .directOnly)
        await controller.start(relayPolicy: .directOnly)
        await syncPeer.start(relayPolicy: .directOnly)
        host.isTrustedPeerEndpoint = { $0 == controller.endpointID || $0 == syncPeer.endpointID }
        controller.isTrustedPeerEndpoint = { $0 == host.endpointID }
        syncPeer.isTrustedPeerEndpoint = { $0 == host.endpointID }

        try await host.connect(to: syncPeer.ticket)

        let incomingConnected = expectation(description: "controller connected to host")
        host.onPeerConnected = { id in
            if id == controller.endpointID {
                incomingConnected.fulfill()
            }
        }
        try await controller.connect(to: host.ticket)
        await fulfillment(of: [incomingConnected], timeout: 10)

        let requestReceived = expectation(description: "host received pairing request")
        let replyReceived = expectation(description: "controller received pairing reply")
        host.onPairingMessage = { payload in
            if payload == Data("pairing-request".utf8) {
                XCTAssertTrue(host.sendPairing(Data("pairing-reply".utf8)))
                requestReceived.fulfill()
            }
        }
        controller.onPairingMessage = { payload in
            if payload == Data("pairing-reply".utf8) {
                replyReceived.fulfill()
            }
        }

        XCTAssertTrue(controller.sendPairing(Data("pairing-request".utf8)))
        await fulfillment(of: [requestReceived, replyReceived], timeout: 5)
    }
}
