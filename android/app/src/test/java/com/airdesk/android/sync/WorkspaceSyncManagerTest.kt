package com.airdesk.android.sync

import com.airdesk.android.core.CoreCutoverAvailability
import com.airdesk.android.core.CoreCutoverStore
import com.airdesk.android.core.CoreFeature
import com.airdesk.android.core.CoreFeaturePath
import com.airdesk.android.fabric.FabricConnection
import com.airdesk.android.fabric.FabricIncoming
import com.airdesk.android.fabric.FabricTransportConnectionDiagnostics
import com.airdesk.android.fabric.IrohFabricChannel
import com.airdesk.android.pairing.KeyValueStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class WorkspaceSyncManagerTest {
    private class FakeKeyValueStore : KeyValueStore {
        val values = mutableMapOf<String, String>()

        override fun getString(key: String): String? = values[key]

        override fun putString(key: String, value: String) {
            values[key] = value
        }
    }

    private class FakeFabricConnection(
        private val payloads: List<FabricIncoming> = emptyList(),
    ) : FabricConnection {
        val sentChannels = mutableListOf<Pair<IrohFabricChannel, ByteArray>>()

        override val remoteEndpointId = "remote"
        override val incoming: Flow<FabricIncoming> = flow { payloads.forEach { emit(it) } }

        override suspend fun sendReliable(channel: IrohFabricChannel, payload: ByteArray) {
            sentChannels += channel to payload
        }

        override suspend fun sendMovement(payload: ByteArray) {}

        override fun diagnostics() = FabricTransportConnectionDiagnostics(
            remoteEndpointId = remoteEndpointId,
            paths = emptyList(),
        )

        override fun close() {}
    }

    private class LiveFabricConnection : FabricConnection {
        val incomingFlow = MutableSharedFlow<FabricIncoming>(extraBufferCapacity = 8)
        val sentChannels = mutableListOf<Pair<IrohFabricChannel, ByteArray>>()

        override val remoteEndpointId = "remote"
        override val incoming: Flow<FabricIncoming> = incomingFlow

        override suspend fun sendReliable(channel: IrohFabricChannel, payload: ByteArray) {
            sentChannels += channel to payload
        }

        override suspend fun sendMovement(payload: ByteArray) {}

        override fun diagnostics() = FabricTransportConnectionDiagnostics(
            remoteEndpointId = remoteEndpointId,
            paths = emptyList(),
        )

        override fun close() {}
    }

    private fun coreCutover(): CoreCutoverStore = CoreCutoverStore(
        FakeKeyValueStore(),
        CoreCutoverAvailability(sync = true),
    )

    private fun attachCoordinator(
        manager: WorkspaceSyncManager,
        connection: FabricConnection,
        senderDeviceId: String = "ad-device:a",
        key: ByteArray = ByteArray(32) { it.toByte() },
    ): WorkspaceSyncCoordinator = manager.attach(
        workspaceId = "ws-1",
        key = key,
        senderDeviceId = senderDeviceId,
        hostEpoch = 3,
        connection = connection,
    )!!

    @Test
    fun attachesCoreFirstWhenTheCutoverSelectsCore() = runBlocking {
        val manager = WorkspaceSyncManager(coreCutover(), FakeKeyValueStore(), CoroutineScope(Dispatchers.Unconfined))

        val coordinator = attachCoordinator(manager, FakeFabricConnection())

        coordinator.localSnapshotJson = "{\"revision\":1}"
        val envelope = coordinator.publishLocalSnapshot()
        assertEquals(1L, envelope.syncSeq)
    }

    @Test
    fun declinesToAttachWhenTheCutoverStaysNative() = runBlocking {
        val cutover = CoreCutoverStore(FakeKeyValueStore())
        cutover.set(CoreFeature.SYNC, CoreFeaturePath.NATIVE)
        val manager = WorkspaceSyncManager(cutover, FakeKeyValueStore(), CoroutineScope(Dispatchers.Unconfined))

        val coordinator = manager.attach(
            workspaceId = "ws-1",
            key = ByteArray(32) { it.toByte() },
            senderDeviceId = "ad-device:a",
            hostEpoch = 3,
            connection = FakeFabricConnection(),
        )

        assertNull(coordinator)
    }

    @Test
    fun reusesTheAttachedSessionForTheSameWorkspace() = runBlocking {
        val manager = WorkspaceSyncManager(coreCutover(), FakeKeyValueStore(), CoroutineScope(Dispatchers.Unconfined))
        val first = attachCoordinator(manager, FakeFabricConnection())
        val second = attachCoordinator(manager, FakeFabricConnection())

        assertEquals(first, second)

        manager.detach("ws-1")
        val third = attachCoordinator(manager, FakeFabricConnection())
        assertNotNull(third)
    }

    @Test
    fun receivesSyncChannelPayloadsThroughTheAttachedConnection() = runBlocking {
        val key = SyncEnvelopeCodec.deriveWorkspaceSyncKeyBytes(ByteArray(32) { it.toByte() }, "ws-1")
        val senderTransport = object : SyncTransport {
            val sent = mutableListOf<ByteArray>()
            override val incoming = MutableSharedFlow<ByteArray>()

            override suspend fun send(payload: ByteArray): Boolean {
                sent += payload
                return true
            }
        }
        val sender = WorkspaceSyncCoordinator(
            key = key,
            workspaceId = "ws-1",
            senderDeviceId = "ad-device:sender",
            hostEpoch = 3,
            transport = senderTransport,
            outbox = WorkspaceSyncOutbox(FakeKeyValueStore(), "ws-1"),
            runtime = null,
        )
        sender.localSnapshotJson = "{\"revision\":7}"
        sender.publishLocalSnapshot()
        sender.flushPending()
        val payload = senderTransport.sent.single()

        val connection = LiveFabricConnection()
        val manager = WorkspaceSyncManager(coreCutover(), FakeKeyValueStore(), CoroutineScope(Dispatchers.Unconfined))
        attachCoordinator(manager, connection, senderDeviceId = "ad-device:receiver", key = key)

        val received = ArrayDeque<WorkspaceSyncReceiveResult?>()
        manager.onReceive = { _, result -> received.addLast(result) }

        awaitDelivery(connection, payload, received)

        val result = received.removeFirst()
        assertNotNull(result)
        assertEquals("{\"revision\":7}", result!!.plaintextUtf8)

        awaitDelivery(connection, payload, received)

        assertNull(received.removeFirst())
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
