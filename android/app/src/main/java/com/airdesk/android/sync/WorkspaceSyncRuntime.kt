package com.airdesk.android.sync

import com.airdesk.core.coreSyncMergeSnapshots

interface WorkspaceSyncCoreBridge {
    fun mergeSnapshots(localJson: String, remoteJson: String): String
}

object CoreSnapshotBridge : WorkspaceSyncCoreBridge {
    override fun mergeSnapshots(localJson: String, remoteJson: String): String =
        coreSyncMergeSnapshots(localJson, remoteJson)
}

class WorkspaceSyncRuntime(
    private val core: WorkspaceSyncCoreBridge?,
) {
    fun mergeSnapshots(localJson: String, remoteJson: String): String? {
        val bridge = core ?: return null
        return try {
            bridge.mergeSnapshots(localJson, remoteJson)
        } catch (error: Exception) {
            null
        }
    }
}
