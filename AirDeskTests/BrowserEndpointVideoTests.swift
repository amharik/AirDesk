import CoreVideo
import Foundation
import XCTest
@testable import AirDesk

@MainActor
final class BrowserEndpointVideoTests: XCTestCase {
    private let origin = "http://127.0.0.1:51234"
    private let token = "token_" + String(repeating: "c", count: 32)

    func testBroadcastVideoDeliversFrameToRegisteredDisplay() async throws {
        let host = try makeHost()
        defer { host.stop() }
        let address = try host.start()

        let client = try await BrowserEndpointTestClient.connect(
            port: address.port,
            target: "/endpoint?token=\(token)",
            origin: origin
        )
        defer { client.close() }

        client.sendText(try registrationMessage())
        _ = try json(from: try await client.nextText())
        try await waitUntil { host.registeredDisplays().count == 1 }

        let delivered = host.broadcastVideo(
            BrowserEndpointVideoFrame(
                workspaceId: "workspace-alpha",
                revision: 7,
                codec: "avc1.42001E",
                payloadBase64: "AAAA",
                keyFrame: true,
                timestampMicros: 1_000,
                descriptionBase64: "AQID",
                codedWidth: 640,
                codedHeight: 480
            )
        )
        XCTAssertEqual(delivered, 1)

        let video = try json(from: try await client.nextText())
        XCTAssertEqual(video["type"] as? String, "display.video")
        XCTAssertEqual(video["workspaceId"] as? String, "workspace-alpha")
        XCTAssertEqual(video["displaySessionId"] as? String, "display-1")
        XCTAssertEqual(video["revision"] as? Int, 7)
        XCTAssertEqual(video["mimeType"] as? String, "video/h264")
        XCTAssertEqual(video["codec"] as? String, "avc1.42001E")
        XCTAssertEqual(video["data"] as? String, "AAAA")
        XCTAssertEqual(video["keyFrame"] as? Bool, true)
        XCTAssertEqual(video["timestampMicros"] as? Int, 1_000)
        XCTAssertEqual(video["description"] as? String, "AQID")
        XCTAssertEqual(video["codedWidth"] as? Int, 640)
        XCTAssertEqual(video["codedHeight"] as? Int, 480)
    }

    func testBroadcastVideoRejectsInvalidFrames() async throws {
        let host = try makeHost()
        defer { host.stop() }
        let address = try host.start()

        let client = try await BrowserEndpointTestClient.connect(
            port: address.port,
            target: "/endpoint?token=\(token)",
            origin: origin
        )
        defer { client.close() }
        client.sendText(try registrationMessage())
        _ = try json(from: try await client.nextText())
        try await waitUntil { host.registeredDisplays().count == 1 }

        let base = BrowserEndpointVideoFrame(
            workspaceId: "workspace-alpha",
            revision: 1,
            codec: "avc1.42001E",
            payloadBase64: "AAAA",
            keyFrame: true,
            timestampMicros: 0,
            descriptionBase64: nil,
            codedWidth: 640,
            codedHeight: 480
        )
        XCTAssertEqual(host.broadcastVideo(base), 1)
        _ = try json(from: try await client.nextText())
        XCTAssertEqual(
            host.broadcastVideo(BrowserEndpointVideoFrame(
                workspaceId: "workspace-alpha",
                revision: 1,
                codec: "",
                payloadBase64: "AAAA",
                keyFrame: true,
                timestampMicros: 0,
                descriptionBase64: nil,
                codedWidth: 640,
                codedHeight: 480
            )),
            0
        )
        XCTAssertEqual(
            host.broadcastVideo(BrowserEndpointVideoFrame(
                workspaceId: "workspace-alpha",
                revision: 1,
                codec: "avc1.42001E",
                payloadBase64: "",
                keyFrame: true,
                timestampMicros: 0,
                descriptionBase64: nil,
                codedWidth: 640,
                codedHeight: 480
            )),
            0
        )
        XCTAssertEqual(
            host.broadcastVideo(BrowserEndpointVideoFrame(
                workspaceId: "workspace-alpha",
                revision: 1,
                codec: "avc1.42001E",
                payloadBase64: "AAAA",
                keyFrame: true,
                timestampMicros: 0,
                descriptionBase64: nil,
                codedWidth: 0,
                codedHeight: 480
            )),
            0
        )
    }

