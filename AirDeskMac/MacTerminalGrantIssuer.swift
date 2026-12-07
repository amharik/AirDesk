import Foundation

enum MacTerminalGrantIssuerError: Error, Equatable, LocalizedError {
    case unsupportedSigningKey
    case invalidClaim(String)
    case invalidValidity
    case peerNotTrusted
    case peerDisconnected
    case signerUnavailable

    var errorDescription: String? {
        switch self {
        case .unsupportedSigningKey:
            return "The Mac terminal grant signer requires the paired Ed25519 device identity."
        case .invalidClaim(let field):
            return "The terminal grant has an invalid \(field) claim."
        case .invalidValidity:
            return "The terminal grant lifetime must be greater than zero and no more than five minutes."
        case .peerNotTrusted:
            return "Only a trusted paired device can request a terminal grant."
        case .peerDisconnected:
            return "The terminal grant requester is not connected over the authenticated fabric."
        case .signerUnavailable:
            return "The Mac terminal grant signer is unavailable."
        }
    }
}

struct MacTerminalGrantIssuer {
    static let capabilityURI = "airdesk://pty/spawn"
    static let maximumLifetime: TimeInterval = 5 * 60
    private static let protectedHeader = Data([0xa1, 0x01, 0x27])
    private static let supportedOperations: Set<String> = ["attach", "write", "resize", "detach"]

    private let identity: DeviceIdentity

    init(identity: DeviceIdentity) {
        self.identity = identity
    }

    var issuerDeviceId: String { identity.deviceId }

    func issue(
        requesterDeviceId: String,
        workspaceId: String,
        applicationId: String,
        sessionId: String,
        epochId: UInt64,
        operations: Set<String>,
        now: Date = Date(),
        validFor: TimeInterval = 60
    ) throws -> String {
        guard identity.algorithm == .ed25519 else {
            throw MacTerminalGrantIssuerError.unsupportedSigningKey
        }
        for (field, value) in [
            ("sub", requesterDeviceId),
            ("workspace_id", workspaceId),
            ("application_id", applicationId),
            ("session_id", sessionId)
        ] {
            guard isValid(value) else {
                throw MacTerminalGrantIssuerError.invalidClaim(field)
            }
        }
        guard !operations.isEmpty,
              operations.isSubset(of: Self.supportedOperations) else {
            throw MacTerminalGrantIssuerError.invalidClaim("op")
        }
        guard validFor.isFinite,
              validFor > 0,
              validFor <= Self.maximumLifetime else {
            throw MacTerminalGrantIssuerError.invalidValidity
        }
        let nowMilliseconds = now.timeIntervalSince1970 * 1_000
        let lifetimeMilliseconds = validFor * 1_000
        guard nowMilliseconds.isFinite,
              nowMilliseconds >= 0,
              lifetimeMilliseconds.isFinite,
              nowMilliseconds <= Double(UInt64.max) - lifetimeMilliseconds else {
            throw MacTerminalGrantIssuerError.invalidValidity
        }
        let notBefore = UInt64(nowMilliseconds.rounded(.down))
        let expiresAt = notBefore + UInt64(lifetimeMilliseconds.rounded(.down))
        guard expiresAt > notBefore else {
            throw MacTerminalGrantIssuerError.invalidValidity
        }

        let claims = Self.encodeClaims(
            issuer: identity.deviceId,
            requester: requesterDeviceId,
            grantId: UUID().uuidString.lowercased(),
            audience: identity.deviceId,
            operations: operations.sorted(),
            notBefore: notBefore,
            expiresAt: expiresAt,
            epochId: epochId,
            workspaceId: workspaceId,
            applicationId: applicationId,
            sessionId: sessionId
        )
        let signature = try identity.sign(
            Self.signatureStructure(protected: Self.protectedHeader, payload: claims)
        )
        var token = Data([0xd2, 0x84])
        Self.encodeBytes(Self.protectedHeader, into: &token)
        token.append(0xa0)
        Self.encodeBytes(claims, into: &token)
        Self.encodeBytes(signature, into: &token)
        guard token.count <= 8_192 else {
            throw MacTerminalGrantIssuerError.invalidClaim("token size")
        }
        let encoded = token.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        return "cose1.\(encoded)"
    }

    static func signatureStructure(protected: Data, payload: Data) -> Data {
        var output = Data([0x84])
        encodeText("Signature1", into: &output)
        encodeBytes(protected, into: &output)
        encodeBytes(Data(), into: &output)
        encodeBytes(payload, into: &output)
        return output
    }

    private func isValid(_ value: String) -> Bool {
        !value.isEmpty && value.utf8.count <= 256 && !value.contains("\0")
    }

    private static func encodeClaims(
        issuer: String,
        requester: String,
        grantId: String,
        audience: String,
        operations: [String],
        notBefore: UInt64,
        expiresAt: UInt64,
        epochId: UInt64,
        workspaceId: String,
        applicationId: String,
        sessionId: String
    ) -> Data {
        var output = Data()
        encodeHead(5, 12, into: &output)
        for (key, value) in [
            ("iss", issuer),
            ("sub", requester),
            ("aud", audience),
            ("jti", grantId),
            ("cap_uri", capabilityURI)
        ] {
            encodeText(key, into: &output)
            encodeText(value, into: &output)
        }
        encodeText("op", into: &output)
        encodeHead(4, UInt64(operations.count), into: &output)
        for operation in operations {
            encodeText(operation, into: &output)
        }
        encodeText("nbf", into: &output)
        encodeHead(0, notBefore, into: &output)
        encodeText("exp", into: &output)
        encodeHead(0, expiresAt, into: &output)
        encodeText("epoch_id", into: &output)
        encodeHead(0, epochId, into: &output)
        encodeText("workspace_id", into: &output)
        encodeText(workspaceId, into: &output)
        encodeText("application_id", into: &output)
        encodeText(applicationId, into: &output)
        encodeText("session_id", into: &output)
        encodeText(sessionId, into: &output)
        return output
    }

    private static func encodeText(_ value: String, into output: inout Data) {
        let bytes = Data(value.utf8)
        encodeHead(3, UInt64(bytes.count), into: &output)
        output.append(bytes)
    }

    private static func encodeBytes(_ value: Data, into output: inout Data) {
        encodeHead(2, UInt64(value.count), into: &output)
        output.append(value)
    }

    private static func encodeHead(_ major: UInt8, _ value: UInt64, into output: inout Data) {
        let prefix = major << 5
        switch value {
        case 0..<24:
            output.append(prefix | UInt8(value))
        case 24...UInt64(UInt8.max):
            output.append(contentsOf: [prefix | 24, UInt8(value)])
        case 256...UInt64(UInt16.max):
            output.append(prefix | 25)
            var encoded = UInt16(value).bigEndian
            withUnsafeBytes(of: &encoded) { output.append(contentsOf: $0) }
        case 65_536...UInt64(UInt32.max):
            output.append(prefix | 26)
            var encoded = UInt32(value).bigEndian
            withUnsafeBytes(of: &encoded) { output.append(contentsOf: $0) }
        default:
            output.append(prefix | 27)
            var encoded = value.bigEndian
            withUnsafeBytes(of: &encoded) { output.append(contentsOf: $0) }
        }
    }
}
