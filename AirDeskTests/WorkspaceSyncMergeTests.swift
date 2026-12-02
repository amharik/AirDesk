import XCTest
@testable import AirDesk

final class WorkspaceSyncMergeTests: XCTestCase {
    func testSnapshotMergeCombinesFieldsAndKeepsLocalOnConflict() throws {
        var local = makeSnapshot(fields: [
            "metadata.name": lww("local", revision: 1, deviceId: "a"),
            "layout.focusOrder": .array([.string("window-a")])
        ])
        local.workspaceSeq = 4
        local.revision = 4
        var remote = makeSnapshot(fields: [
            "metadata.name": lww("remote", revision: 2, deviceId: "b"),
            "preferences": lww("dark", revision: 1, deviceId: "b")
        ])
        remote.workspaceSeq = 7
        remote.revision = 7

        let merged = try WorkspaceSyncMerge.mergeSnapshots(local: local, remote: remote)
        XCTAssertEqual(merged.status, .applied)
        XCTAssertEqual(merged.snapshot.workspaceSeq, 8)
        XCTAssertEqual(merged.snapshot.revision, 8)
        XCTAssertEqual(merged.snapshot.fields["metadata.name"], lww("remote", revision: 2, deviceId: "b"))
        XCTAssertEqual(merged.snapshot.fields["layout.focusOrder"], .array([.string("window-a")]))
        XCTAssertEqual(merged.snapshot.fields["preferences"], lww("dark", revision: 1, deviceId: "b"))

        var conflicting = makeSnapshot(fields: ["settings": .string("local")])
        conflicting.workspaceSeq = 1
        var remoteConflict = makeSnapshot(fields: ["settings": .string("remote")])
        remoteConflict.workspaceSeq = 2
        let conflict = try WorkspaceSyncMerge.mergeSnapshots(local: conflicting, remote: remoteConflict)
        XCTAssertEqual(conflict.status, .conflict)
        XCTAssertEqual(conflict.snapshot.fields["settings"], .string("local"))
    }

    func testSnapshotAndPatchCodableRoundTrip() throws {
        let snapshot = makeSnapshot(fields: ["metadata.name": lww("desk", revision: 3, deviceId: "device")])
        let patch = makePatch(fields: [
            field("events", .string("event"), revision: 4, appendId: "event-1")
        ], revision: 4)

        let encodedSnapshot = try JSONEncoder().encode(snapshot)
        let decodedSnapshot = try JSONDecoder().decode(WorkspaceSyncSnapshot.self, from: encodedSnapshot)
        XCTAssertEqual(decodedSnapshot, snapshot)

        let encodedPatch = try JSONEncoder().encode(patch)
        let decodedPatch = try JSONDecoder().decode(WorkspaceSyncPatch.self, from: encodedPatch)
        XCTAssertEqual(decodedPatch, patch)
    }

    private func makeSnapshot(fields: [String: WorkspaceSyncJSONValue]) -> WorkspaceSyncSnapshot {
        WorkspaceSyncSnapshot(
            workspaceId: "ws-1",
            hostEpoch: 3,
            workspaceSeq: 0,
            revision: 1,
            fields: fields,
            metadata: [
                WorkspaceFieldMetadata(path: "metadata.name", merge: .lww, sinceSchemaVersion: 1),
                WorkspaceFieldMetadata(path: "layout.focusOrder", merge: .lww, sinceSchemaVersion: 1),
                WorkspaceFieldMetadata(path: "preferences", merge: .lww, sinceSchemaVersion: 1),
                WorkspaceFieldMetadata(path: "events", merge: .appendLog, sinceSchemaVersion: 1),
                WorkspaceFieldMetadata(path: "settings", merge: .manual, sinceSchemaVersion: 1)
            ]
        )
    }

    private func makePatch(
        fields: [WorkspaceSyncFieldPatch],
        revision: UInt64 = 2,
        baseWorkspaceSeq: UInt64 = 0
    ) -> WorkspaceSyncPatch {
        WorkspaceSyncPatch(
            workspaceId: "ws-1",
            senderDeviceId: "device-b",
            hostEpoch: 3,
            baseWorkspaceSeq: baseWorkspaceSeq,
            revision: revision,
            fields: fields
        )
    }

    private func field(
        _ path: String,
        _ value: WorkspaceSyncJSONValue,
        revision: UInt64,
        appendId: String? = nil
    ) -> WorkspaceSyncFieldPatch {
        WorkspaceSyncFieldPatch(
            path: path,
            value: value,
            revision: revision,
            deviceId: "device-b",
            appendId: appendId
        )
    }

    private func lww(
        _ value: String,
        revision: UInt64,
        deviceId: String
    ) -> WorkspaceSyncJSONValue {
        WorkspaceSyncLWWValue(value: .string(value), revision: revision, deviceId: deviceId).json
    }
}
