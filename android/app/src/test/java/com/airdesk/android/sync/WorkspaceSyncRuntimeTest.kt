package com.airdesk.android.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WorkspaceSyncRuntimeTest {
    private class FakeBridge(
        private val result: String? = null,
        private val error: Exception? = null,
    ) : WorkspaceSyncCoreBridge {
        val calls = mutableListOf<Pair<String, String>>()

        override fun mergeSnapshots(localJson: String, remoteJson: String): String {
            calls += localJson to remoteJson
            error?.let { throw it }
            return requireNotNull(result)
        }
    }

    @Test
    fun mergesThroughTheCoreBridge() {
        val mergedJson =
            """{"status":"applied","snapshot":{},"fieldResults":[],"conflicts":[]}"""
        val bridge = FakeBridge(result = mergedJson)
        val runtime = WorkspaceSyncRuntime(bridge)

        val merged = runtime.mergeSnapshots("""{"workspaceId":"ws-1"}""", """{"workspaceId":"ws-1"}""")

        assertEquals(1, bridge.calls.size)
        assertEquals("""{"workspaceId":"ws-1"}""", bridge.calls.single().first)
        assertEquals(mergedJson, merged)
    }

    @Test
    fun returnsNullWithoutACoreBridge() {
        assertNull(WorkspaceSyncRuntime(null).mergeSnapshots("{}", "{}"))
    }

    @Test
    fun returnsNullWhenTheCoreBridgeRejectsThePayload() {
        val runtime = WorkspaceSyncRuntime(FakeBridge(error = IllegalStateException("invalid sync input")))

        assertNull(runtime.mergeSnapshots("{", "{}"))
    }
}
