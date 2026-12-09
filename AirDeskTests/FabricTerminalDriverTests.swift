import Foundation
import XCTest
@testable import AirDesk

private actor DriverScriptedTransport: PersistentTerminalTransport {
    private var continuations: [UUID: AsyncStream<TerminalFabricFrame>.Continuation] = [:]
    private var sent: [TerminalFabricFrame] = []

    nonisolated func connect() async throws {}

    nonisolated func frames() -> AsyncStream<TerminalFabricFrame> {
        AsyncStream { continuation in
            Task { await self.register(continuation) }
        }
    }

    private func register(_ continuation: AsyncStream<TerminalFabricFrame>.Continuation) {
        let id = UUID()
        continuations[id] = continuation
        continuation.onTermination = { _ in
            Task { await self.unregister(id) }
        }
    }

    private func unregister(_ id: UUID) {
        continuations.removeValue(forKey: id)
    }

    nonisolated func send(_ frame: TerminalFabricFrame) async throws {
        await record(frame)
    }

    private func record(_ frame: TerminalFabricFrame) {
        sent.append(frame)
    }

    func emit(_ frame: TerminalFabricFrame) {
        for continuation in continuations.values {
            continuation.yield(frame)
        }
    }

    func recorded() -> [TerminalFabricFrame] {
        sent
    }

    nonisolated func close() async {
        await finish()
    }

    private func finish() {
        for continuation in continuations.values {
            continuation.finish()
        }
        continuations.removeAll()
    }
}

private final class DriverAckStore: PersistentTerminalAckStore, @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: UInt64] = [:]

    func loadAcknowledgedSequence(sessionId: String) -> UInt64 {
        lock.lock()
        defer { lock.unlock() }
        return values[sessionId] ?? 0
    }

    func saveAcknowledgedSequence(_ sequence: UInt64, sessionId: String) {
        lock.lock()
        values[sessionId] = sequence
        lock.unlock()
    }
}

@MainActor
final class FabricTerminalDriverTests: XCTestCase {
    func testStartRequiresADescriptorThenAttachesAndReportsReady() async throws {
        let transport = DriverScriptedTransport()
        let driver = FabricTerminalDriver(transport: transport, ackStore: DriverAckStore())
        var events: [RemoteTerminalEvent] = []

        do {
            try await driver.start(configuration: nil)
            XCTFail("start without a descriptor must fail")
        } catch {}

        driver.onEvent = { events.append($0) }
        driver.descriptor = FabricTerminalDescriptor(
            sessionId: "term-device",
            clientId: "device-1",
            leaseId: "lease-1"
        )
        try await driver.start(configuration: nil)

        XCTAssertTrue(driver.isRunning)
        guard case .ready = events.first else {
            return XCTFail("expected a ready event, got \(String(describing: events.first))")
        }
        let recorded = await transport.recorded()
        XCTAssertEqual(recorded.first?.frameType, .attach)
        XCTAssertEqual(recorded.first?.sessionId, "term-device")
        XCTAssertEqual(recorded.first?.clientId, "device-1")
        XCTAssertEqual(recorded.first?.replayFromSequence, 0)
    }

    func testResumeAttachesFromThePersistedAcknowledgementAndDeliversData() async throws {
        let transport = DriverScriptedTransport()
        let ackStore = DriverAckStore()
        ackStore.saveAcknowledgedSequence(7, sessionId: "term-device")
        let driver = FabricTerminalDriver(transport: transport, ackStore: ackStore)
        var dataChunks: [Data] = []
        driver.onEvent = { event in
            if case .data(let data) = event { dataChunks.append(data) }
        }
        driver.descriptor = FabricTerminalDescriptor(
            sessionId: "term-device",
            clientId: "device-1",
            leaseId: "lease-1"
        )
        try await driver.start(configuration: nil)

        let recorded = await transport.recorded()
        XCTAssertEqual(recorded.first?.replayFromSequence, 7)

        var data = TerminalFabricFrame(frameType: .data, sessionId: "term-device")
        data.clientId = "device-1"
        data.sequence = 8
        data.data = Data("resumed\n".utf8)
        await transport.emit(data)
        XCTAssertEqual(dataChunks, [Data("resumed\n".utf8)])

        driver.write(Data("ls\n".utf8))
        driver.resize(columns: 100, rows: 30)
        let afterWrite = await transport.recorded()
        XCTAssertTrue(afterWrite.contains { $0.frameType == .data && $0.data == Data("ls\n".utf8) })
        XCTAssertTrue(afterWrite.contains { $0.frameType == .resize && $0.columns == 100 && $0.rows == 30 })

        driver.stop()
        XCTAssertFalse(driver.isRunning)
    }

    func testExpiredGrantRefreshesBeforeWritingAndUpdatesWireLease() async throws {
        let transport = DriverScriptedTransport()
        let driver = FabricTerminalDriver(transport: transport, ackStore: DriverAckStore())
        let route = TerminalRouteDescriptor(endpointId: "host-terminal", ticket: "ticket")
        driver.descriptor = FabricTerminalDescriptor(
            sessionId: "term-device",
            clientId: "device-1",
            leaseId: "cose1.old",
            grantExpiresAt: Date().addingTimeInterval(600),
            route: route
        )
        driver.grantRefresher = {
            TerminalGrantResponse(
                requestId: "refresh-1",
                grantToken: "cose1.refreshed",
                expiresAtEpochMilliseconds: UInt64((Date().timeIntervalSince1970 + 120) * 1_000),
                route: route
            )
        }
        try await driver.start(configuration: nil)
        driver.descriptor?.grantExpiresAt = Date().addingTimeInterval(10)
        driver.write(Data("ls\\n".utf8))
        try await Task.sleep(nanoseconds: 20_000_000)

        let recorded = await transport.recorded()
        XCTAssertTrue(recorded.contains {
            $0.frameType == .data && $0.leaseId == "cose1.refreshed"
        })
        driver.stop()
    }

    func testWriteFailureSurfacesOnFailureAndStopsRunning() async throws {
        final class FailingTransport: PersistentTerminalTransport, @unchecked Sendable {
            var onEvent: ((RemoteTerminalEvent) -> Void)?
            func connect() async throws {}
            func frames() -> AsyncStream<TerminalFabricFrame> {
                AsyncStream { _ in }
            }
            func send(_ frame: TerminalFabricFrame) async throws {
                throw AirdeskdTransportError.notConnected
            }
            func close() async {}
        }

        let driver = FabricTerminalDriver(transport: FailingTransport(), ackStore: DriverAckStore())
        driver.descriptor = FabricTerminalDescriptor(
            sessionId: "term-device",
            clientId: "device-1",
            leaseId: "lease-1"
        )
        do {
            try await driver.start(configuration: nil)
            XCTFail("attach must fail when the transport cannot send")
        } catch {
            XCTAssertFalse(driver.isRunning)
        }
    }
}
