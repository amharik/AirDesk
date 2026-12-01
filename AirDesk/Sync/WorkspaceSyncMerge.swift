import AirDeskCore
import Foundation

indirect enum WorkspaceSyncJSONValue: Codable, Equatable, Sendable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([WorkspaceSyncJSONValue])
    case object([String: WorkspaceSyncJSONValue])

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([WorkspaceSyncJSONValue].self) {
            self = .array(value)
        } else if let value = try? container.decode([String: WorkspaceSyncJSONValue].self) {
            self = .object(value)
        } else {
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "Unsupported workspace sync JSON value."
            )
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null:
            try container.encodeNil()
        case .bool(let value):
            try container.encode(value)
        case .number(let value):
            try container.encode(value)
        case .string(let value):
            try container.encode(value)
        case .array(let value):
            try container.encode(value)
        case .object(let value):
            try container.encode(value)
        }
    }

    var objectValue: [String: WorkspaceSyncJSONValue]? {
        guard case .object(let value) = self else { return nil }
        return value
    }

    var arrayValue: [WorkspaceSyncJSONValue]? {
        guard case .array(let value) = self else { return nil }
        return value
    }

    var stringValue: String? {
        guard case .string(let value) = self else { return nil }
        return value
    }

    var uint64Value: UInt64? {
        guard case .number(let value) = self,
              value >= 0,
              value.rounded() == value,
              value <= Double(UInt64.max) else {
            return nil
        }
        return UInt64(value)
    }

    var canonicalString: String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        guard let data = try? encoder.encode(self) else { return "" }
        return String(decoding: data, as: UTF8.self)
    }
}

struct WorkspaceSyncLWWValue: Codable, Equatable, Sendable {
    var value: WorkspaceSyncJSONValue
    var revision: UInt64
    var deviceId: String

    init(value: WorkspaceSyncJSONValue, revision: UInt64, deviceId: String) {
        self.value = value
        self.revision = revision
        self.deviceId = deviceId
    }

    init?(json: WorkspaceSyncJSONValue) {
        guard let object = json.objectValue,
              let value = object["value"],
              let revision = object["revision"]?.uint64Value,
              let deviceId = object["deviceId"]?.stringValue else {
            return nil
        }
        self.init(value: value, revision: revision, deviceId: deviceId)
    }

    var json: WorkspaceSyncJSONValue {
        .object([
            "value": value,
            "revision": .number(Double(revision)),
            "deviceId": .string(deviceId)
        ])
    }
}

struct WorkspaceSyncAppendEntry: Codable, Equatable, Sendable {
    var id: String
    var value: WorkspaceSyncJSONValue
    var revision: UInt64?

    init(id: String, value: WorkspaceSyncJSONValue, revision: UInt64? = nil) {
        self.id = id
        self.value = value
        self.revision = revision
    }

    init?(json: WorkspaceSyncJSONValue) {
        guard let object = json.objectValue,
              let id = object["id"]?.stringValue,
              let value = object["value"] else {
            return nil
        }
        self.init(id: id, value: value, revision: object["revision"]?.uint64Value)
    }

    var json: WorkspaceSyncJSONValue {
        var object: [String: WorkspaceSyncJSONValue] = [
            "id": .string(id),
            "value": value
        ]
        if let revision {
            object["revision"] = .number(Double(revision))
        }
        return .object(object)
    }
}

enum WorkspaceSyncConflictReason: String, Codable, Sendable {
    case manualMerge = "manual-merge"
    case unclassifiedField = "unclassified-field"
    case ambiguousLWW = "ambiguous-lww"
    case appendLogDuplicateConflict = "append-log-duplicate-conflict"
    case invalidValue = "invalid-value"
}

struct WorkspaceSyncFieldConflict: Codable, Equatable, Sendable {
    var path: String
    var merge: WorkspaceMergeClass
    var reason: WorkspaceSyncConflictReason
    var local: WorkspaceSyncJSONValue?
    var remote: WorkspaceSyncJSONValue?
}

