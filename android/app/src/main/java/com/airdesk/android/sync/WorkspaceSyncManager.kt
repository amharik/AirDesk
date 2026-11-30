package com.airdesk.android.sync

import com.airdesk.android.core.CoreCutoverStore
import com.airdesk.android.core.CoreFeature
import com.airdesk.android.core.CoreFeaturePath
import com.airdesk.android.fabric.FabricConnection
import com.airdesk.android.pairing.KeyValueStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

class WorkspaceSyncManager(
    private val cutover: CoreCutoverStore,
    private val keyValueStore: KeyValueStore,
    private val scope: CoroutineScope,
) {
    private data class AttachedSession(
        val coordinator: WorkspaceSyncCoordinator,
        val transport: FabricSyncTransport,
        val collector: Job,
    )

    private val sessions = mutableMapOf<String, AttachedSession>()

    @Volatile
    var onReceive: ((workspaceId: String, result: WorkspaceSyncReceiveResult?) -> Unit)? = null

    fun selectionTelemetry(workspaceId: String): String {
        val selection = cutover.get(CoreFeature.SYNC)
        return "workspace=$workspaceId ${selection.telemetry}"
    }

    fun attach(
        workspaceId: String,
        key: ByteArray,
        senderDeviceId: String,
        hostEpoch: Long,
        connection: FabricConnection,
    ): WorkspaceSyncCoordinator? {
        val selection = cutover.get(CoreFeature.SYNC)
        if (selection.active != CoreFeaturePath.CORE) {
            return null
        }
        sessions[workspaceId]?.let { return it.coordinator }

        val transport = FabricSyncTransport(connection)
        val coordinator = WorkspaceSyncCoordinator(
            key = key,
            workspaceId = workspaceId,
            senderDeviceId = senderDeviceId,
            hostEpoch = hostEpoch,
            transport = transport,
            outbox = WorkspaceSyncOutbox(keyValueStore, workspaceId),
            runtime = WorkspaceSyncRuntime(CoreSnapshotBridge),
        )
        val collector = scope.launch {
            transport.incoming.collect { payload ->
                onReceive?.invoke(workspaceId, coordinator.receive(payload))
            }
        }
        sessions[workspaceId] = AttachedSession(coordinator, transport, collector)
        return coordinator
    }

    fun detach(workspaceId: String) {
        sessions.remove(workspaceId)?.collector?.cancel()
    }
}
