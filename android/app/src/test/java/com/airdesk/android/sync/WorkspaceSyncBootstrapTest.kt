package com.airdesk.android.sync

import com.airdesk.android.core.CoreCutoverAvailability
import com.airdesk.android.core.CoreCutoverStore
import com.airdesk.android.fabric.FabricConnection
import com.airdesk.android.fabric.FabricIncoming
import com.airdesk.android.fabric.FabricTransportConnectionDiagnostics
import com.airdesk.android.fabric.IrohFabricChannel
import com.airdesk.android.pairing.KeyValueStore
import java.util.Base64
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class WorkspaceSyncBootstrapTest {
    private class FakeKeyValueStore : KeyValueStore {
        val values = mutableMapOf<String, String>()

        override fun getString(key: String): String? = values[key]

        override fun putString(key: String, value: String) {
            values[key] = value
        }
    }

    private class FakeFabricConnection : FabricConnection {
        override val remoteEndpointId = "remote"
        override val incoming: Flow<FabricIncoming> = flow {}

        override suspend fun sendReliable(channel: IrohFabricChannel, payload: ByteArray) {}

        override suspend fun sendMovement(payload: ByteArray) {}

        override fun diagnostics() = FabricTransportConnectionDiagnostics(
            remoteEndpointId = remoteEndpointId,
            paths = emptyList(),
        )

        override fun close() {}
    }

    private class LiveFabricConnection : FabricConnection {
        val incomingFlow = MutableSharedFlow<FabricIncoming>(extraBufferCapacity = 8)

        override val remoteEndpointId = "remote"
        override val incoming: Flow<FabricIncoming> = incomingFlow

        override suspend fun sendReliable(channel: IrohFabricChannel, payload: ByteArray) {}

        override suspend fun sendMovement(payload: ByteArray) {}

        override fun diagnostics() = FabricTransportConnectionDiagnostics(
            remoteEndpointId = remoteEndpointId,
            paths = emptyList(),
        )

        override fun close() {}
    }

    private fun bootstrap(keyValueStore: KeyValueStore = FakeKeyValueStore()): WorkspaceSyncBootstrap {
        val manager = WorkspaceSyncManager(
            CoreCutoverStore(keyValueStore, CoreCutoverAvailability(sync = true)),
            keyValueStore,
            CoroutineScope(Dispatchers.Unconfined),
        )
        return WorkspaceSyncBootstrap(manager, WorkspaceSyncKeyStore(keyValueStore))
    }

    @Test
    fun storesTheCrossPlatformPairingSyncKeyVector() {
        val store = FakeKeyValueStore()
        val bootstrap = bootstrap(store)

        assertFalse(bootstrap.hasPairingSyncKey())

        val key = bootstrap.storePairingSyncKey(ByteArray(32) { it.toByte() })

        assertTrue(bootstrap.hasPairingSyncKey())
        assertEquals(
            "CKSAQxNdKw4f9gblaQ7lt+pFezUlD+qRVbRJuyaAFSQ=",
            Base64.getEncoder().encodeToString(key),
        )
        assertEquals(
            "CKSAQxNdKw4f9gblaQ7lt+pFezUlD+qRVbRJuyaAFSQ=",
            store.values.getValue(WorkspaceSyncKeyStore.KEY),
        )
        assertArrayEquals(
            key,
            requireNotNull(WorkspaceSyncKeyStore(store).load()),
        )
    }

    @Test
    fun rejectsShortSecrets() {
        val bootstrap = bootstrap()

        assertThrows(SyncKeyError::class.java) {
            bootstrap.storePairingSyncKey(ByteArray(15))
        }
        assertFalse(bootstrap.hasPairingSyncKey())
    }

    @Test
    fun attachReturnsNullWithoutAStoredKey() = runBlocking {
        val bootstrap = bootstrap()

        assertNull(bootstrap.attach("ad-device:a", 3, FakeFabricConnection()))
    }

    @Test
    fun attachWiresTheStoredKeyIntoTheManager() = runBlocking {
        val secret = ByteArray(32) { it.toByte() }
        val bootstrap = bootstrap()
        bootstrap.storePairingSyncKey(secret)

        val senderTransport = object : SyncTransport {
            val sent = mutableListOf<ByteArray>()
            override val incoming = MutableSharedFlow<ByteArray>()

            override suspend fun send(payload: ByteArray): Boolean {
                sent += payload
                return true
            }
        }
        val key = SyncEnvelopeCodec.derivePairingWorkspaceSyncKeyBytes(secret)
        val workspaceId = WorkspaceSyncBootstrap.DEFAULT_WORKSPACE_ID
        val sender = WorkspaceSyncCoordinator(
            key = key,
            workspaceId = workspaceId,
            senderDeviceId = "ad-device:sender",
            hostEpoch = 3,
            transport = senderTransport,
            outbox = WorkspaceSyncOutbox(FakeKeyValueStore(), workspaceId),
            runtime = null,
        )
        sender.localSnapshotJson = "{\"revision\":7}"
        sender.publishLocalSnapshot()
        sender.flushPending()
        val payload = senderTransport.sent.single()

        val connection = LiveFabricConnection()
        val coordinator = bootstrap.attach("ad-device:receiver", 3, connection)
        assertNotNull(coordinator)

        val received = ArrayDeque<WorkspaceSyncReceiveResult?>()
        bootstrap.onReceive = { _, result -> received.addLast(result) }

        awaitDelivery(connection, payload, received)

        val result = received.removeFirst()
        assertNotNull(result)
        assertEquals("{\"revision\":7}", result!!.plaintextUtf8)
    }

    @Test
    fun reusesTheAttachedSessionAndDetachesThroughTheBootstrap() = runBlocking {
        val bootstrap = bootstrap()
        bootstrap.storePairingSyncKey(ByteArray(32) { it.toByte() })

        val first = bootstrap.attach("ad-device:a", 3, FakeFabricConnection())
        val second = bootstrap.attach("ad-device:a", 3, FakeFabricConnection())
        assertSame(first, second)

        bootstrap.detach()
        val third = bootstrap.attach("ad-device:a", 3, FakeFabricConnection())
        assertNotNull(third)
    }

    private fun awaitDelivery(
        connection: LiveFabricConnection,
        payload: ByteArray,
        received: ArrayDeque<WorkspaceSyncReceiveResult?>,
    ) {
        repeat(5) {
            connection.incomingFlow.tryEmit(FabricIncoming.Reliable(IrohFabricChannel.SYNC, payload))
            repeat(50) {
                if (received.isNotEmpty()) return
                Thread.sleep(10)
            }
            if (received.isNotEmpty()) return
        }
        if (received.isEmpty()) throw AssertionError("timed out waiting for the sync receive result")
    }
}
