package com.airdesk.android.sync

import com.airdesk.android.pairing.KeyValueStore
import java.util.Base64

class WorkspaceSyncKeyStore(
    private val keyValueStore: KeyValueStore,
) {
    fun save(key: ByteArray) {
        SyncEnvelopeCodec.requireKey(key)
        keyValueStore.putString(KEY, Base64.getEncoder().encodeToString(key))
    }

    fun load(): ByteArray? {
        val stored = keyValueStore.getString(KEY) ?: return null
        return runCatching { Base64.getDecoder().decode(stored) }
            .getOrNull()
            ?.takeIf { runCatching { SyncEnvelopeCodec.requireKey(it) }.isSuccess }
    }

    fun clear() {
        keyValueStore.putString(KEY, "")
    }

    companion object {
        const val KEY = "airdesk.sync.pairing-key"
    }
}
