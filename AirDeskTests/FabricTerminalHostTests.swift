import XCTest
@testable import AirDesk

final class FakeFabricPty: FabricPtyHandle, @unchecked Sendable {
    var onOutput: ((Data) -> Void)?
    var onExit: ((Int32) -> Void)?
    private(set) var written: [Data] = []
    private(set) var resizes: [(columns: UInt32, rows: UInt32)] = []
    private(set) var terminated = false

    func write(_ data: Data) {
        written.append(data)
    }

    func resize(columns: UInt32, rows: UInt32) throws {
        resizes.append((columns, rows))
    }

    func terminate() {
        terminated = true
    }
}

final class FakeFabricPtySpawner: FabricPtySpawner, @unchecked Sendable {
    private let lock = NSLock()
    private var spawned: [FakeFabricPty] = []
    var failWith: Error?

    func pty(at index: Int) -> FakeFabricPty {
        lock.lock()
        defer { lock.unlock() }
        return spawned[index]
    }

    func spawn() throws -> any FabricPtyHandle {
        if let failWith { throw failWith }
        let pty = FakeFabricPty()
        lock.lock()
        spawned.append(pty)
        lock.unlock()
        return pty
    }
}

final class FabricTerminalHostTests: XCTestCase {
    private func attachFrame(
        sessionId: String = "term-test",
        clientId: String = "controller-1",
        after: UInt64 = 0
    ) -> TerminalFabricFrame {
        TerminalFabricFrame.attach(
            sessionId: sessionId,
            clientId: clientId,
            leaseId: "lease-1",
            afterSequence: after
        )
    }

    func testAttachSpawnsAShellAndReportsTheReplayWindow() {
        let spawner = FakeFabricPtySpawner()
        let host = FabricTerminalHost(spawner: spawner)
        var replies: [TerminalFabricFrame] = []
        host.outbound = { replies.append($0) }

        host.handle(attachFrame())

        XCTAssertEqual(replies.count, 1)
        XCTAssertEqual(replies[0].frameType, .attached)
        XCTAssertEqual(replies[0].sessionId, "term-test")
        XCTAssertEqual(replies[0].clientId, "controller-1")
        XCTAssertEqual(replies[0].sequence, 1)
        XCTAssertEqual(replies[0].oldestSequence, 1)
        XCTAssertFalse(replies[0].truncated)
    }

    func testAttachFailsWhenTheSpawnerFails() {
        let spawner = FakeFabricPtySpawner()
        spawner.failWith = FabricTerminalHostError.spawnFailed("no shells")
        let host = FabricTerminalHost(spawner: spawner)
        var replies: [TerminalFabricFrame] = []
        host.outbound = { replies.append($0) }

        host.handle(attachFrame())

        XCTAssertEqual(replies.count, 1)
        XCTAssertEqual(replies[0].frameType, .error)
        XCTAssertTrue(replies[0].message?.contains("no shells") ?? false)
    }

    func testOutputIsSequencedAndBufferedForReplay() {
        let spawner = FakeFabricPtySpawner()
        let host = FabricTerminalHost(spawner: spawner)
        var replies: [TerminalFabricFrame] = []
        host.outbound = { replies.append($0) }
        host.handle(attachFrame())
        replies.removeAll()

        let pty = spawner.pty(at: 0)
        pty.onOutput?(Data("hello".utf8))
        pty.onOutput?(Data(" world".utf8))

        XCTAssertEqual(replies.count, 2)
        XCTAssertEqual(replies[0].frameType, .data)
        XCTAssertEqual(replies[0].sequence, 1)
        XCTAssertEqual(replies[0].data, Data("hello".utf8))
        XCTAssertEqual(replies[1].sequence, 2)
    }

