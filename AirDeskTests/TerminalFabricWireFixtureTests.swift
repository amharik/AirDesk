import Foundation
import XCTest
@testable import AirDesk

final class TerminalFabricWireFixtureTests: XCTestCase {
    private static let fixtureURL = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent()
        .deletingLastPathComponent()
        .appendingPathComponent("protocol/fixtures/adfp/terminal-frames-v1.json")

    private struct FixtureFrame {
        let type: String
        let hex: String
    }

    private func fixtureFrames() throws -> [FixtureFrame] {
        let data = try Data(contentsOf: Self.fixtureURL)
        let fixture = try XCTUnwrap(
            JSONSerialization.jsonObject(with: data) as? [String: Any],
            "terminal frames fixture must be valid JSON"
        )
        let frames = try XCTUnwrap(fixture["frames"] as? [[String: Any]])
        XCTAssertEqual(frames.count, 3)
        return try frames.map { frame in
            FixtureFrame(
                type: try XCTUnwrap(frame["type"] as? String),
                hex: try XCTUnwrap(frame["hex"] as? String)
            )
        }
    }

    private func bytes(from hex: String) throws -> Data {
        let characters = Array(hex)
        XCTAssertEqual(characters.count % 2, 0, "hex must be even-length")
        var data = Data(capacity: characters.count / 2)
        var index = 0
        while index < characters.count {
            let byte = try XCTUnwrap(
                UInt8(String(characters[index...index + 1]), radix: 16),
                "hex must parse"
            )
            data.append(byte)
            index += 2
        }
        return data
    }

    func testRustEncodedFixtureFramesDecodeThroughSwiftCodec() throws {
        let frames = try fixtureFrames()

        let attach = try TerminalFabricCodec.decode(try bytes(from: frames[0].hex))
        XCTAssertEqual(frames[0].type, "attach")
        XCTAssertEqual(attach.frameType, .attach)
        XCTAssertEqual(attach.sessionId, "sess-fixture")
        XCTAssertEqual(attach.clientId, "client-fixture")
        XCTAssertEqual(attach.leaseId, "lease-fixture")
        XCTAssertEqual(attach.replayFromSequence, 7)
        XCTAssertEqual(attach.sequence, 0)
        XCTAssertEqual(attach.columns, 80)
        XCTAssertEqual(attach.rows, 24)

        let attached = try TerminalFabricCodec.decode(try bytes(from: frames[1].hex))
        XCTAssertEqual(frames[1].type, "attached")
        XCTAssertEqual(attached.frameType, .attached)
        XCTAssertEqual(attached.sessionId, "sess-fixture")
        XCTAssertEqual(attached.clientId, "client-fixture")
        XCTAssertNil(attached.leaseId)
        XCTAssertEqual(attached.oldestSequence, 5)
        XCTAssertEqual(attached.sequence, 6)
        XCTAssertFalse(attached.truncated)

        let data = try TerminalFabricCodec.decode(try bytes(from: frames[2].hex))
        XCTAssertEqual(frames[2].type, "data")
        XCTAssertEqual(data.frameType, .data)
        XCTAssertEqual(data.sequence, 6)
        XCTAssertEqual(data.data, Data("airdesk-wire-fixture".utf8))
    }

    func testSwiftEncodedFramesRoundTripThroughTheFixtureWireShape() throws {
        let frames = try fixtureFrames()

        for frame in frames {
            var buffer = try bytes(from: frame.hex)
            let decoded = try XCTUnwrap(
                TerminalFabricCodec.takeLengthPrefixedFrame(from: &buffer)
            )
            XCTAssertTrue(buffer.isEmpty, "length prefix must consume the whole fixture frame")
            let reencoded = try TerminalFabricCodec.encodeLengthPrefixed(decoded)
            let decodedAgain = try TerminalFabricCodec.decode(reencoded)
            XCTAssertEqual(decodedAgain, decoded)
        }
    }
}
