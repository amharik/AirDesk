import Foundation

struct TrustedPeerReconnectCredential: Codable, Equatable {
    let endpointId: String
    let ticket: String
}

protocol TrustedPeerReconnectSecretStorage {
    func load(deviceId: String) throws -> Data?
    func save(_ data: Data, deviceId: String) throws
    func delete(deviceId: String)
}

struct KeychainTrustedPeerReconnectSecretStorage: TrustedPeerReconnectSecretStorage {
    private let service: String

    init(service: String = "com.airdesk.ios.fabric.trusted-peer") {
        self.service = service
    }

    func load(deviceId: String) throws -> Data? {
        try SecureStorage.load(service: service, account: deviceId)
    }

    func save(_ data: Data, deviceId: String) throws {
        try SecureStorage.save(data, service: service, account: deviceId)
    }

    func delete(deviceId: String) {
        SecureStorage.delete(service: service, account: deviceId)
    }
}

final class TrustedPeerReconnectStore {
    enum StoreError: LocalizedError, Equatable {
        case invalidDeviceId
        case invalidEndpointId
        case invalidTicket
        case endpointMismatch
        case corruptedCredential

        var errorDescription: String? {
            switch self {
            case .invalidDeviceId: return "The trusted peer device ID is invalid."
            case .invalidEndpointId: return "The trusted peer endpoint ID is invalid."
            case .invalidTicket: return "The trusted peer ticket is invalid."
            case .endpointMismatch: return "The saved endpoint does not match the trusted peer record."
            case .corruptedCredential: return "The saved trusted-peer reconnect credential is corrupted."
            }
        }
    }

    private let storage: TrustedPeerReconnectSecretStorage
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init(storage: TrustedPeerReconnectSecretStorage = KeychainTrustedPeerReconnectSecretStorage()) {
        self.storage = storage
    }

    func save(ticket: String, deviceId: String, endpointId: String) throws {
        guard (1...256).contains(deviceId.count),
              deviceId == deviceId.trimmingCharacters(in: .whitespacesAndNewlines) else {
            throw StoreError.invalidDeviceId
        }
        guard (1...256).contains(endpointId.count),
              endpointId == endpointId.trimmingCharacters(in: .whitespacesAndNewlines) else {
            throw StoreError.invalidEndpointId
        }
        let normalizedTicket = ticket.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (1...2048).contains(normalizedTicket.count) else {
            throw StoreError.invalidTicket
        }
        let data = try encoder.encode(TrustedPeerReconnectCredential(
            endpointId: endpointId,
            ticket: normalizedTicket
        ))
        try storage.save(data, deviceId: deviceId)
    }

    func ticket(deviceId: String, expectedEndpointId: String) throws -> String? {
        guard let data = try storage.load(deviceId: deviceId) else { return nil }
        let credential: TrustedPeerReconnectCredential
        do {
            credential = try decoder.decode(TrustedPeerReconnectCredential.self, from: data)
        } catch {
            throw StoreError.corruptedCredential
        }
        guard credential.endpointId == expectedEndpointId else {
            throw StoreError.endpointMismatch
        }
        guard (1...2048).contains(credential.ticket.count) else {
            throw StoreError.corruptedCredential
        }
        return credential.ticket
    }

    func remove(deviceId: String) {
        storage.delete(deviceId: deviceId)
    }
}