    func testReattachReplaysMissedSequencesAndFlagsTruncation() {
        let spawner = FakeFabricPtySpawner()
        let host = FabricTerminalHost(
            spawner: spawner,
            config: .init(maximumReplayBytes: 4, maximumReplayChunks: 8)
        )
        var replies: [TerminalFabricFrame] = []
        host.outbound = { replies.append($0) }
        host.handle(attachFrame())

        let pty = spawner.pty(at: 0)
        pty.onOutput?(Data("aaaa".utf8))
        pty.onOutput?(Data("bbbb".utf8))
        replies.removeAll()

        host.handle(attachFrame(after: 0))

        let attached = replies[0]
        XCTAssertEqual(attached.frameType, .attached)
        XCTAssertTrue(attached.truncated)
        XCTAssertEqual(attached.oldestSequence, 2)
        let replayed = replies.dropFirst().filter { $0.frameType == .data }
        XCTAssertEqual(replayed.map(\.sequence), [2])
        XCTAssertEqual(replayed.first?.data, Data("bbbb".utf8))
    }

    func testWriteAndResizeReachThePtyAndUnknownSessionsAreRejected() {
        let spawner = FakeFabricPtySpawner()
        let host = FabricTerminalHost(spawner: spawner)
        var replies: [TerminalFabricFrame] = []
        host.outbound = { replies.append($0) }

        host.handle(TerminalFabricFrame.request(
            .data, sessionId: "term-missing", clientId: "controller-1", leaseId: "lease-1"
        ))
        XCTAssertEqual(replies.count, 1)
        XCTAssertEqual(replies[0].frameType, .error)

        host.handle(attachFrame())
        replies.removeAll()
        host.handle(TerminalFabricFrame.request(
            .data, sessionId: "term-test", clientId: "controller-1", leaseId: "lease-1"
        ).withData(Data("ls\n".utf8)))
        host.handle(TerminalFabricFrame.request(
            .resize, sessionId: "term-test", clientId: "controller-1", leaseId: "lease-1"
        ).withSize(columns: 120, rows: 40))

        let pty = spawner.pty(at: 0)
        XCTAssertEqual(pty.written, [Data("ls\n".utf8)])
        XCTAssertEqual(pty.resizes.first?.columns, 120)
        XCTAssertEqual(pty.resizes.first?.rows, 40)
    }

    func testExitEndsTheSessionAndCloseTerminatesEverything() {
        let spawner = FakeFabricPtySpawner()
        let host = FabricTerminalHost(spawner: spawner)
        var replies: [TerminalFabricFrame] = []
        host.outbound = { replies.append($0) }
        host.handle(attachFrame())
        let pty = spawner.pty(at: 0)
        replies.removeAll()

        pty.onExit?(0)
        XCTAssertEqual(replies.count, 1)
        XCTAssertEqual(replies[0].frameType, .exit)
        XCTAssertEqual(replies[0].exitCode, 0)
        XCTAssertEqual(host.sessionIds, [])

        host.handle(attachFrame(sessionId: "term-second"))
        host.close()
        XCTAssertTrue(spawner.pty(at: 1).terminated)
        XCTAssertTrue(host.sessionIds.isEmpty)
    }

    func testResponseFramesFromAPeerHostAreIgnored() {
        let spawner = FakeFabricPtySpawner()
        let host = FabricTerminalHost(spawner: spawner)
        var replies: [TerminalFabricFrame] = []
        host.outbound = { replies.append($0) }

        var attached = TerminalFabricFrame(
            frameType: .attached,
            sessionId: "term-test",
            clientId: "controller-1"
        )
        attached.sequence = 3
        host.handle(attached)
        host.handle(TerminalFabricFrame(
            frameType: .exit,
            sessionId: "term-test",
            clientId: "controller-1",
            exitCode: 0
        ))

        XCTAssertEqual(replies, [])
        XCTAssertEqual(host.sessionIds, [])
    }
}

extension TerminalFabricFrame {
    func withData(_ data: Data) -> TerminalFabricFrame {
        var frame = self
        frame.data = data
        return frame
    }

    func withSize(columns: UInt32, rows: UInt32) -> TerminalFabricFrame {
        var frame = self
        frame.columns = columns
        frame.rows = rows
        return frame
    }
}