    func testVideoProviderPushesFramesAndThrottlesJpegFallback() async throws {
        let service = BrowserEndpointService(tickInterval: .milliseconds(20))
        defer { service.stop() }
        service.videoFallbackInterval = 4

        var videoTicks = 0
        service.surfaceVideoProvider = {
            videoTicks += 1
            return [
                SurfaceVideoSample(
                    codec: "avc1.42001E",
                    data: Data([0x61, 0x61, 0x61]),
                    keyFrame: videoTicks % 10 == 1,
                    timestampMicros: Int64(videoTicks) * 1_000_000,
                    description: Data([0x01]),
                    codedWidth: 64,
                    codedHeight: 48
                )
            ]
        }
        service.surfaceImageProvider = {
            BrowserEndpointSurfaceImage(jpegData: Data([0xFF, 0xD8]), width: 2, height: 1)
        }

        try service.start(allowedOrigin: origin, workspaceId: "workspace-alpha")
        let endpointURL = try XCTUnwrap(service.endpointURL)
        let port = UInt16(try XCTUnwrap(endpointURL.port))
        let endpointToken = try XCTUnwrap(
            URLComponents(url: endpointURL, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "token" })?.value
        )

        let client = try await BrowserEndpointTestClient.connect(
            port: port,
            target: "/endpoint?token=\(endpointToken)",
            origin: origin
        )
        defer { client.close() }

        client.sendText(try registrationMessage())
        _ = try json(from: try await client.nextText())

        var videoCount = 0
        var jpegCount = 0
        var lastVideoRevision = 0
        let deadline = Date().addingTimeInterval(2)
        while Date() < deadline, videoCount < 5 || jpegCount < 1 {
            guard let text = try? await client.nextText(timeout: 1) else { continue }
            let message = try json(from: text)
            switch message["type"] as? String {
            case "display.video":
                videoCount += 1
                let revision = try XCTUnwrap(message["revision"] as? Int)
                XCTAssertGreaterThan(revision, lastVideoRevision)
                lastVideoRevision = revision
                XCTAssertEqual(message["mimeType"] as? String, "video/h264")
            case "display.surface":
                jpegCount += 1
                XCTAssertEqual(message["mimeType"] as? String, "image/jpeg")
            default:
                break
            }
        }

