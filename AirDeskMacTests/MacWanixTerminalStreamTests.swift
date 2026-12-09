import AppKit
import XCTest
@testable import AirDeskMac

final class MacWanixTerminalStreamTests: XCTestCase {
    func testSubscribersReceiveOutputAndReplayFromTheBoundedBuffer() async throws {
        let stream = MacWanixTerminalStream(
            maximumReplayBytes: 128,
            maximumReplayChunks: 8,
            maximumSubscriberPendingChunks: 8
        )
        let firstStream = stream.events()
        let secondStream = stream.events()
        let expected = Data("wanix-output".utf8)

        XCTAssertEqual(stream.publish(expected), 1)

        let firstEvent = await nextOutput(from: firstStream)
        let secondEvent = await nextOutput(from: secondStream)
        let first = try XCTUnwrap(firstEvent)
        let second = try XCTUnwrap(secondEvent)
        XCTAssertEqual(first, .output(sequence: 1, data: expected))
        XCTAssertEqual(second, first)

        let replayedEvent = await nextOutput(from: stream.events(after: 0))
        let replayed = try XCTUnwrap(replayedEvent)
        XCTAssertEqual(replayed, first)
    }

    func testExpiredReplayCursorReportsGapInsteadOfSilentlySkippingBytes() async throws {
        let stream = MacWanixTerminalStream(
            maximumReplayBytes: 4,
            maximumReplayChunks: 2,
            maximumSubscriberPendingChunks: 2
        )
        XCTAssertEqual(stream.publish(Data([1, 2])), 1)
        XCTAssertEqual(stream.publish(Data([3, 4])), 2)
        XCTAssertEqual(stream.publish(Data([5, 6])), 3)

        var iterator = stream.events(after: 0).makeAsyncIterator()
        let event = await iterator.next()
        let end = await iterator.next()
        XCTAssertEqual(event, .replayGap(oldestSequence: 2, nextSequence: 4))
        XCTAssertNil(end)
    }

    func testSlowSubscriberReceivesGapWhenItsBufferOverflows() async throws {
        let stream = MacWanixTerminalStream(maximumSubscriberPendingChunks: 1)
        let output = stream.events()

        XCTAssertEqual(stream.publish(Data([1])), 1)
        XCTAssertEqual(stream.publish(Data([2])), 2)

        var iterator = output.makeAsyncIterator()
        let event = await iterator.next()
        let end = await iterator.next()
        XCTAssertEqual(event, .replayGap(oldestSequence: 1, nextSequence: 3))
        XCTAssertNil(end)
    }

    @MainActor
    func testBundledWanixTerminalStreamsBytesToNativeAndAcceptsInput() async throws {
        let runtime = MacWanixRuntime()
        defer { runtime.stop() }

        runtime.start(
            workspaceName: "Wanix Terminal Stream Test",
            deviceName: "Test Mac",
            preferredPort: UInt16.random(in: 20_000...60_000)
        )
        try await Self.waitForTerminalBackend(runtime)

        let firstStream = runtime.terminalEvents()
        let secondStream = runtime.terminalEvents()
        let marker = Data("AIRDESK_WANIX_STREAM_PROBE".utf8)
        let firstOutput = Task { try await Self.readUntil(marker, from: firstStream) }
        let secondOutput = Task { try await Self.readUntil(marker, from: secondStream) }

        XCTAssertTrue(runtime.sendTerminalInput(Data("echo AIRDESK_WANIX_STREAM_PROBE\n".utf8)))
        let first = try await firstOutput.value
        let second = try await secondOutput.value
        XCTAssertEqual(first, second)
        XCTAssertTrue(first.range(of: marker) != nil)
    }

    private func nextOutput(
        from stream: AsyncStream<MacWanixTerminalStreamEvent>
    ) async -> MacWanixTerminalStreamEvent? {
        var iterator = stream.makeAsyncIterator()
        return await iterator.next()
    }

    @MainActor
    private static func waitForTerminalBackend(_ runtime: MacWanixRuntime) async throws {
        let deadline = Date().addingTimeInterval(100)
        while Date() < deadline {
            if runtime.state == .running && runtime.terminalBackendReady { return }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        throw MacWanixTerminalStreamTestError.timedOut
    }

    private static func readUntil(
        _ marker: Data,
        from stream: AsyncStream<MacWanixTerminalStreamEvent>
    ) async throws -> Data {
        try await withThrowingTaskGroup(of: Data.self) { group in
            group.addTask {
                var received = Data()
                for await event in stream {
                    switch event {
                    case .output(_, let data):
                        received.append(data)
                        if received.count > 256 * 1_024 {
                            received.removeFirst(received.count - 256 * 1_024)
                        }
                        if received.range(of: marker) != nil { return received }
                    case .replayGap:
                        throw MacWanixTerminalStreamTestError.replayGap
                    case .unavailable:
                        throw MacWanixTerminalStreamTestError.unavailable
                    }
                }
                throw MacWanixTerminalStreamTestError.streamEnded
            }
            group.addTask {
                try await Task.sleep(nanoseconds: 60_000_000_000)
                throw MacWanixTerminalStreamTestError.timedOut
            }
            guard let result = try await group.next() else {
                throw MacWanixTerminalStreamTestError.streamEnded
            }
            group.cancelAll()
            return result
        }
    }
}

private enum MacWanixTerminalStreamTestError: Error {
    case timedOut
    case streamEnded
    case replayGap
    case unavailable
}
