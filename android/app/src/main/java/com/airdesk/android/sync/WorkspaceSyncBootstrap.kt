package com.airdesk.android.sync

import com.airdesk.android.fabric.FabricConnection

class WorkspaceSyncBootstrap(
    private val manager: WorkspaceSyncManager,
    private val keyStore: WorkspaceSyncKeyStore,
) {
    fun storePairingSyncKey(transportSecret: ByteArray): ByteArray {
        val key = SyncEnvelopeCodec.derivePairingWorkspaceSyncKeyBytes(transportSecret)
        keyStore.save(key)
        return key
    }

    var onReceive: ((workspaceId: String, result: WorkspaceSyncReceiveResult?) -> Unit)?
        get() = manager.onReceive
        set(value) {
            manager.onReceive = value
        }

    fun hasPairingSyncKey(): Boolean = keyStore.load() != null

    fun attach(
        senderDeviceId: String,
        hostEpoch: Long,
        connection: FabricConnection,
        workspaceId: String = DEFAULT_WORKSPACE_ID,
    ): WorkspaceSyncCoordinator? {
        val key = keyStore.load() ?: return null
        return manager.attach(
            workspaceId = workspaceId,
            key = key,
            senderDeviceId = senderDeviceId,
            hostEpoch = hostEpoch,
            connection = connection,
        )
    }

    fun detach(workspaceId: String = DEFAULT_WORKSPACE_ID) {
        manager.detach(workspaceId)
    }

    companion object {
        const val DEFAULT_WORKSPACE_ID = "pairing-workspace"
    }
}
