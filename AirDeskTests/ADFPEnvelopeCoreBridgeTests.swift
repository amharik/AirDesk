import Foundation
import XCTest
@testable import AirDesk

final class ADFPEnvelopeCoreBridgeTests: XCTestCase {
    private static let fixtureURL = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent()
        .deletingLastPathComponent()
        .appendingPathComponent("protocol/fixtures/adfp/envelope-v1.json")

    private var fixture: [String: Any]!
    private var header: ADFPHeader!

    override func setUpWithError() throws {
        let data = try Data(contentsOf: Self.fixtureURL)
        fixture = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        let nowMillis = try XCTUnwrap(UInt64(try XCTUnwrap(fixture["nowEpochMillis"] as? String)))
        XCTAssertGreaterThan(nowMillis, 0)
        header = ADFPHeader(
            messageId: "message-1",
            senderDeviceId: "device-controller-1",
            senderRole: .controller,
            correlationId: "correlation-1",
            idempotencyKey: "idempotency-1",
            expiresAtEpochMillis: 4_102_444_800_000,
            cancellationId: "cancel-1"
        )
    }

    func testInputEnvelopeJSONMatchesTheSharedFixtureShape() throws {
        let event = fixtureInputEvent()
        let envelope = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(ADFPEnvelopeJSON.inputEnvelopeJSON(event, header: header).utf8))
                as? [String: Any]
        )

        XCTAssertEqual(envelope["payloadType"] as? String, "InputEvent")
        let payload = try XCTUnwrap(envelope["payload"] as? [String: Any])
        XCTAssertEqual(payload["version"] as? Int, 1)
        XCTAssertEqual(payload["type"] as? Int, 6)
        XCTAssertEqual(payload["sessionId"] as? String, "session-1")
        XCTAssertEqual(payload["generation"] as? Int, 7)
        XCTAssertEqual(payload["seq"] as? Int, 42)
        XCTAssertEqual(payload["timestamp"] as? String, "1700000000123")
        XCTAssertEqual(payload["key"] as? String, "a")
        XCTAssertEqual(payload["code"] as? String, "KeyA")
        XCTAssertEqual(payload["modifiers"] as? [String], ["Shift"])
        XCTAssertEqual(payload["target"] as? String, "window-1")

        let headerJSON = try XCTUnwrap(envelope["header"] as? [String: Any])
        XCTAssertEqual(headerJSON["messageId"] as? String, "message-1")
        XCTAssertEqual(headerJSON["senderDeviceId"] as? String, "device-controller-1")
        XCTAssertEqual(headerJSON["senderRole"] as? Int, 1)
        XCTAssertEqual(headerJSON["expiresAt"] as? String, "4102444800000")
        XCTAssertEqual(headerJSON["cancellationId"] as? String, "cancel-1")
    }

    func testEnvelopeBuildersOmitZeroExpiryAndNilOptionals() throws {
        let bareHeader = ADFPHeader(
            messageId: "message-1",
            senderDeviceId: "device-controller-1",
            senderRole: .controller,
            correlationId: nil,
            idempotencyKey: nil,
            expiresAtEpochMillis: 0,
            cancellationId: nil
        )
        var event = fixtureInputEvent()
        event.type = .pointerCancel
        event.key = nil
        event.code = nil
        event.text = nil
        event.target = nil
        let envelope = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(ADFPEnvelopeJSON.inputEnvelopeJSON(event, header: bareHeader).utf8))
                as? [String: Any]
        )

        let headerJSON = try XCTUnwrap(envelope["header"] as? [String: Any])
        XCTAssertNil(headerJSON["expiresAt"])
        XCTAssertNil(headerJSON["correlationId"])
        let payload = try XCTUnwrap(envelope["payload"] as? [String: Any])
        XCTAssertNil(payload["key"])
        XCTAssertNil(payload["code"])
        XCTAssertNil(payload["text"])
        XCTAssertNil(payload["target"])
    }

    func testDecodedInputAndControlRoundTripThroughTheCanonicalJSON() throws {
        let input = fixtureInputEvent()
        let inputJSON = try ADFPEnvelopeJSON.inputEnvelopeJSON(input, header: header)
        let decodedInput = try ADFPEnvelopeJSON.decodedInput(try ADFPEnvelopeJSON.parseEnvelope(inputJSON))
        XCTAssertEqual(decodedInput, input)

        let control = ADFPControlMessage(
            version: 1,
            type: .notice,
            sessionId: "session-1",
            generation: 7,
            seq: 43,
            timestamp: 1_700_000_000_124,
            appearance: nil,
            message: "connected",
            action: "focus",
            width: 0,
            height: 0,
            code: nil
        )
        let controlJSON = try ADFPEnvelopeJSON.controlEnvelopeJSON(control, header: header)
        let decodedControl = try ADFPEnvelopeJSON.decodedControl(try ADFPEnvelopeJSON.parseEnvelope(controlJSON))
        XCTAssertEqual(decodedControl, control)
    }

    func testCodecEncodeRoutesInputAndControlThroughTheCoreBridge() throws {
        let marker = Data(repeating: 0x5A, count: 16)
        var routedJSONs: [String] = []
        let core = RecordingBridge(marker: marker, recorder: { routedJSONs.append($0) })

        let encodedInput = try ADFPEnvelopeCodec.encodeInput(fixtureInputEvent(), header: header, core: core)
        XCTAssertEqual(encodedInput, marker)
        XCTAssertEqual(try ADFPEnvelopeJSON.parseEnvelope(routedJSONs.single()!).payloadType, "InputEvent")

        var routedControl: [String] = []
        let controlCore = RecordingBridge(marker: marker, recorder: { routedControl.append($0) })
        let control = ADFPControlMessage(
            version: 1,
            type: .notice,
            sessionId: "session-1",
            generation: 0,
            seq: 0,
            timestamp: 1,
            appearance: nil,
            message: nil,
            action: nil,
            width: 0,
            height: 0,
            code: nil
        )
        let encodedControl = try ADFPEnvelopeCodec.encodeControl(control, header: header, core: controlCore)
        XCTAssertEqual(encodedControl, marker)
        XCTAssertEqual(try ADFPEnvelopeJSON.parseEnvelope(routedControl.single()!).payloadType, "ControlMessage")
    }

    func testCodecEncodeFallsBackToNativeWhenTheCoreBridgeFails() throws {
        let event = fixtureInputEvent()
        let encoded = try ADFPEnvelopeCodec.encodeInput(event, header: header, core: FailingBridge())
        let decoded = try ADFPEnvelopeCodec.decode(encoded)
        guard case .input(let roundTripped) = decoded.payload else {
            return XCTFail("expected input payload")
        }
        XCTAssertEqual(roundTripped, event)
        XCTAssertEqual(decoded.header, header)
    }

    func testCodecDecodePrefersTheCoreBridgeAndFallsBackWhenItFails() throws {
        let event = fixtureInputEvent()
        let native = try ADFPEnvelopeCodec.encodeInput(event, header: header)
        let decodedJSON = try ADFPEnvelopeJSON.inputEnvelopeJSON(event, header: header)
        let core = StubBridge(responseJSON: decodedJSON)

        let viaCore = try ADFPEnvelopeCodec.decode(native, core: core)
        guard case .input(let coreEvent) = viaCore.payload else {
            return XCTFail("expected input payload")
        }
        XCTAssertEqual(coreEvent, event)

        let viaNative = try ADFPEnvelopeCodec.decode(native, core: FailingBridge())
        guard case .input(let nativeEvent) = viaNative.payload else {
            return XCTFail("expected input payload")
        }
        XCTAssertEqual(nativeEvent, event)
    }

    func testCodecDecodeFallsBackForNonEnvelopeCorePayloadTypes() throws {
        let event = fixtureInputEvent()
        let native = try ADFPEnvelopeCodec.encodeInput(event, header: header)
        let foreign = "{\"header\":{},\"payloadType\":\"DisplaySession\",\"payload\":{}}"
        let core = StubBridge(responseJSON: foreign)

        let decoded = try ADFPEnvelopeCodec.decode(native, core: core)
        guard case .input(let nativeEvent) = decoded.payload else {
            return XCTFail("expected input payload")
        }
        XCTAssertEqual(nativeEvent, event)
    }

    private func fixtureInputEvent() -> InputEvent {
        let cases = (fixture["cases"] as! [[String: Any]])
        let item = cases.first { ($0["name"] as? String) == "input-key-down" }!
        let payload = item["payload"] as! [String: Any]
        let number = { (name: String) -> Int in (payload[name] as? NSNumber)?.intValue ?? 0 }
        return InputEvent(
            version: number("version"),
            type: .keyDown,
            sessionId: payload["sessionId"] as! String,
            generation: number("generation"),
            seq: number("seq"),
            timestamp: Double(UInt64(payload["timestamp"] as! String)!),
            x: Double(number("x")),
            y: Double(number("y")),
            dx: Double(number("dx")),
            dy: Double(number("dy")),
            button: number("button"),
            clickCount: number("clickCount"),
            key: payload["key"] as? String,
            code: payload["code"] as? String,
            modifiers: payload["modifiers"] as? [String],
            text: payload["text"] as? String,
            width: Double(number("width")),
            height: Double(number("height")),
            target: payload["target"] as? String
        )
    }
}

