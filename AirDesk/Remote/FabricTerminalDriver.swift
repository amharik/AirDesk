import Foundation

struct FabricTerminalDescriptor: Equatable, Sendable {
    var sessionId: String
    var clientId: String
    var leaseId: String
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

    private(set) var state: PersistentTerminalController.State = .idle

    var isRunning: Bool {
        if case .attached = state { return true }
        return false
    }

    private let transport: any PersistentTerminalTransport
    private let ackStore: any PersistentTerminalAckStore
    private var controller: PersistentTerminalController?

    init(
        transport: any PersistentTerminalTransport,
        ackStore: any PersistentTerminalAckStore = UserDefaultsTerminalAckStore()
    ) {
        self.transport = transport
        self.ackStore = ackStore
    }

    func start(configuration: SSHPTYConfiguration?) async throws {
        guard let descriptor else {
            throw FabricTerminalDriverError.descriptorMissing
        }
        stop()

        let controller = PersistentTerminalController(
            sessionId: descriptor.sessionId,
            clientId: descriptor.clientId,
            leaseId: descriptor.leaseId,
            transport: transport,
            ackStore: ackStore
        )
        controller.onEvent = { [weak self] event in
            self?.onEvent?(event)
        }
        controller.onReplayGap = { [weak self] in
            self?.onReplayGap?()
        }
        controller.onFailure = { [weak self] message in
            self?.onFailure?(message)
        }
        self.controller = controller
        do {
            try await controller.resume()
        } catch {
            self.controller = nil
            state = .failed(error.localizedDescription)
            throw error
        }
    }

    func write(_ data: Data) {
        guard let controller, isRunning, !data.isEmpty else { return }
        Task { [weak self] in
            do {
                try await controller.write(data)
            } catch {
                self?.handleFailure(error)
            }
        }
    }

    func resize(columns: Int, rows: Int) {
        guard let controller, isRunning else { return }
        Task { [weak self] in
            do {
                try await controller.resize(columns: columns, rows: rows)
            } catch {
                self?.handleFailure(error)
            }
        }
    }

    func stop() {
        guard let controller else { return }
        self.controller = nil
        Task {
            await controller.stop()
        }
    }

    private func handleFailure(_ error: Error) {
        let message = (error as? LocalizedError)?.errorDescription ?? String(describing: error)
        state = .failed(message)
        onFailure?(message)
    }
}