        XCTAssertGreaterThanOrEqual(videoCount, 5)
        XCTAssertGreaterThanOrEqual(jpegCount, 1)
        XCTAssertLessThan(jpegCount, videoCount)
    }

    func testVideoCadenceIsIndependentOfJpegTick() async throws {
        let service = BrowserEndpointService(tickInterval: .milliseconds(50))
        defer { service.stop() }
        service.videoTickInterval = .milliseconds(5)
        service.videoFallbackInterval = 1

        var videoCount = 0
        var jpegCount = 0
        service.surfaceVideoProvider = {
            videoCount += 1
            return []
        }
        service.surfaceImageProvider = {
            BrowserEndpointSurfaceImage(jpegData: Data([0xFF, 0xD8]), width: 2, height: 1)
        }

        try service.start(allowedOrigin: origin, workspaceId: "workspace-alpha")
        let endpointURL = try XCTUnwrap(service.endpointURL)
        let port = UInt16(try XCTUnwrap(endpointURL.port))
        let endpointToken = try XCTUnwrap(
            URLComponents(url: endpointURL, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "token" })?.value
        )

        let client = try await BrowserEndpointTestClient.connect(
            port: port,
            target: "/endpoint?token=\(endpointToken)",
            origin: origin
        )
        defer { client.close() }

        client.sendText(try registrationMessage())
        _ = try json(from: try await client.nextText())

        let deadline = Date().addingTimeInterval(0.6)
        while Date() < deadline, jpegCount < 3 {
            guard let text = try? await client.nextText(timeout: 1) else { continue }
            let message = try json(from: text)
            switch message["type"] as? String {
            case "display.surface":
                jpegCount += 1
            case "display.video":
                XCTFail("Empty provider output must not produce video frames.")
            default:
                break
            }
        }

        try await waitUntil(timeout: 1) { videoCount >= 60 }
        XCTAssertGreaterThan(videoCount, jpegCount * 2)
    }

    func testVideoToolboxEncoderProducesAVCCKeyFrame() async throws {
        let encoder = VideoToolboxSurfaceEncoder()
        defer { encoder.invalidate() }
        let pixelBuffer = try XCTUnwrap(Self.makeSolidPixelBuffer(width: 64, height: 48))
        encoder.encode(pixelBuffer: pixelBuffer, timestampMicros: 0, keyFrame: true)

        var samples: [SurfaceVideoSample] = []
        let deadline = Date().addingTimeInterval(3)
        while Date() < deadline {
            samples = encoder.drain()
            if !samples.isEmpty { break }
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        guard encoder.isPrepared else {
            throw XCTSkip("VideoToolbox H.264 session unavailable in this environment")
        }
        if samples.isEmpty {
            samples = encoder.drain()
        }
        let sample = try XCTUnwrap(samples.first)
        XCTAssertTrue(sample.keyFrame)
        XCTAssertEqual(sample.codec, "avc1.42001E")
        XCTAssertFalse(sample.data.isEmpty)
        XCTAssertNotNil(sample.description)
        XCTAssertGreaterThan(sample.description!.count, 8)
        XCTAssertEqual(sample.codedWidth, 64)
        XCTAssertEqual(sample.codedHeight, 48)
    }

    private func makeHost() throws -> BrowserEndpointHost {
        try BrowserEndpointHost(
            configuration: BrowserEndpointHostConfiguration(
                token: token,
                tokenExpiresAt: Date().addingTimeInterval(60),
                allowedOrigin: origin
            )
        )
    }

    private static func makeSolidPixelBuffer(width: Int, height: Int) -> CVPixelBuffer? {
        var pixelBuffer: CVPixelBuffer?
        let status = CVPixelBufferCreate(
            kCFAllocatorDefault,
            width,
            height,
            kCVPixelFormatType_32BGRA,
            nil,
            &pixelBuffer
        )
        guard status == kCVReturnSuccess, let pixelBuffer else { return nil }
        CVPixelBufferLockBaseAddress(pixelBuffer, [])
        if let base = CVPixelBufferGetBaseAddress(pixelBuffer) {
            memset(base, 0x80, CVPixelBufferGetDataSize(pixelBuffer))
        }
        CVPixelBufferUnlockBaseAddress(pixelBuffer, [])
        return pixelBuffer
    }

    private func registrationMessage() throws -> String {
        let object: [String: Any] = [
            "type": "display.register",
            "role": "display",
            "authority": "none",
            "workspaceId": "workspace-alpha",
            "displaySessionId": "display-1",
            "viewport": ["width": 1024, "height": 768],
            "focusTarget": NSNull(),
            "generation": 0,
            "canWriteWorkspace": false
        ]
        let data = try JSONSerialization.data(withJSONObject: object)
        return String(data: data, encoding: .utf8)!
    }

    private func json(from text: String) throws -> [String: Any] {
        let object = try JSONSerialization.jsonObject(with: Data(text.utf8))
        return try XCTUnwrap(object as? [String: Any])
    }

    private func waitUntil(
        timeout: TimeInterval = 3,
        file: StaticString = #filePath,
        line: UInt = #line,
        _ condition: () -> Bool
    ) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if condition() { return }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTFail("Condition was not met before timeout.", file: file, line: line)
        throw BrowserEndpointTestClientError.timedOut
    }
}
