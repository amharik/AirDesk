import XCTest
@testable import AirDesk

final class LocalPtySmokeTests: XCTestCase {
    func testLocalPtyEchoesWriteAndReportsExit() async throws {
        #if os(macOS)
        let pty: LocalPty
        do {
            pty = try LocalPty(shell: "/bin/cat")
        } catch {
            throw XCTSkip("No local PTY is available on this runner: \(error.localizedDescription)")
        }

        let expectation = expectation(description: "echoed output")
        expectation.assertForOverFulfill = false
        var received = Data()
        let lock = NSLock()
        pty.onOutput = { data in
            lock.lock()
            received.append(data)
            let matched = received.count >= 2
            lock.unlock()
            if matched { expectation.fulfill() }
        }

        pty.write(Data("ok\n".utf8))
        await fulfillment(of: [expectation], timeout: 10)
        lock.lock()
        let echoed = String(data: received, encoding: .utf8)?.contains("ok") ?? false
        lock.unlock()
        XCTAssertTrue(echoed)

        pty.terminate()
        let exit = expectation(description: "exit reported")
        pty.onExit = { _ in exit.fulfill() }
        await fulfillment(of: [exit], timeout: 10)
        #else
        throw XCTSkip("LocalPty is only supported on macOS")
        #endif
    }
}
