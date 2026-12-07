import Foundation
import XCTest
@testable import AirDeskMac

final class MacTerminalGrantIssuerTests: XCTestCase {
    func testIssueCreatesAValidHostSignedCoseGrant() throws {
        let identity = try DeviceIdentity(
            algorithm: .ed25519,
            privateKeyRaw: Data(repeating: 7, count: 32)
        )
        let issuer = MacTerminalGrantIssuer(identity: identity)
        let now = Date(timeIntervalSince1970: 1_000)
        let leaseId = try issuer.issue(
            requesterDeviceId: "ad-device:requester",
            workspaceId: "workspace-1",
            applicationId: "wanix",
            sessionId: "terminal-1",
            epochId: 9,
            operations: ["attach", "write", "resize", "detach"],
            now: now,
            validFor: 30
        )

        XCTAssertTrue(leaseId.hasPrefix("cose1."))
        let encoded = String(leaseId.dropFirst("cose1.".count))
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let padding = String(repeating: "=", count: (4 - encoded.count % 4) % 4)
        let token = try XCTUnwrap(Data(base64Encoded: encoded + padding))
        var reader = GrantTokenReader(data: token)
        let tag = try reader.readHead()
        XCTAssertEqual(tag.0, 6)
        XCTAssertEqual(tag.1, 18)
        let array = try reader.readHead()
        XCTAssertEqual(array.0, 4)
        XCTAssertEqual(array.1, 4)
        let protected = try reader.readBytes()
        XCTAssertEqual(protected, Data([0xa1, 0x01, 0x27]))
        XCTAssertEqual(try reader.readHead(), (5, 0))
        let payload = try reader.readBytes()
        let signature = try reader.readBytes()
        XCTAssertTrue(reader.isFinished)
        XCTAssertTrue(payload.range(of: Data("terminal-1".utf8)) != nil)
        XCTAssertTrue(identity.publicKey.verify(
            signature: signature,
            for: MacTerminalGrantIssuer.signatureStructure(
                protected: protected,
                payload: payload
            )
        ))
    }

    func testIssuerRejectsInvalidLifetimeAndWidenedOperations() throws {
        let identity = try DeviceIdentity(
            algorithm: .ed25519,
            privateKeyRaw: Data(repeating: 7, count: 32)
        )
        let issuer = MacTerminalGrantIssuer(identity: identity)
        let arguments: (TimeInterval, Set<String>) -> String? = { lifetime, operations in
            try? issuer.issue(
                requesterDeviceId: "requester",
                workspaceId: "workspace",
                applicationId: "app",
                sessionId: "session",
                epochId: 1,
                operations: operations,
                now: Date(timeIntervalSince1970: 1_000),
                validFor: lifetime
            )
        }

        XCTAssertNil(arguments(0, ["attach"]))
        XCTAssertNil(arguments(301, ["attach"]))
        XCTAssertNil(arguments(60, ["attach", "admin"]))
    }
}

private struct GrantTokenReader {
    private let bytes: [UInt8]
    private var offset = 0

    init(data: Data) {
        bytes = Array(data)
    }

    var isFinished: Bool { offset == bytes.count }

    mutating func readHead() throws -> (UInt8, UInt64) {
        guard offset < bytes.count else { throw GrantTokenReaderError.truncated }
        let head = bytes[offset]
        offset += 1
        let additional = head & 0x1f
        let value: UInt64
        switch additional {
        case 0...23:
            value = UInt64(additional)
        case 24:
            value = UInt64(try readByte())
        case 25:
            value = try readInteger(byteCount: 2)
        case 26:
            value = try readInteger(byteCount: 4)
        case 27:
            value = try readInteger(byteCount: 8)
        default:
            throw GrantTokenReaderError.malformed
        }
        return (head >> 5, value)
    }

    mutating func readBytes() throws -> Data {
        let (major, length) = try readHead()
        guard major == 2, length <= UInt64(bytes.count - offset) else {
            throw GrantTokenReaderError.malformed
        }
        let end = offset + Int(length)
        let value = Data(bytes[offset..<end])
        offset = end
        return value
    }

    private mutating func readByte() throws -> UInt8 {
        guard offset < bytes.count else { throw GrantTokenReaderError.truncated }
        defer { offset += 1 }
        return bytes[offset]
    }

    private mutating func readInteger(byteCount: Int) throws -> UInt64 {
        guard byteCount <= bytes.count - offset else { throw GrantTokenReaderError.truncated }
        var value: UInt64 = 0
        for byte in bytes[offset..<(offset + byteCount)] {
            value = (value << 8) | UInt64(byte)
        }
        offset += byteCount
        return value
    }
}

private enum GrantTokenReaderError: Error {
    case truncated
    case malformed
}
