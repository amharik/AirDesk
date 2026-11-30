import AirDeskCore
import Foundation

protocol ADFPEnvelopeCoreBridge: Sendable {
    func encode(_ envelopeJson: String, nowEpochMillis: UInt64) throws -> Data
    func decode(_ data: Data, nowEpochMillis: UInt64) throws -> String
}

struct NativeADFPEnvelopeCoreBridge: ADFPEnvelopeCoreBridge {
    func encode(_ envelopeJson: String, nowEpochMillis: UInt64) throws -> Data {
        try coreAdfpEncode(envelopeJson: envelopeJson, nowEpochMillis: nowEpochMillis)
    }

    func decode(_ data: Data, nowEpochMillis: UInt64) throws -> String {
        try coreAdfpDecode(data: data, nowEpochMillis: nowEpochMillis)
    }
}

func createADFPEnvelopeCoreBridge() -> ADFPEnvelopeCoreBridge? {
    CoreEnvelopeSupport.isAvailable ? NativeADFPEnvelopeCoreBridge() : nil
}

enum ADFPEnvelopeCoreBridgeError: Error {
    case malformedCanonicalEnvelope
}

enum ADFPEnvelopeJSON {
    struct Parsed {
        var header: ADFPHeader?
        var payloadType: String
        var payload: [String: Any]
    }

    static func inputEnvelopeJSON(_ event: InputEvent, header: ADFPHeader) throws -> String {
        let event = try event.validated()
        var payload: [String: Any] = [
            "version": event.version,
            "type": try eventTypeName(event.type),
            "sessionId": event.sessionId,
            "generation": event.generation ?? 0,
            "seq": event.seq,
            "timestamp": String(UInt64(clamping: UInt64(max(0, event.timestamp.rounded())))),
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
            "header": headerJSON(header),
            "payloadType": "InputEvent",
            "payload": payload
        ]
        let data = try JSONSerialization.data(withJSONObject: envelope)
        return String(decoding: data, as: UTF8.self)
    }

    static func controlEnvelopeJSON(_ message: ADFPControlMessage, header: ADFPHeader) throws -> String {
        var payload: [String: Any] = [
            "version": Int(message.version),
            "type": Int(message.type.rawValue),
            "sessionId": message.sessionId,
            "generation": Int(message.generation),
            "seq": Int(message.seq),
            "timestamp": String(message.timestamp),
            "width": message.width,
            "height": message.height
        ]
        if let appearance = message.appearance { payload["appearance"] = appearance }
        if let message = message.message { payload["message"] = message }
        if let action = message.action { payload["action"] = action }
        if let code = message.code { payload["code"] = code }
        let envelope: [String: Any] = [
            "header": headerJSON(header),
            "payloadType": "ControlMessage",
            "payload": payload
        ]
        let data = try JSONSerialization.data(withJSONObject: envelope)
        return String(decoding: data, as: UTF8.self)
    }

    static func parseEnvelope(_ json: String) throws -> Parsed {
        guard let data = json.data(using: .utf8),
              let object = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let payloadType = object["payloadType"] as? String,
              let payload = object["payload"] as? [String: Any] else {
            throw ADFPEnvelopeCoreBridgeError.malformedCanonicalEnvelope
        }
        let header = try (object["header"] as? [String: Any]).map(header(from:))
        return Parsed(header: header, payloadType: payloadType, payload: payload)
    }

    static func decodedInput(_ parsed: Parsed) throws -> InputEvent {
        guard parsed.payloadType == "InputEvent" else {
            throw ADFPEnvelopeError.unsupportedPayload
        }
        guard let sessionId = string(parsed.payload, "sessionId"), !sessionId.isEmpty else {
            throw ADFPEnvelopeError.unsupportedPayload
        }
        let event = InputEvent(
            version: int(parsed.payload, "version") ?? 1,
            type: try inputKind(int(parsed.payload, "type") ?? -1),
            sessionId: sessionId,
            generation: int(parsed.payload, "generation") ?? 0,
            seq: int(parsed.payload, "seq") ?? 0,
            timestamp: Double(u64(parsed.payload, "timestamp") ?? 0),
            x: double(parsed.payload, "x"),
            y: double(parsed.payload, "y"),
            dx: double(parsed.payload, "dx"),
            dy: double(parsed.payload, "dy"),
            button: int(parsed.payload, "button"),
            clickCount: int(parsed.payload, "clickCount"),
            key: string(parsed.payload, "key"),
            code: string(parsed.payload, "code"),
            modifiers: parsed.payload["modifiers"] as? [String],
            text: string(parsed.payload, "text"),
            width: double(parsed.payload, "width"),
            height: double(parsed.payload, "height"),
            target: string(parsed.payload, "target")
        )
        return try event.validated()
    }

