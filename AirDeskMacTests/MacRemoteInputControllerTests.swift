import AirDeskCore
import XCTest
@testable import AirDeskMac

@MainActor
final class MacRemoteInputControllerTests: XCTestCase {
    func testInputRequiresTrustedConnectionAndExplicitGrantThenReleasesOnDisconnect() throws {
        let identity = try DeviceIdentity()
        let endpointID = "controller-endpoint"
        let registry = try makeRegistry([
            PairedPeerRecord(
                deviceId: identity.deviceId,
                displayLabel: "Controller",
                publicKeySPKI: identity.spki,
                endpointId: endpointID,
                trustState: .trusted,
                pairedAt: Date()
            )
        ])
        var delivered: [InputEvent] = []
        var released: [InputEvent] = []
        let router = MacRemoteInputController(
            registry: registry,
            deliver: { delivered.append($0); return true },
            release: { released.append(contentsOf: $0) }
        )
        router.updateConnectedEndpoints([endpointID])

        let keyDown = InputEvent.make(
            .keyDown,
            sessionId: "controller-session",
            generation: 2,
            seq: 7,
            key: "a",
            code: "KeyA"
        )
        let payload = try encodedInput(keyDown, endpointID: endpointID)
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: payload))
        XCTAssertTrue(delivered.isEmpty, "Trust and a live connection do not imply control consent.")

        try router.grantControl(deviceID: identity.deviceId)
        XCTAssertTrue(router.isAuthorized(endpointID: endpointID))
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: payload))
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: payload))
        XCTAssertEqual(delivered.map(\.type), [.keyDown], "Duplicate input sequence numbers are rejected.")

        router.updateConnectedEndpoints([])
        XCTAssertNil(router.grantedDeviceID)
        XCTAssertFalse(router.isAuthorized(endpointID: endpointID))
        XCTAssertEqual(released.map(\.type), [.keyUp], "Disconnect releases keys held by the controller.")
    }

    func testControlGrantRequiresTrustedPeerAndReclaimCancelsHeldPointer() throws {
        let trustedIdentity = try DeviceIdentity()
        let pendingIdentity = try DeviceIdentity()
        let trustedEndpointID = "trusted-endpoint"
        let pendingEndpointID = "pending-endpoint"
        let registry = try makeRegistry([
            PairedPeerRecord(
                deviceId: trustedIdentity.deviceId,
                displayLabel: "Trusted Controller",
                publicKeySPKI: trustedIdentity.spki,
                endpointId: trustedEndpointID,
                trustState: .trusted,
                pairedAt: Date()
            ),
            PairedPeerRecord(
                deviceId: pendingIdentity.deviceId,
                displayLabel: "Pending Controller",
                publicKeySPKI: pendingIdentity.spki,
                endpointId: pendingEndpointID,
                trustState: .pending,
                pairedAt: Date()
            )
        ])
        var delivered: [InputEvent] = []
        var released: [InputEvent] = []
        let router = MacRemoteInputController(
            registry: registry,
            deliver: { delivered.append($0); return true },
            release: { released.append(contentsOf: $0) }
        )
        router.updateConnectedEndpoints([trustedEndpointID, pendingEndpointID])
        XCTAssertThrowsError(try router.grantControl(deviceID: pendingIdentity.deviceId))

        try router.grantControl(deviceID: trustedIdentity.deviceId)
        let pointerDown = InputEvent.make(
            .pointerDown,
            sessionId: "controller-session",
            generation: 2,
            seq: 8,
            x: 0.25,
            y: 0.75,
            button: 0
        )
        let payload = try encodedInput(pointerDown, endpointID: trustedEndpointID)
        router.receive(endpointID: trustedEndpointID, message: .reliable(channel: .inputEdges, payload: payload))
        XCTAssertEqual(delivered.map(\.type), [.pointerDown])

        router.reclaimControl()
        XCTAssertNil(router.grantedDeviceID)
        XCTAssertEqual(released.map(\.type), [.pointerUp, .pointerCancel])
        XCTAssertEqual(released.first?.x, 0.25)
        XCTAssertEqual(released.first?.y, 0.75)
    }

    func testAuthorizedControllerMovementDatagramsReachTheShell() throws {
        let identity = try DeviceIdentity()
        let endpointID = "movement-controller"
        let registry = try makeRegistry([
            PairedPeerRecord(
                deviceId: identity.deviceId,
                displayLabel: "Controller",
                publicKeySPKI: identity.spki,
                endpointId: endpointID,
                trustState: .trusted,
                pairedAt: Date()
            )
        ])
        var delivered: [InputEvent] = []
        let router = MacRemoteInputController(
            registry: registry,
            deliver: { delivered.append($0); return true },
            release: { _ in }
        )
        router.updateConnectedEndpoints([endpointID])
        let frame = try PackedMovementFrame(
            leaseEpochLow: 4,
            seq: 9,
            x: 0.4,
            y: 0.6
        ).encoded()
        router.receive(endpointID: endpointID, message: .movement(frame))
        XCTAssertTrue(delivered.isEmpty)

        try router.grantControl(deviceID: identity.deviceId)
        router.receive(endpointID: endpointID, message: .movement(frame))
        router.receive(endpointID: endpointID, message: .movement(frame))
        XCTAssertEqual(delivered.map(\.type), [.pointerMove])
        XCTAssertEqual(delivered.first?.x, 0.4)
        XCTAssertEqual(delivered.first?.y, 0.6)
    }

    func testMovementSequenceResetsWhenReliableInputGenerationChanges() throws {
        let identity = try DeviceIdentity()
        let endpointID = "session-controller"
        let registry = try makeRegistry([
            PairedPeerRecord(
                deviceId: identity.deviceId,
                displayLabel: "Controller",
                publicKeySPKI: identity.spki,
                endpointId: endpointID,
                trustState: .trusted,
                pairedAt: Date()
            )
        ])
        var delivered: [InputEvent] = []
        let router = MacRemoteInputController(
            registry: registry,
            deliver: { delivered.append($0); return true },
            release: { _ in }
        )
        router.updateConnectedEndpoints([endpointID])
        try router.grantControl(deviceID: identity.deviceId)

        let oldSessionEvent = InputEvent.make(
            .focusChanged,
            sessionId: "controller-session",
            generation: 2,
            seq: 1
        )
        let oldPayload = try encodedInput(oldSessionEvent, endpointID: endpointID)
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: oldPayload))
        let oldFrame = try PackedMovementFrame(
            leaseEpochLow: 2,
            seq: 200,
            x: 0.2,
            y: 0.2
        ).encoded()
        router.receive(endpointID: endpointID, message: .movement(oldFrame))

        let newSessionEvent = InputEvent.make(
            .keyDown,
            sessionId: "controller-session",
            generation: 3,
            seq: 1,
            key: "a"
        )
        let payload = try encodedInput(newSessionEvent, endpointID: endpointID)
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: payload))

        let newFrame = try PackedMovementFrame(
            leaseEpochLow: 3,
            seq: 1,
            x: 0.8,
            y: 0.8
        ).encoded()
        router.receive(endpointID: endpointID, message: .movement(newFrame))

        XCTAssertEqual(delivered.map(\.type), [.focusChanged, .pointerMove, .keyDown, .pointerMove])
        XCTAssertEqual(delivered.last?.x, 0.8)
    }

    func testMovementRejectsFramesFromStaleInputGeneration() throws {
        let identity = try DeviceIdentity()
        let endpointID = "movement-generation-controller"
        let registry = try makeRegistry([
            PairedPeerRecord(
                deviceId: identity.deviceId,
                displayLabel: "Controller",
                publicKeySPKI: identity.spki,
                endpointId: endpointID,
                trustState: .trusted,
                pairedAt: Date()
            )
        ])
        var delivered: [InputEvent] = []
        let router = MacRemoteInputController(
            registry: registry,
            deliver: { delivered.append($0); return true },
            release: { _ in }
        )
        router.updateConnectedEndpoints([endpointID])
        try router.grantControl(deviceID: identity.deviceId)

        let sessionEvent = InputEvent.make(
            .focusChanged,
            sessionId: "active-controller-session",
            generation: 4,
            seq: 1
        )
        let sessionPayload = try encodedInput(sessionEvent, endpointID: endpointID)
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: sessionPayload))

        let staleFrame = try PackedMovementFrame(
            leaseEpochLow: 3,
            seq: 1,
            x: 0.9,
            y: 0.9
        ).encoded()
        let activeFrame = try PackedMovementFrame(
            leaseEpochLow: 4,
            seq: 2,
            x: 0.7,
            y: 0.6
        ).encoded()
        router.receive(endpointID: endpointID, message: .movement(staleFrame))
        router.receive(endpointID: endpointID, message: .movement(activeFrame))

        XCTAssertEqual(delivered.map(\.type), [.focusChanged, .pointerMove])
        XCTAssertEqual(delivered.last?.x, 0.7)
        XCTAssertEqual(delivered.last?.y, 0.6)
    }

    func testEnvelopeRequiresGrantedEndpointAndControllerRole() throws {
        let identity = try DeviceIdentity()
        let endpointID = "authorized-endpoint"
        let registry = try makeRegistry([
            PairedPeerRecord(
                deviceId: identity.deviceId,
                displayLabel: "Controller",
                publicKeySPKI: identity.spki,
                endpointId: endpointID,
                trustState: .trusted,
                pairedAt: Date()
            )
        ])
        var delivered: [InputEvent] = []
        let router = MacRemoteInputController(
            registry: registry,
            deliver: { delivered.append($0); return true },
            release: { _ in }
        )
        router.updateConnectedEndpoints([endpointID])
        try router.grantControl(deviceID: identity.deviceId)

        let event = InputEvent.make(
            .keyDown,
            sessionId: "controller-session",
            generation: 1,
            seq: 1,
            key: "a"
        )
        let wrongSender = try encodedInput(
            event,
            endpointID: endpointID,
            senderDeviceID: "other-endpoint"
        )
        let wrongRole = try encodedInput(event, endpointID: endpointID, senderRole: 2)
        let validEnvelope = try encodedInput(event, endpointID: endpointID)
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: wrongSender))
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: wrongRole))
        router.receive(endpointID: "other-endpoint", message: .reliable(channel: .inputEdges, payload: validEnvelope))

        XCTAssertTrue(delivered.isEmpty)
    }

    func testRegistryRevocationReclaimsControlAndReleasesHeldKeys() throws {
        let identity = try DeviceIdentity()
        let endpointID = "revoked-controller"
        let registry = try makeRegistry([
            PairedPeerRecord(
                deviceId: identity.deviceId,
                displayLabel: "Controller",
                publicKeySPKI: identity.spki,
                endpointId: endpointID,
                trustState: .trusted,
                pairedAt: Date()
            )
        ])
        var delivered: [InputEvent] = []
        var released: [InputEvent] = []
        let router = MacRemoteInputController(
            registry: registry,
            deliver: { delivered.append($0); return true },
            release: { released.append(contentsOf: $0) }
        )
        router.updateConnectedEndpoints([endpointID])
        try router.grantControl(deviceID: identity.deviceId)

        let keyDown = InputEvent.make(
            .keyDown,
            sessionId: "controller-session",
            generation: 1,
            seq: 4,
            key: "a"
        )
        let downPayload = try encodedInput(keyDown, endpointID: endpointID)
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: downPayload))
        _ = try registry.revoke(deviceId: identity.deviceId, reason: "test revocation")

        let keyUp = InputEvent.make(
            .keyUp,
            sessionId: "controller-session",
            generation: 1,
            seq: 5,
            key: "a"
        )
        let upPayload = try encodedInput(keyUp, endpointID: endpointID)
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: upPayload))

        XCTAssertNil(router.grantedDeviceID)
        XCTAssertEqual(delivered.map(\.type), [.keyDown])
        XCTAssertEqual(released.map(\.type), [.keyUp])
    }

    func testReleasingHeldInputAtMaximumWireSequenceAdvancesSafely() throws {
        let identity = try DeviceIdentity()
        let endpointID = "sequence-limit-controller"
        let registry = try makeRegistry([
            PairedPeerRecord(
                deviceId: identity.deviceId,
                displayLabel: "Controller",
                publicKeySPKI: identity.spki,
                endpointId: endpointID,
                trustState: .trusted,
                pairedAt: Date()
            )
        ])
        var released: [InputEvent] = []
        let router = MacRemoteInputController(
            registry: registry,
            deliver: { _ in true },
            release: { released.append(contentsOf: $0) }
        )
        router.updateConnectedEndpoints([endpointID])
        try router.grantControl(deviceID: identity.deviceId)

        let keyDown = InputEvent.make(
            .keyDown,
            sessionId: "controller-session",
            generation: 1,
            seq: Int(UInt32.max),
            key: "a"
        )
        let payload = try encodedInput(keyDown, endpointID: endpointID)
        router.receive(endpointID: endpointID, message: .reliable(channel: .inputEdges, payload: payload))
        router.reclaimControl()

        XCTAssertEqual(released.map(\.type), [.keyUp])
        XCTAssertEqual(released.first?.seq, Int(UInt32.max) + 1)
    }

    private func makeRegistry(_ records: [PairedPeerRecord]) throws -> DeviceRegistry {
        let registry = try DeviceRegistry(storage: InMemoryRegistryStorage())
        for record in records { try registry.upsert(record) }
        return registry
    }

    private func encodedInput(
        _ event: InputEvent,
        endpointID: String,
        senderDeviceID: String? = nil,
        senderRole: Int = 1
    ) throws -> Data {
        let nowMillis = UInt64(Date().timeIntervalSince1970 * 1000)
        var payload: [String: Any] = [
            "version": event.version,
            "type": inputTypeCode(event.type),
            "sessionId": event.sessionId,
            "generation": event.generation ?? 0,
            "seq": event.seq,
            "timestamp": String(UInt64(event.timestamp)),
            "x": event.x ?? 0,
            "y": event.y ?? 0,
            "dx": event.dx ?? 0,
            "dy": event.dy ?? 0,
            "button": event.button ?? 0,
            "clickCount": event.clickCount ?? 0,
            "modifiers": event.modifiers ?? [],
            "width": event.width ?? 0,
            "height": event.height ?? 0
        ]
        if let key = event.key { payload["key"] = key }
        if let code = event.code { payload["code"] = code }
        if let text = event.text { payload["text"] = text }
        if let target = event.target { payload["target"] = target }
        let envelope: [String: Any] = [
            "header": [
                "messageId": UUID().uuidString.lowercased(),
                "senderDeviceId": senderDeviceID ?? endpointID,
                "senderRole": senderRole,
                "correlationId": event.sessionId,
                "idempotencyKey": "\(event.sessionId):\(event.generation ?? 0):\(event.seq)",
                "expiresAt": String(nowMillis + 30_000)
            ],
            "payloadType": "InputEvent",
            "payload": payload
        ]
        let json = try JSONSerialization.data(withJSONObject: envelope, options: [.sortedKeys])
        return try coreAdfpEncode(
            envelopeJson: String(decoding: json, as: UTF8.self),
            nowEpochMillis: nowMillis
        )
    }

    private func inputTypeCode(_ type: InputEvent.Kind) -> Int {
        switch type {
        case .pointerMove: return 0
        case .pointerDown: return 1
        case .pointerUp: return 2
        case .pointerClick: return 3
        case .pointerCancel: return 4
        case .scroll: return 5
        case .keyDown: return 6
        case .keyUp: return 7
        case .textInput: return 8
        case .focusChanged: return 9
        case .viewportChanged: return 10
        case .sessionStart, .sessionEnd: return -1
        }
    }
}

private final class InMemoryRegistryStorage: DeviceRegistryStorage {
    private var value: Data?

    func load() throws -> Data? { value }
    func save(_ data: Data) throws { value = data }
}