private struct RecordingBridge: ADFPEnvelopeCoreBridge {
    let marker: Data
    let recorder: (String) -> Void

    func encode(_ envelopeJson: String, nowEpochMillis: UInt64) throws -> Data {
        recorder(envelopeJson)
        return marker
    }

    func decode(_ data: Data, nowEpochMillis: UInt64) throws -> String {
        throw ADFPEnvelopeCoreBridgeError.malformedCanonicalEnvelope
    }
}

private struct StubBridge: ADFPEnvelopeCoreBridge {
    let responseJSON: String

    func encode(_ envelopeJson: String, nowEpochMillis: UInt64) throws -> Data {
        throw ADFPEnvelopeCoreBridgeError.malformedCanonicalEnvelope
    }

    func decode(_ data: Data, nowEpochMillis: UInt64) throws -> String {
        responseJSON
    }
}

private struct FailingBridge: ADFPEnvelopeCoreBridge {
    func encode(_ envelopeJson: String, nowEpochMillis: UInt64) throws -> Data {
        throw ADFPEnvelopeCoreBridgeError.malformedCanonicalEnvelope
    }

    func decode(_ data: Data, nowEpochMillis: UInt64) throws -> String {
        throw ADFPEnvelopeCoreBridgeError.malformedCanonicalEnvelope
    }
}
