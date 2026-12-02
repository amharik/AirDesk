import Foundation
import XCTest
@testable import AirDesk

private final class IrohOutboundRecorder: @unchecked Sendable {
    private let lock = NSLock()
    private var payloads: [Data] = []

    func record(_ payload: Data) {
        lock.lock()
        payloads.append(payload)
        lock.unlock()
    }

    var all: [Data] {
        lock.lock()
        defer { lock.unlock() }
        return payloads
    }
}

private final class IrohAckStore: PersistentTerminalAckStore, @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: UInt64] = [:]

    func loadAcknowledgedSequence(sessionId: String) -> UInt64 {
        lock.lock()
        defer { lock.unlock() }
        return values[sessionId] ?? 0
    }

    func saveAcknowledgedSequence(_ sequence: UInt64, sessionId: String) {
        lock.lock()
        defer { lock.unlock() }
        values[sessionId] = sequence
    }
}

@MainActor
final class IrohTerminalFabricTransportTests: XCTestCase {
    private var transport: IrohTerminalFabricTransport!
    private var recorder: IrohOutboundRecorder!

    override func setUp() {
        super.setUp()
        transport = IrohTerminalFabricTransport()
        let recorder = IrohOutboundRecorder()
        self.recorder = recorder
        transport.outbound = { [recorder] payload in
            recorder.record(payload)
        }
    }

    override func tearDown() async throws {
        await transport.close()
        try await super.tearDown()
    }

    private func drain(_ iterations: Int = 20) async {
        for _ in 0..<iterations {
            await Task.yield()
        }
        try? await Task.sleep(nanoseconds: 10_000_000)
    }

    func testSendEmitsEncodedEnvelopeThroughOutbound() async throws {
        try await transport.connect()
        let frame = TerminalFabricFrame.attach(
            sessionId: "sess-iroh",
            clientId: "client-iroh",
            leaseId: "lease-iroh",
            afterSequence: 3
        )

        try await transport.send(frame)

        let payloads = recorder.all
        XCTAssertEqual(payloads.count, 1)
        XCTAssertEqual(try TerminalFabricCodec.decode(payloads[0]), frame)
    }

    func testSendWithoutOutboundThrowsNotConnected() async throws {
        transport.outbound = nil
        do {
            _ = try await transport.send(
                TerminalFabricFrame.attach(
                    sessionId: "sess-iroh",
                    clientId: "client-iroh",
                    leaseId: "lease-iroh",
                    afterSequence: 0
                )
            )
            XCTFail("expected notConnected failure")
        } catch let error as AirdeskdTransportError {
            XCTAssertEqual(error, .notConnected)
        }
    }

    func testIngestDeliversDecodedFramesToObservers() async throws {
        let recorder = FrameProbe()
        let collector = Task {
            for await frame in transport.frames() {
                recorder.record(frame)
            }
        }
        try await transport.connect()

        let attached = TerminalFabricFrame(
            frameType: .attached,
            sessionId: "sess-iroh",
            clientId: "client-iroh",
            leaseId: "lease-iroh",
            oldestSequence: 2
        )
        let data = TerminalFabricFrame(
            frameType: .data,
            sessionId: "sess-iroh",
            clientId: "client-iroh",
            leaseId: "lease-iroh",
            sequence: 3,
            data: Data("iroh bytes".utf8)
        )
        transport.ingest(try TerminalFabricCodec.encode(attached))
        transport.ingest(try TerminalFabricCodec.encode(data))
        await drain()

        XCTAssertEqual(recorder.all, [attached, data])
        collector.cancel()
    }

    func testIngestMalformedPayloadRecordsErrorWithoutYielding() async throws {
        let recorder = FrameProbe()
        let collector = Task {
            for await frame in transport.frames() {
                recorder.record(frame)
            }
        }
        try await transport.connect()

        transport.ingest(Data([0x00, 0x01, 0x02, 0x03]))
        await drain()

        XCTAssertTrue(recorder.all.isEmpty)
        XCTAssertEqual(transport.lastError as? TerminalFabricError, .wrongPayload)
        collector.cancel()
    }

    func testControllerEndToEndOverIrohChannel() async throws {
        let ackStore = IrohAckStore()
        let controller = PersistentTerminalController(
            sessionId: "sess-iroh-e2e",
            clientId: "client-iroh-e2e",
            leaseId: "lease-iroh-e2e",
            transport: transport,
            ackStore: ackStore
        )
        let events = EventProbe()
        controller.onEvent = { events.append($0) }

        try await controller.resume()
        await drain()

        XCTAssertEqual(recorder.all.count, 1)
        XCTAssertEqual(
            try TerminalFabricCodec.decode(recorder.all[0]).frameType,
            .attach
        )

        let attached = TerminalFabricFrame(
            frameType: .attached,
            sessionId: "sess-iroh-e2e",
            clientId: "client-iroh-e2e",
            leaseId: "lease-iroh-e2e",
            oldestSequence: 0
        )
        let firstData = TerminalFabricFrame(
            frameType: .data,
            sessionId: "sess-iroh-e2e",
            clientId: "client-iroh-e2e",
            leaseId: "lease-iroh-e2e",
            sequence: 1,
            data: Data("resume bytes".utf8)
        )
        transport.ingest(try TerminalFabricCodec.encode(attached))
        transport.ingest(try TerminalFabricCodec.encode(firstData))
        await drain()

        XCTAssertEqual(controller.state, .attached)
        XCTAssertEqual(events.dataCount, 1)
        let acknowledged = await controller.acknowledgedSequence
        XCTAssertEqual(acknowledged, 1)
        XCTAssertEqual(ackStore.loadAcknowledgedSequence(sessionId: "sess-iroh-e2e"), 1)

        await controller.stop()
    }
}

private final class FrameProbe: @unchecked Sendable {
    private let lock = NSLock()
    private var frames: [TerminalFabricFrame] = []

    func record(_ frame: TerminalFabricFrame) {
        lock.lock()
        frames.append(frame)
        lock.unlock()
    }

    var all: [TerminalFabricFrame] {
        lock.lock()
        defer { lock.unlock() }
        return frames
    }
}

private final class EventProbe: @unchecked Sendable {
    private let lock = NSLock()
    private var events: [RemoteTerminalEvent] = []

    func append(_ event: RemoteTerminalEvent) {
        lock.lock()
        events.append(event)
        lock.unlock()
    }

    var dataCount: Int {
        lock.lock()
        defer { lock.unlock() }
        return events.filter { if case .data = $0 { return true } else { return false } }.count
    }
}