enum WorkspaceSyncMergeStatus: String, Codable, Sendable {
    case merged
    case unchanged
    case conflict
}

enum WorkspaceSyncWinner: String, Codable, Sendable {
    case local
    case remote
}

struct WorkspaceSyncFieldResult: Codable, Equatable, Sendable {
    var path: String
    var merge: WorkspaceMergeClass
    var status: WorkspaceSyncMergeStatus
    var changed: Bool
    var value: WorkspaceSyncJSONValue? = nil
    var winner: WorkspaceSyncWinner? = nil
    var conflicts: [WorkspaceSyncFieldConflict] = []
}

enum WorkspaceSyncLWWWinner: String, Sendable {
    case local
    case remote
    case equal
    case conflict
}

struct WorkspaceSyncLWWResult: Sendable {
    var winner: WorkspaceSyncLWWWinner
    var value: WorkspaceSyncLWWValue? = nil
    var conflict: WorkspaceSyncFieldConflict? = nil
}

struct WorkspaceSyncAppendLogResult: Sendable {
    var entries: [WorkspaceSyncAppendEntry]
    var added: Int
    var duplicates: [String]
    var conflicts: [WorkspaceSyncFieldConflict]
}

struct WorkspaceSyncSnapshot: Codable, Equatable, Sendable {
    var workspaceId: String
    var hostEpoch: UInt64
    var workspaceSeq: UInt64
    var revision: UInt64
    var fields: [String: WorkspaceSyncJSONValue]
    var metadata: [WorkspaceFieldMetadata]
}

struct WorkspaceSyncFieldPatch: Codable, Equatable, Sendable {
    var path: String
    var value: WorkspaceSyncJSONValue
    var revision: UInt64
    var deviceId: String
    var appendId: String?
}

struct WorkspaceSyncPatch: Codable, Equatable, Sendable {
    var workspaceId: String
    var senderDeviceId: String
    var hostEpoch: UInt64
    var baseWorkspaceSeq: UInt64
    var revision: UInt64
    var fields: [WorkspaceSyncFieldPatch]
}

enum WorkspaceSyncRejectReason: String, Codable, Sendable {
    case workspaceMismatch = "workspace-mismatch"
    case staleEpoch = "stale-epoch"
    case futureEpoch = "future-epoch"
    case staleSeq = "stale-seq"
    case futureSeq = "future-seq"
    case staleRevision = "stale-revision"
    case invalidPatch = "invalid-patch"
    case interrupted
}

enum WorkspaceSyncApplyStatus: String, Codable, Sendable {
    case applied
    case unchanged
    case conflict
    case rejected
}

struct WorkspaceSyncApplyResult: Codable, Sendable {
    var status: WorkspaceSyncApplyStatus
    var snapshot: WorkspaceSyncSnapshot
    var fieldResults: [WorkspaceSyncFieldResult]
    var conflicts: [WorkspaceSyncFieldConflict]
    var reason: WorkspaceSyncRejectReason? = nil

    var isAccepted: Bool {
        status == .applied || status == .unchanged
    }
}

enum WorkspaceSyncMerge {
    static func mergeSnapshots(
        local: WorkspaceSyncSnapshot,
        remote: WorkspaceSyncSnapshot
    ) throws -> WorkspaceSyncApplyResult {
        try WorkspaceSyncCoreMerge.mergeSnapshots(local: local, remote: remote)
    }
}

enum WorkspaceSyncCoreMerge {
    static func mergeSnapshots(
        local: WorkspaceSyncSnapshot,
        remote: WorkspaceSyncSnapshot
    ) throws -> WorkspaceSyncApplyResult {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let localJSON = String(decoding: try encoder.encode(local), as: UTF8.self)
        let remoteJSON = String(decoding: try encoder.encode(remote), as: UTF8.self)
        let resultJSON = try coreSyncMergeSnapshots(localJson: localJSON, remoteJson: remoteJSON)
        return try JSONDecoder().decode(
            WorkspaceSyncApplyResult.self,
            from: Data(resultJSON.utf8)
        )
    }
}