    static func decodedControl(_ parsed: Parsed) throws -> ADFPControlMessage {
        guard parsed.payloadType == "ControlMessage" else {
            throw ADFPEnvelopeError.unsupportedPayload
        }
        return ADFPControlMessage(
            version: UInt32(clamping: int(parsed.payload, "version") ?? 1),
            type: AirDesk_Protocol__ControlType(
                rawValue: UInt8(clamping: int(parsed.payload, "type") ?? 0)
            ) ?? .ready,
            sessionId: string(parsed.payload, "sessionId") ?? "",
            generation: UInt32(clamping: int(parsed.payload, "generation") ?? 0),
            seq: UInt32(clamping: int(parsed.payload, "seq") ?? 0),
            timestamp: u64(parsed.payload, "timestamp") ?? 0,
            appearance: string(parsed.payload, "appearance"),
            message: string(parsed.payload, "message"),
            action: string(parsed.payload, "action"),
            width: Float32(double(parsed.payload, "width") ?? 0),
            height: Float32(double(parsed.payload, "height") ?? 0),
            code: string(parsed.payload, "code")
        )
    }

    private static func headerJSON(_ header: ADFPHeader) -> [String: Any] {
        var json: [String: Any] = [
            "messageId": header.messageId,
            "senderDeviceId": header.senderDeviceId,
            "senderRole": Int(header.senderRole.rawValue)
        ]
        if let correlationId = header.correlationId { json["correlationId"] = correlationId }
        if let idempotencyKey = header.idempotencyKey { json["idempotencyKey"] = idempotencyKey }
        if header.expiresAtEpochMillis != 0 { json["expiresAt"] = String(header.expiresAtEpochMillis) }
        if let cancellationId = header.cancellationId { json["cancellationId"] = cancellationId }
        return json
    }

    private static func header(from json: [String: Any]) throws -> ADFPHeader {
        guard let messageId = json["messageId"] as? String,
              let senderDeviceId = json["senderDeviceId"] as? String else {
            throw ADFPEnvelopeError.headerMissing
        }
        let roleRaw = (json["senderRole"] as? NSNumber)?.uint8Value ?? 0
        return ADFPHeader(
            messageId: messageId,
            senderDeviceId: senderDeviceId,
            senderRole: AirDesk_Protocol__SenderRole(rawValue: roleRaw) ?? .unspecified,
            correlationId: json["correlationId"] as? String,
            idempotencyKey: json["idempotencyKey"] as? String,
            expiresAtEpochMillis: u64(json, "expiresAt") ?? 0,
            cancellationId: json["cancellationId"] as? String
        )
    }

    private static func eventTypeName(_ kind: InputEvent.Kind) throws -> Int {
        switch kind {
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
        case .sessionStart, .sessionEnd: throw ADFPEnvelopeError.unsupportedEvent
        }
    }

    private static func inputKind(_ type: Int) throws -> InputEvent.Kind {
        switch type {
        case 0: return .pointerMove
        case 1: return .pointerDown
        case 2: return .pointerUp
        case 3: return .pointerClick
        case 4: return .pointerCancel
        case 5: return .scroll
        case 6: return .keyDown
        case 7: return .keyUp
        case 8: return .textInput
        case 9: return .focusChanged
        case 10: return .viewportChanged
        default: throw ADFPEnvelopeError.unsupportedPayload
        }
    }

    private static func string(_ payload: [String: Any], _ name: String) -> String? {
        payload[name] as? String
    }

    private static func int(_ payload: [String: Any], _ name: String) -> Int? {
        (payload[name] as? NSNumber)?.intValue
    }

    private static func double(_ payload: [String: Any], _ name: String) -> Double? {
        (payload[name] as? NSNumber)?.doubleValue
    }

    private static func u64(_ payload: [String: Any], _ name: String) -> UInt64? {
        if let text = payload[name] as? String { return UInt64(text) }
        if let number = payload[name] as? NSNumber { return number.uint64Value }
        return nil
    }
}
