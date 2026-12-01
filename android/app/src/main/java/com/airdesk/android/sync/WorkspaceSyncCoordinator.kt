package com.airdesk.android.sync

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

data class WorkspaceSyncReceiveResult(
    val envelope: SyncEnvelope,
    val plaintextUtf8: String,
    val mergedSnapshotJson: String?,
)

class WorkspaceSyncCoordinator(
    private val key: ByteArray,
    private val workspaceId: String,
    private val senderDeviceId: String,
    private val hostEpoch: Long,
    private val transport: SyncTransport,
    private val outbox: WorkspaceSyncOutbox,
    private val runtime: WorkspaceSyncRuntime?,
) {
    private val json = Json {
        ignoreUnknownKeys = true
    }

    var revokedSenderDeviceIds: Set<String> = emptySet()
    var localSnapshotJson: String = "{}"

    fun publishLocalSnapshot(nonce: ByteArray? = null): SyncEnvelope {
        val syncSeq = outbox.allocateSeq()
        val envelope = SyncEnvelopeCodec.encrypt(
            key = key,
            workspaceId = workspaceId,
            senderDeviceId = senderDeviceId,
            hostEpoch = hostEpoch,
            syncSeq = syncSeq,
            plaintext = localSnapshotJson.encodeToByteArray(),
            nonce = nonce,
        )
        outbox.enqueue(envelope)
        return envelope
    }

    suspend fun flushPending(): Int {
        var sent = 0
        while (true) {
            val envelope = outbox.state.pending.firstOrNull() ?: break
            val payload = SyncEnvelopeCodec.encodeJson(envelope).encodeToByteArray()
            if (!transport.send(payload)) break
            outbox.popSent()
            sent += 1
        }
        return sent
    }

    suspend fun receive(payload: ByteArray): WorkspaceSyncReceiveResult? {
        val envelope = try {
            SyncEnvelopeCodec.decodeJson(payload.decodeToString())
        } catch (error: Exception) {
            return null
        }
        val decrypted = try {
            SyncEnvelopeCodec.decrypt(
                key = key,
                envelope = envelope,
                expected = SyncEnvelopeExpectations(
                    workspaceId = workspaceId,
                    hostEpoch = hostEpoch,
                    revokedSenderDeviceIds = revokedSenderDeviceIds,
                    lastSyncSeq = outbox.lastReceivedSeq(envelope.senderDeviceId),
                ),
            )
        } catch (error: Exception) {
            return null
        }
        outbox.recordReceived(envelope.senderDeviceId, envelope.syncSeq)
        val plaintextUtf8 = decrypted.plaintext.decodeToString()
        val merged = runtime?.mergeSnapshots(localSnapshotJson, plaintextUtf8)
        if (merged != null) {
            extractSnapshotJson(merged)?.let { localSnapshotJson = it }
        }
        return WorkspaceSyncReceiveResult(
            envelope = envelope,
            plaintextUtf8 = plaintextUtf8,
            mergedSnapshotJson = merged,
        )
    }

    private fun extractSnapshotJson(mergedJson: String): String? = try {
        val snapshot = json.parseToJsonElement(mergedJson).jsonObject["snapshot"] ?: return null
        json.encodeToString(kotlinx.serialization.json.JsonElement.serializer(), snapshot)
    } catch (error: Exception) {
        null
    }
}
