import Foundation
import XCTest
@testable import AirDesk

private actor ScriptedTerminalTransport: PersistentTerminalTransport {
    private var frameContinuations: [UUID: AsyncStream<TerminalFabricFrame>.Continuation] = [:]
    private var sentFrames: [TerminalFabricFrame] = []

    nonisolated func connect() async throws {}

    nonisolated func frames() -> AsyncStream<TerminalFabricFrame> {
        AsyncStream { continuation in
            Task { await self.register(continuation) }
        }
    }

    private func register(_ continuation: AsyncStream<TerminalFabricFrame>.Continuation) {
        let id = UUID()
        frameContinuations[id] = continuation
        continuation.onTermination = { _ in
            Task { await self.unregister(id) }
        }
    }

    private func unregister(_ id: UUID) {
        frameContinuations.removeValue(forKey: id)
    }

    nonisolated func send(_ frame: TerminalFabricFrame) async throws {
        await record(frame)
    }

    private func record(_ frame: TerminalFabricFrame) {
        sentFrames.append(frame)
    }

    func emit(_ frame: TerminalFabricFrame) {
        for continuation in frameContinuations.values {
            continuation.yield(frame)
        }
    }

    func recorded() -> [TerminalFabricFrame] {
        sentFrames
    }

    nonisolated func close() async {
        await finishStreams()
    }

    private func finishStreams() {
        for continuation in frameContinuations.values {
            continuation.finish()
        }
        frameContinuations.removeAll()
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
final class PersistentTerminalControllerTests: XCTestCase {
    private var transport: ScriptedTerminalTransport!
    private var ackStore: InMemoryAckStore!
    private var controller: PersistentTerminalController!
    private var events: [RemoteTerminalEvent]!
    private var gapCount = 0
    private var failures: [String] = []

    override func setUp() {
        super.setUp()
        transport = ScriptedTerminalTransport()
        ackStore = InMemoryAckStore()
        events = []
        gapCount = 0
        failures = []
        controller = PersistentTerminalController(
            sessionId: "session-1",
            clientId: "client-1",
            leaseId: "lease-1",
            transport: transport,
            ackStore: ackStore
        )
        controller.onEvent = { [weak self] event in self?.events.append(event) }
        controller.onReplayGap = { [weak self] in self?.gapCount += 1 }
        controller.onFailure = { [weak self] message in self?.failures.append(message) }
    }

    override func tearDown() async throws {
        await controller.stop()
        await drain()
        controller = nil
        transport = nil
        try await super.tearDown()
    }

    private func dataFrame(_ sequence: UInt64, _ payload: String) -> TerminalFabricFrame {
        var frame = TerminalFabricFrame.request(.data, sessionId: "session-1", clientId: "client-1", leaseId: "lease-1")
        frame.sequence = sequence
        frame.data = Data(payload.utf8)
        return frame
    }

    private func drain() async {
        for _ in 0..<20 {
            await Task.yield()
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
    }

    func testFreshResumeAttachesFromZeroAndDeliversData() async throws {
        try await controller.resume()
        await drain()

        let sent = await transport.recorded()
        XCTAssertEqual(sent.count, 1)
        XCTAssertEqual(sent.first?.frameType, .attach)
        XCTAssertEqual(sent.first?.replayFromSequence, 0)

        await transport.emit(TerminalFabricFrame(
            frameType: .attached,
            sessionId: "session-1",
            sequence: 0,
            oldestSequence: 1
        ))
        await transport.emit(dataFrame(1, "hello"))
        await transport.emit(dataFrame(2, " world"))
        await drain()

        XCTAssertEqual(controller.state, .attached)
        XCTAssertEqual(events.count, 3)
        XCTAssertEqual(events.first, .ready)
        XCTAssertEqual(events.dropFirst().map { event -> String? in
            if case .data(let data) = event, let text = String(data: data, encoding: .utf8) {
                return text
            }
            return nil
        }, ["hello", " world"])
        let acknowledged = await controller.acknowledgedSequence
        XCTAssertEqual(acknowledged, 2)
        XCTAssertEqual(ackStore.loadAcknowledgedSequence(sessionId: "session-1"), 2)
    }

    func testRelaunchResumesFromPersistedAcknowledgement() async throws {
        ackStore.saveAcknowledgedSequence(2, sessionId: "session-1")
        try await controller.resume()
        await drain()

        let sent = await transport.recorded()
        XCTAssertEqual(sent.first?.replayFromSequence, 2)

        await transport.emit(TerminalFabricFrame(
            frameType: .attached,
            sessionId: "session-1",
            sequence: 0,
            oldestSequence: 3
        ))
        await transport.emit(dataFrame(3, "replayed"))
        await drain()

        XCTAssertEqual(controller.state, .attached)
        XCTAssertTrue(events.contains(.data(Data("replayed".utf8))))
        let acknowledged = await controller.acknowledgedSequence
        XCTAssertEqual(acknowledged, 3)
        XCTAssertEqual(gapCount, 0)
    }

    func testReplayGapIsReportedAndAcknowledgementHolds() async throws {
        try await controller.resume()
        await drain()

        await transport.emit(TerminalFabricFrame(
            frameType: .attached,
            sessionId: "session-1",
            sequence: 0,
            oldestSequence: 5
        ))
        await transport.emit(dataFrame(5, "after gap"))
        await drain()

        XCTAssertGreaterThanOrEqual(gapCount, 1)
        XCTAssertTrue(events.contains(.data(Data("after gap".utf8))))
        let acknowledged = await controller.acknowledgedSequence
        XCTAssertEqual(acknowledged, 0)
        XCTAssertEqual(ackStore.loadAcknowledgedSequence(sessionId: "session-1"), 0)
    }

    func testWriteAndResizeForwardFabricFrames() async throws {
        try await controller.resume()
        await drain()

        try await controller.write(Data("ls\n".utf8))
        try await controller.resize(columns: 132, rows: 43)
        await drain()

        let sent = await transport.recorded()
        let writes = sent.filter { $0.frameType == .data }
        let resizes = sent.filter { $0.frameType == .resize }
        XCTAssertEqual(writes.count, 1)
        XCTAssertEqual(writes.first?.data, Data("ls\n".utf8))
        XCTAssertEqual(resizes.count, 1)
        XCTAssertEqual(resizes.first?.columns, 132)
        XCTAssertEqual(resizes.first?.rows, 43)
    }

    func testExitDeliversExitEvent() async throws {
        try await controller.resume()
        await drain()

        await transport.emit(TerminalFabricFrame(
            frameType: .attached,
            sessionId: "session-1",
            sequence: 0,
            oldestSequence: 1
        ))
        var exitFrame = TerminalFabricFrame.request(.exit, sessionId: "session-1", clientId: "client-1", leaseId: "lease-1")
        exitFrame.exitCode = 3
        exitFrame.message = "shell exited"
        await transport.emit(exitFrame)
        await drain()

        XCTAssertEqual(controller.state, .exited(code: 3, message: "shell exited"))
        XCTAssertTrue(events.contains(.exit("shell exited")))
    }
}
