package com.airdesk.android.sync

import com.airdesk.android.pairing.KeyValueStore
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

@Serializable
data class WorkspaceSyncOutboxState(
    val nextOutboundSeq: Long = 1,
    val pending: List<SyncEnvelope> = emptyList(),
    val lastReceivedSeqBySender: Map<String, Long> = emptyMap(),
)

class WorkspaceSyncOutbox(
    private val store: KeyValueStore,
    private val workspaceId: String,
) {
    private val storageKey = "sync.outbox.$workspaceId"
    private val json = Json {
        ignoreUnknownKeys = true
    }

    var state: WorkspaceSyncOutboxState = load(); private set

    fun allocateSeq(): Long {
        val seq = state.nextOutboundSeq
        state = state.copy(nextOutboundSeq = seq + 1)
        persist()
        return seq
    }

    fun enqueue(envelope: SyncEnvelope) {
        state = state.copy(pending = state.pending + envelope)
        persist()
    }

    fun popSent(): SyncEnvelope? {
        val first = state.pending.firstOrNull() ?: return null
        state = state.copy(pending = state.pending.drop(1))
        persist()
        return first
    }

    fun lastReceivedSeq(senderDeviceId: String): Long? = state.lastReceivedSeqBySender[senderDeviceId]

    fun recordReceived(senderDeviceId: String, syncSeq: Long) {
        val current = state.lastReceivedSeqBySender[senderDeviceId]
        if (current != null && syncSeq <= current) return
        state = state.copy(lastReceivedSeqBySender = state.lastReceivedSeqBySender + (senderDeviceId to syncSeq))
        persist()
    }

    private fun persist() {
        store.putString(storageKey, json.encodeToString(WorkspaceSyncOutboxState.serializer(), state))
    }

    private fun load(): WorkspaceSyncOutboxState = store.getString(storageKey)?.let { stored ->
        try {
            json.decodeFromString(WorkspaceSyncOutboxState.serializer(), stored)
        } catch (error: Exception) {
            WorkspaceSyncOutboxState()
        }
    } ?: WorkspaceSyncOutboxState()
}
