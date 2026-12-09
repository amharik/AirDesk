import Foundation

enum MacWanixTerminalStreamEvent: Equatable, Sendable {
    case output(sequence: UInt64, data: Data)
    case replayGap(oldestSequence: UInt64, nextSequence: UInt64)
    case unavailable
}

final class MacWanixTerminalStream: @unchecked Sendable {
    static let maximumChunkBytes = 32 * 1_024

    private struct Subscriber {
        let continuation: AsyncStream<MacWanixTerminalStreamEvent>.Continuation
    }

    private let lock = NSLock()
    private let maximumReplayBytes: Int
    private let maximumReplayChunks: Int
    private let maximumSubscriberPendingChunks: Int
    private var replay: [(sequence: UInt64, data: Data)] = []
    private var replayBytes = 0
    private var nextSequence: UInt64 = 1
    private var subscribers: [UUID: Subscriber] = [:]

    init(
        maximumReplayBytes: Int = 1 * 1_024 * 1_024,
        maximumReplayChunks: Int = 512,
        maximumSubscriberPendingChunks: Int = 64
    ) {
        self.maximumReplayBytes = max(1, maximumReplayBytes)
        self.maximumReplayChunks = max(1, maximumReplayChunks)
        self.maximumSubscriberPendingChunks = max(1, maximumSubscriberPendingChunks)
    }

    @discardableResult
    func publish(_ data: Data) -> UInt64? {
        guard !data.isEmpty, data.count <= Self.maximumChunkBytes else { return nil }

        lock.lock()
        guard nextSequence < UInt64.max else {
            lock.unlock()
            return nil
        }
        let sequence = nextSequence
        nextSequence += 1
        replay.append((sequence, data))
        replayBytes += data.count
        trimReplay()

        let event = MacWanixTerminalStreamEvent.output(sequence: sequence, data: data)
        var terminated: [AsyncStream<MacWanixTerminalStreamEvent>.Continuation] = []
        for (id, subscriber) in Array(subscribers) {
            switch subscriber.continuation.yield(event) {
            case .enqueued:
                continue
            case .dropped:
                let oldestSequence = replay.first?.sequence ?? nextSequence
                _ = subscriber.continuation.yield(.replayGap(
                    oldestSequence: oldestSequence,
                    nextSequence: nextSequence
                ))
            case .terminated:
                break
            @unknown default:
                break
            }
            subscribers.removeValue(forKey: id)
            terminated.append(subscriber.continuation)
        }
        lock.unlock()

        terminated.forEach { $0.finish() }
        return sequence
    }

    func events(after sequence: UInt64 = 0) -> AsyncStream<MacWanixTerminalStreamEvent> {
        let (stream, continuation) = AsyncStream<MacWanixTerminalStreamEvent>.makeStream(
            bufferingPolicy: .bufferingNewest(maximumSubscriberPendingChunks)
        )
        let id = UUID()
        continuation.onTermination = { [weak self] _ in
            Task { self?.removeSubscriber(id) }
        }

        lock.lock()
        let oldestSequence = replay.first?.sequence ?? nextSequence
        let latestSequence = nextSequence - 1
        let requestedNext = sequence == UInt64.max ? UInt64.max : sequence + 1
        if subscribers.count >= 8 {
            _ = continuation.yield(.unavailable)
            lock.unlock()
            continuation.finish()
            return stream
        }
        if requestedNext < oldestSequence || sequence > latestSequence {
            _ = continuation.yield(.replayGap(
                oldestSequence: oldestSequence,
                nextSequence: nextSequence
            ))
            lock.unlock()
            continuation.finish()
            return stream
        }
        var replayDropped = false
        var replayTerminated = false
        for chunk in replay where chunk.sequence > sequence {
            switch continuation.yield(.output(sequence: chunk.sequence, data: chunk.data)) {
            case .enqueued:
                continue
            case .dropped:
                replayDropped = true
            case .terminated:
                replayTerminated = true
            @unknown default:
                replayTerminated = true
            }
            break
        }
        if replayDropped || replayTerminated {
            if replayDropped {
                let oldestSequence = replay.first?.sequence ?? nextSequence
                _ = continuation.yield(.replayGap(
                    oldestSequence: oldestSequence,
                    nextSequence: nextSequence
                ))
            }
            lock.unlock()
            continuation.finish()
            return stream
        }
        subscribers[id] = Subscriber(continuation: continuation)
        lock.unlock()
        return stream
    }

    func reset() {
        lock.lock()
        let continuations = subscribers.values.map(\.continuation)
        subscribers.removeAll()
        replay.removeAll(keepingCapacity: true)
        replayBytes = 0
        nextSequence = 1
        lock.unlock()
        continuations.forEach { $0.finish() }
    }

    private func trimReplay() {
        while replayBytes > maximumReplayBytes || replay.count > maximumReplayChunks {
            guard let removed = replay.first else { break }
            replay.removeFirst()
            replayBytes = max(0, replayBytes - removed.data.count)
        }
    }

    private func removeSubscriber(_ id: UUID) {
        lock.lock()
        subscribers.removeValue(forKey: id)
        lock.unlock()
    }
}
