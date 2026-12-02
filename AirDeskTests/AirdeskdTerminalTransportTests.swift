import Foundation
import XCTest
@testable import AirDesk

private final class InMemoryByteTransport: TerminalByteTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var continuations: [UUID: AsyncStream<Data>.Continuation] = [:]
    private var sentBytes: [Data] = []

    func connect() async throws {}

    func sendBytes(_ data: Data) async throws {
        lock.lock()
        sentBytes.append(data)
        lock.unlock()
    }

    func recordedBytes() -> [Data] {
        lock.lock()
        defer { lock.unlock() }
        return sentBytes
    }

    func bytes() -> AsyncStream<Data> {
        AsyncStream { continuation in
            let id = UUID()
            lock.lock()
            continuations[id] = continuation
            lock.unlock()
            continuation.onTermination = { [weak self] _ in
                self?.removeContinuation(id)
            }
        }
    }

    func feed(_ chunks: [Data]) {
        for chunk in chunks {
            for continuation in currentContinuations() {
                continuation.yield(chunk)
            }
        }
    }

    func finishInbound() {
        for continuation in currentContinuations() {
            continuation.finish()
        }
    }

    func close() async {
        finishInbound()
    }

    private func currentContinuations() -> [AsyncStream<Data>.Continuation] {
        lock.lock()
        defer { lock.unlock() }
        return Array(continuations.values)
    }

    private func removeContinuation(_ id: UUID) {
        lock.lock()
        continuations.removeValue(forKey: id)
        lock.unlock()
    }
}

private final class EventRecorder: @unchecked Sendable {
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

private final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0

    func increment() {
        lock.lock()
        count += 1
        lock.unlock()
    }

    var value: Int {
        lock.lock()
        defer { lock.unlock() }
        return count
    }
}

private final class FrameRecorder: @unchecked Sendable {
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

private final class InMemoryAckStore: PersistentTerminalAckStore, @unchecked Sendable {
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
final class AirdeskdTerminalTransportTests: XCTestCase {
    private var byteTransport: InMemoryByteTransport!
    private var channel: FabricFrameChannel!

    override func setUp() {
        super.setUp()
        byteTransport = InMemoryByteTransport()
        channel = FabricFrameChannel(byteTransport: byteTransport)
    }

    override func tearDown() async throws {
        await channel.close()
        try await super.tearDown()
    }

    private func drain(_ iterations: Int = 20) async {
        for _ in 0..<iterations {
            await Task.yield()
        }
        try? await Task.sleep(nanoseconds: 10_000_000)
    }

    func testSendEmitsLengthPrefixedEncodedFrame() async throws {
        try await channel.connect()
        let frame = TerminalFabricFrame.attach(
            sessionId: "sess-1",
            clientId: "client-1",
            leaseId: "lease-1",
            afterSequence: 7
        )

        try await channel.send(frame)

        let recorded = byteTransport.recordedBytes()
        XCTAssertEqual(recorded.count, 1)
        XCTAssertEqual(recorded.first, try TerminalFabricCodec.encodeLengthPrefixed(frame))
    }

    func testSplitChunkFeedReassemblesFramesInOrder() async throws {
        let recorder = FrameRecorder()
        let collector = Task {
            for await frame in channel.frames() {
                recorder.record(frame)
            }
        }
        try await channel.connect()

        let attached = TerminalFabricFrame(
            frameType: .attached,
            sessionId: "sess-1",
            clientId: "client-1",
            leaseId: "lease-1",
            oldestSequence: 0
        )
        let data = TerminalFabricFrame(
            frameType: .data,
            sessionId: "sess-1",
            clientId: "client-1",
            leaseId: "lease-1",
            sequence: 1,
            data: Data("hello airdesk".utf8)
        )
        var stream = Data()
        stream += try TerminalFabricCodec.encodeLengthPrefixed(attached)
        stream += try TerminalFabricCodec.encodeLengthPrefixed(data)

        let chunks = stride(from: 0, to: stream.count, by: 3).map { offset -> Data in
            let start = stream.index(stream.startIndex, offsetBy: offset)
            let end = stream.index(start, offsetBy: min(3, stream.count - offset))
            return Data(stream[start..<end])
        }
        byteTransport.feed(chunks)
        await drain()

        XCTAssertEqual(recorder.all, [attached, data])
        collector.cancel()
    }

    func testCorruptPayloadFinishesStreamAndRecordsError() async throws {
        let recorder = FrameRecorder()
        let collector = Task {
            for await frame in channel.frames() {
                recorder.record(frame)
            }
        }
        try await channel.connect()

        var corrupt = Data([0x00, 0x00, 0x00, 0x10])
        corrupt += Data(repeating: 0x58, count: 16)
        byteTransport.feed([corrupt])
        await drain()

        XCTAssertTrue(recorder.all.isEmpty)
        XCTAssertEqual(channel.lastError as? TerminalFabricError, .wrongFileIdentifier)
        collector.cancel()
    }

    func testChannelDrivesPersistentTerminalControllerEndToEnd() async throws {
        let ackStore = InMemoryAckStore()
        let controller = PersistentTerminalController(
            sessionId: "sess-e2e",
            clientId: "client-e2e",
            leaseId: "lease-e2e",
            transport: channel,
            ackStore: ackStore
        )
        let events = EventRecorder()
        let gaps = Counter()
        controller.onEvent = { events.append($0) }
        controller.onReplayGap = { gaps.increment() }

        let received = FrameRecorder()
        let collector = Task {
            for await frame in channel.frames() {
                received.record(frame)
            }
        }
        try await controller.resume()
        await drain()

        let sent = byteTransport.recordedBytes()
        XCTAssertEqual(sent.count, 1)
        var sentBuffer = sent[0]
        let sentFrame = try TerminalFabricCodec.takeLengthPrefixedFrame(from: &sentBuffer)
        XCTAssertEqual(sentFrame?.frameType, .attach)
        XCTAssertEqual(sentFrame?.sessionId, "sess-e2e")
        XCTAssertEqual(sentFrame?.replayFromSequence, 0)

        let attached = TerminalFabricFrame(
            frameType: .attached,
            sessionId: "sess-e2e",
            clientId: "client-e2e",
            leaseId: "lease-e2e",
            oldestSequence: 0
        )
        let firstData = TerminalFabricFrame(
            frameType: .data,
            sessionId: "sess-e2e",
            clientId: "client-e2e",
            leaseId: "lease-e2e",
            sequence: 1,
            data: Data("chunk-one".utf8)
        )
        let secondData = TerminalFabricFrame(
            frameType: .data,
            sessionId: "sess-e2e",
            clientId: "client-e2e",
            leaseId: "lease-e2e",
            sequence: 2,
            data: Data("chunk-two".utf8)
        )
        byteTransport.feed([
            try TerminalFabricCodec.encodeLengthPrefixed(attached),
            try TerminalFabricCodec.encodeLengthPrefixed(firstData),
            try TerminalFabricCodec.encodeLengthPrefixed(secondData)
        ])
        await drain()

        XCTAssertEqual(controller.state, .attached)
        XCTAssertEqual(received.all, [attached, firstData, secondData])
        XCTAssertEqual(events.dataCount, 2)
        let acknowledged = await controller.acknowledgedSequence
        XCTAssertEqual(acknowledged, 2)
        XCTAssertEqual(ackStore.loadAcknowledgedSequence(sessionId: "sess-e2e"), 2)
        XCTAssertEqual(gaps.value, 0)

        await controller.stop()
        collector.cancel()
    }
}
