import Foundation

enum ADFPEnvelopeError: Error, Equatable, LocalizedError {
    case empty
    case oversized
    case truncated
    case wrongFileIdentifier
    case wrongVersion
    case headerMissing
    case headerInvalid(String)
    case headerExpired
    case unsupportedPayload
    case unsupportedEvent
    case coreUnavailable

    var errorDescription: String? {
        switch self {
        case .empty: return "ADFP envelope is empty."
        case .oversized: return "ADFP envelope exceeds the 1 MiB limit."
        case .truncated: return "ADFP envelope is truncated."
        case .wrongFileIdentifier: return "ADFP envelope file identifier must be ADEN."
        case .wrongVersion: return "Unsupported ADFP envelope version."
        case .headerMissing: return "ADFP envelope is missing a ControlHeader."
        case .headerInvalid(let field): return "ADFP header field is invalid: \(field)."
        case .headerExpired: return "ADFP envelope header has expired."
        case .unsupportedPayload: return "Unsupported ADFP payload."
        case .unsupportedEvent: return "Unsupported input event for ADFP envelope v1."
        case .coreUnavailable: return "ADFP envelope core codec is unavailable."
        }
    }
}

struct ADFPHeader: Equatable {
    var messageId: String
    var senderDeviceId: String
    var senderRole: AirDesk_Protocol__SenderRole
    var correlationId: String?
    var idempotencyKey: String?
    var expiresAtEpochMillis: UInt64
    var cancellationId: String?
}

struct ADFPControlMessage: Equatable {
    var version: UInt32
    var type: AirDesk_Protocol__ControlType
    var sessionId: String
    var generation: UInt32
    var seq: UInt32
    var timestamp: UInt64
    var appearance: String?
    var message: String?
    var action: String?
    var width: Float32
    var height: Float32
    var code: String?
}

enum ADFPPayload: Equatable {
    case input(InputEvent)
    case control(ADFPControlMessage)
}

struct ADFPDecodedEnvelope: Equatable {
    var header: ADFPHeader
    var payload: ADFPPayload
}

enum ADFPEnvelopeCodec {
    static let fileIdentifier = "ADEN"
    static let version: UInt32 = 1
    static let maxEnvelopeBytes = 1024 * 1024
    static let maxHeaderStringBytes = 128

    static func encodeInput(
        _ event: InputEvent,
        header: ADFPHeader,
        now: Date = Date(),
        core: ADFPEnvelopeCoreBridge
    ) throws -> Data {
        let event = try event.validated()
        try validate(header, now: now)
        let json = try ADFPEnvelopeJSON.inputEnvelopeJSON(event, header: header)
        let data = try core.encode(json, nowEpochMillis: nowEpochMillis(now))
        guard data.count <= maxEnvelopeBytes else { throw ADFPEnvelopeError.oversized }
        return data
    }

    static func encodeControl(
        _ message: ADFPControlMessage,
        header: ADFPHeader,
        now: Date = Date(),
        core: ADFPEnvelopeCoreBridge
    ) throws -> Data {
        try validate(header, now: now)
        let json = try ADFPEnvelopeJSON.controlEnvelopeJSON(message, header: header)
        let data = try core.encode(json, nowEpochMillis: nowEpochMillis(now))
        guard data.count <= maxEnvelopeBytes else { throw ADFPEnvelopeError.oversized }
        return data
    }

    static func decode(
        _ data: Data,
        now: Date = Date(),
        core: ADFPEnvelopeCoreBridge
    ) throws -> ADFPDecodedEnvelope {
        try validateEnvelope(data)
        let json = try core.decode(data, nowEpochMillis: nowEpochMillis(now))
        let parsed = try ADFPEnvelopeJSON.parseEnvelope(json)
        guard let header = parsed.header else { throw ADFPEnvelopeError.headerMissing }
        try validate(header, now: now)
        switch parsed.payloadType {
        case "InputEvent":
            return ADFPDecodedEnvelope(header: header, payload: .input(try ADFPEnvelopeJSON.decodedInput(parsed)))
        case "ControlMessage":
            return ADFPDecodedEnvelope(header: header, payload: .control(try ADFPEnvelopeJSON.decodedControl(parsed)))
        default:
            throw ADFPEnvelopeError.unsupportedPayload
        }
    }

    private static func nowEpochMillis(_ now: Date) -> UInt64 {
        UInt64(max(0, now.timeIntervalSince1970 * 1000))
    }

    private static func validate(_ header: ADFPHeader, now: Date) throws {
        try validateString(header.messageId, field: "messageId", required: true)
        try validateString(header.senderDeviceId, field: "senderDeviceId", required: true)
        try validateString(header.correlationId, field: "correlationId", required: false)
        try validateString(header.idempotencyKey, field: "idempotencyKey", required: false)
        try validateString(header.cancellationId, field: "cancellationId", required: false)
        guard header.senderRole != .unspecified else {
            throw ADFPEnvelopeError.headerInvalid("senderRole")
        }
        if header.expiresAtEpochMillis != 0 {
            let nowMillis = UInt64(max(0, now.timeIntervalSince1970 * 1000))
            guard header.expiresAtEpochMillis > nowMillis else { throw ADFPEnvelopeError.headerExpired }
        }
    }

    private static func validateString(_ value: String?, field: String, required: Bool) throws {
        if required, (value ?? "").isEmpty {
            throw ADFPEnvelopeError.headerInvalid(field)
        }
        if let value, value.utf8.count > maxHeaderStringBytes {
            throw ADFPEnvelopeError.headerInvalid(field)
        }
    }

    private static func validateEnvelope(_ data: Data) throws {
        guard !data.isEmpty else { throw ADFPEnvelopeError.empty }
        guard data.count <= maxEnvelopeBytes else { throw ADFPEnvelopeError.oversized }
        guard data.count >= 8 else { throw ADFPEnvelopeError.truncated }
        let bytes = [UInt8](data)
        guard bytes[4] == 0x41, bytes[5] == 0x44, bytes[6] == 0x45, bytes[7] == 0x4E else {
            throw ADFPEnvelopeError.wrongFileIdentifier
        }
        let root = Int(readUInt32(bytes, at: 0))
        guard root >= 8, root + 4 <= bytes.count else { throw ADFPEnvelopeError.truncated }
        let vtableStart = root - Int(readUInt32(bytes, at: root))
        guard vtableStart >= 0, vtableStart + 4 <= bytes.count else {
            throw ADFPEnvelopeError.truncated
        }
        let vtableSize = Int(readUInt16(bytes, at: vtableStart))
        guard vtableSize >= 4, vtableStart + vtableSize <= bytes.count else {
            throw ADFPEnvelopeError.truncated
        }
    }

    private static func readUInt16(_ bytes: [UInt8], at offset: Int) -> UInt16 {
        UInt16(bytes[offset]) | (UInt16(bytes[offset + 1]) << 8)
    }

    private static func readUInt32(_ bytes: [UInt8], at offset: Int) -> UInt32 {
        UInt32(bytes[offset])
            | (UInt32(bytes[offset + 1]) << 8)
            | (UInt32(bytes[offset + 2]) << 16)
            | (UInt32(bytes[offset + 3]) << 24)
    }
}
