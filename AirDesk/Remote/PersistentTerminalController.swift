import Foundation

protocol PersistentTerminalAckStore: Sendable {
    func loadAcknowledgedSequence(sessionId: String) -> UInt64
    func saveAcknowledgedSequence(_ sequence: UInt64, sessionId: String)
}

struct UserDefaultsTerminalAckStore: PersistentTerminalAckStore {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    func loadAcknowledgedSequence(sessionId: String) -> UInt64 {
        guard defaults.object(forKey: Self.key(sessionId)) != nil else { return 0 }
        return UInt64(max(0, defaults.integer(forKey: Self.key(sessionId))))
    }

    func saveAcknowledgedSequence(_ sequence: UInt64, sessionId: String) {
        defaults.set(Int(clamping: sequence), forKey: Self.key(sessionId))
    }

    private static func key(_ sessionId: String) -> String {
        "airdesk.terminal.ack." + sessionId
    }
}

protocol PersistentTerminalTransport: TerminalFabricTransport {
    func connect() async throws
    func frames() -> AsyncStream<TerminalFabricFrame>
    func close() async
}

@MainActor
final class PersistentTerminalController: ObservableObject {
    enum State: Equatable {
        case idle
        case attaching(resumeFrom: UInt64)
        case attached
        case exited(code: Int32, message: String?)
        case failed(String)
    }

    private(set) var state: State = .idle
    var onEvent: ((RemoteTerminalEvent) -> Void)?
    var onReplayGap: (() -> Void)?
    var onFailure: ((String) -> Void)?

    private let session: PersistentTerminalSession
    private let transport: any PersistentTerminalTransport
    private let ackStore: any PersistentTerminalAckStore
    private var pumpTask: Task<Void, Never>?

    init(
        sessionId: String,
        clientId: String,
        leaseId: String,
        transport: any PersistentTerminalTransport,
        ackStore: any PersistentTerminalAckStore = UserDefaultsTerminalAckStore()
    ) {
        self.session = PersistentTerminalSession(
            sessionId: sessionId,
            clientId: clientId,
            leaseId: leaseId,
            transport: transport
        )
        self.transport = transport
        self.ackStore = ackStore
    }

    func resume() async throws {
        let resumeFrom = ackStore.loadAcknowledgedSequence(sessionId: session.sessionId)
        state = .attaching(resumeFrom: resumeFrom)
        try await transport.connect()
        pumpFrames()
        try await session.attach(after: resumeFrom)
    }

    func updateGrant(_ grantToken: String) async {
        await session.updateLeaseId(grantToken)
    }

    func write(_ data: Data) async throws {
        try await session.write(data)
    }

    func resize(columns: Int, rows: Int) async throws {
        try await session.resize(
            columns: UInt32(clamping: columns),
            rows: UInt32(clamping: rows)
        )
    }

    func stop() async {
        pumpTask?.cancel()
        pumpTask = nil
        try? await session.detach()
        await transport.close()
        state = .idle
    }

    var acknowledgedSequence: UInt64 {
        get async { await session.acknowledgedSequence }
    }

    var receivedSequence: UInt64 {
        get async { await session.receivedSequence }
    }

    var hasReplayGap: Bool {
        get async { await session.hasReplayGap }
    }

    private func pumpFrames() {
        pumpTask?.cancel()
        pumpTask = Task { [weak self] in
            guard let self else { return }
            for await frame in await self.transport.frames() {
                if Task.isCancelled { return }
                await self.handle(frame)
            }
        }
    }

    private func handle(_ frame: TerminalFabricFrame) async {
        do {
            let events = try await session.receive(frame)
            deliver(events)
            if frame.frameType == .data {
                do {
                    try await session.acknowledge(frame.sequence)
                    await persistAcknowledgement()
                } catch let error as TerminalHandoffError where error == .replayGap {
                    onReplayGap?()
                }
            }
        } catch {
            let message = (error as? LocalizedError)?.errorDescription ?? String(describing: error)
            state = .failed(message)
            onFailure?(message)
        }
    }

    private func persistAcknowledgement() async {
        ackStore.saveAcknowledgedSequence(
            await session.acknowledgedSequence,
            sessionId: session.sessionId
        )
    }

    private func deliver(_ events: [PersistentTerminalEvent]) {
        for event in events {
            switch event {
            case .attached(_, let truncated):
                state = .attached
                if truncated { onReplayGap?() }
                onEvent?(.ready)
            case .data(let data, _):
                onEvent?(.data(data))
            case .command:
                break
            case .detached:
                state = .idle
            case .exit(let code, let message):
                state = .exited(code: code, message: message)
                onEvent?(.exit(message))
            case .error(let message):
                onFailure?(message)
            }
        }
    }
}
