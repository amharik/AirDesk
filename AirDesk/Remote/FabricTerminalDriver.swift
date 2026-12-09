import Foundation

struct FabricTerminalDescriptor: Equatable, Sendable {
    var sessionId: String
    var clientId: String
    var leaseId: String
    var grantExpiresAt: Date? = nil
    var route: TerminalRouteDescriptor? = nil
}

enum FabricTerminalDriverError: LocalizedError {
    case descriptorMissing

    var errorDescription: String? {
        switch self {
        case .descriptorMissing:
            return "The persistent terminal has no session descriptor."
        }
    }
}

@MainActor
final class FabricTerminalDriver: RemoteTerminalDriving {
    var onEvent: ((RemoteTerminalEvent) -> Void)?
    var onReplayGap: (() -> Void)?
    var onFailure: ((String) -> Void)?
    var descriptor: FabricTerminalDescriptor?
    var grantRefresher: (() async throws -> TerminalGrantResponse)?

    private(set) var state: PersistentTerminalController.State = .idle

    var isRunning: Bool {
        guard let controller else { return false }
        switch controller.state {
        case .attaching, .attached:
            return true
        case .idle, .exited, .failed:
            return false
        }
    }

    private let transport: any PersistentTerminalTransport
    private let ackStore: any PersistentTerminalAckStore
    private var controller: PersistentTerminalController?
    private var grantRefreshTask: Task<Void, Never>?

    init(
        transport: any PersistentTerminalTransport,
        ackStore: any PersistentTerminalAckStore = UserDefaultsTerminalAckStore()
    ) {
        self.transport = transport
        self.ackStore = ackStore
    }

    func start(configuration: SSHPTYConfiguration?) async throws {
        guard descriptor != nil else {
            throw FabricTerminalDriverError.descriptorMissing
        }
        stop()
        try await refreshGrantIfNeeded()
        guard let descriptor else {
            throw FabricTerminalDriverError.descriptorMissing
        }

        let controller = PersistentTerminalController(
            sessionId: descriptor.sessionId,
            clientId: descriptor.clientId,
            leaseId: descriptor.leaseId,
            transport: transport,
            ackStore: ackStore
        )
        controller.onEvent = { [weak self] event in
            guard let self else { return }
            switch event {
            case .ready:
                self.state = .attached
            case .exit(let message):
                self.state = .exited(code: 0, message: message)
            case .data:
                break
            }
            self.onEvent?(event)
        }
        controller.onReplayGap = { [weak self] in
            self?.onReplayGap?()
        }
        controller.onFailure = { [weak self] message in
            guard let self else { return }
            self.grantRefreshTask?.cancel()
            self.grantRefreshTask = nil
            self.state = .failed(message)
            self.onFailure?(message)
        }
        self.controller = controller
        do {
            try await controller.resume()
            scheduleGrantRefresh()
        } catch {
            self.controller = nil
            state = .failed(error.localizedDescription)
            throw error
        }
    }

    func write(_ data: Data) {
        guard let controller, isRunning, !data.isEmpty else { return }
        Task { [weak self] in
            guard let self else { return }
            do {
                try await self.refreshGrantIfNeeded()
                try await controller.write(data)
            } catch {
                self.handleFailure(error)
            }
        }
    }

    func resize(columns: Int, rows: Int) {
        guard let controller, isRunning else { return }
        Task { [weak self] in
            guard let self else { return }
            do {
                try await self.refreshGrantIfNeeded()
                try await controller.resize(columns: columns, rows: rows)
            } catch {
                self.handleFailure(error)
            }
        }
    }

    func stop() {
        grantRefreshTask?.cancel()
        grantRefreshTask = nil
        guard let controller else { return }
        self.controller = nil
        Task {
            await controller.stop()
        }
    }

    private func refreshGrantIfNeeded() async throws {
        guard var descriptor,
              let expiresAt = descriptor.grantExpiresAt,
              expiresAt.timeIntervalSinceNow <= 25 else { return }
        guard let grantRefresher else {
            throw TerminalGrantExchangeError.timedOut
        }
        let refreshed = try await grantRefresher()
        guard refreshed.route == descriptor.route,
              refreshed.grantToken.hasPrefix("cose1."),
              refreshed.expiresAtEpochMilliseconds > UInt64(max(0, Date().timeIntervalSince1970 * 1_000)) + 5_000 else {
            throw TerminalGrantExchangeError.invalidMessage
        }
        descriptor.leaseId = refreshed.grantToken
        descriptor.grantExpiresAt = Date(
            timeIntervalSince1970: Double(refreshed.expiresAtEpochMilliseconds) / 1_000
        )
        self.descriptor = descriptor
        if let controller {
            await controller.updateGrant(refreshed.grantToken)
        }
        scheduleGrantRefresh()
    }

    private func scheduleGrantRefresh() {
        grantRefreshTask?.cancel()
        grantRefreshTask = nil
        guard let expiresAt = descriptor?.grantExpiresAt,
              grantRefresher != nil,
              controller != nil else { return }
        let delay = max(0.1, expiresAt.timeIntervalSinceNow - 25)
        grantRefreshTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            guard !Task.isCancelled, let self else { return }
            do {
                try await self.refreshGrantIfNeeded()
            } catch {
                self.handleFailure(error)
            }
        }
    }

    private func handleFailure(_ error: Error) {
        grantRefreshTask?.cancel()
        grantRefreshTask = nil
        let controller = self.controller
        self.controller = nil
        let message = (error as? LocalizedError)?.errorDescription ?? String(describing: error)
        state = .failed(message)
        if let controller {
            Task { await controller.stop() }
        }
        onFailure?(message)
        onEvent?(.exit(message))
    }
}
