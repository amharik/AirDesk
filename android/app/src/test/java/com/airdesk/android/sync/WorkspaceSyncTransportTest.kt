package com.airdesk.android.sync

import com.airdesk.android.fabric.FabricConnection
import com.airdesk.android.fabric.FabricIncoming
import com.airdesk.android.fabric.FabricTransportConnectionDiagnostics
import com.airdesk.android.fabric.IrohFabricChannel
import java.io.File
import java.util.Base64
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class WorkspaceSyncTransportTest {
    private val json = Json { ignoreUnknownKeys = true }

    private class FakeKeyValueStore : com.airdesk.android.pairing.KeyValueStore {
        val values = mutableMapOf<String, String>()

        override fun getString(key: String): String? = values[key]

        override fun putString(key: String, value: String) {
            values[key] = value
        }
    }

    private class RecordingSyncTransport(
        var succeed: Boolean = true,
    ) : SyncTransport {
        val sent = mutableListOf<ByteArray>()
        override val incoming = MutableSharedFlow<ByteArray>()

        override suspend fun send(payload: ByteArray): Boolean {
            if (!succeed) return false
            sent += payload
            return true
        }
    }

    private class FakeFabricConnection(
        private val payloads: List<FabricIncoming>,
        private val throwOnSend: Boolean = false,
    ) : FabricConnection {
        val sentChannels = mutableListOf<Pair<IrohFabricChannel, ByteArray>>()

        override val remoteEndpointId = "remote"
        override val incoming: Flow<FabricIncoming> = flow { payloads.forEach { emit(it) } }

        override suspend fun sendReliable(channel: IrohFabricChannel, payload: ByteArray) {
            if (throwOnSend) throw IllegalStateException("connection closed")
            sentChannels += channel to payload
        }

        override suspend fun sendMovement(payload: ByteArray) {}

        override fun diagnostics() = FabricTransportConnectionDiagnostics(
            remoteEndpointId = remoteEndpointId,
            paths = emptyList(),
        )

        override fun close() {}
    }

    private fun loadFixture(): kotlinx.serialization.json.JsonObject {
        var dir: File? = File(System.getProperty("user.dir")).absoluteFile
        while (dir != null) {
            val candidate = File(dir, "protocol/fixtures/sync/envelope-v1.json")
            if (candidate.isFile) {
                return Json.parseToJsonElement(candidate.readText()).jsonObject
            }
            dir = dir.parentFile
        }
        throw IllegalStateException("could not locate protocol/fixtures/sync/envelope-v1.json")
    }

    private fun fixtureKey(): Pair<ByteArray, kotlinx.serialization.json.JsonObject> {
        val fixture = loadFixture()
        val key = SyncEnvelopeCodec.deriveWorkspaceSyncKeyBytes(
            hexToBytes(fixture["secretHex"]!!.jsonPrimitive.content),
            fixture["workspaceId"]!!.jsonPrimitive.content,
        )
        return key to fixture
    }

    private fun hexToBytes(hex: String): ByteArray = ByteArray(hex.length / 2) { index ->
        ((Character.digit(hex[index * 2], 16) shl 4) + Character.digit(hex[index * 2 + 1], 16)).toByte()
    }

    @Test
    fun derivesTheWorkspaceAndPairingKeysFromTheSharedFixture() {
        val fixture = loadFixture()
        val secret = hexToBytes(fixture["secretHex"]!!.jsonPrimitive.content)

        val key = SyncEnvelopeCodec.deriveWorkspaceSyncKeyBytes(secret, fixture["workspaceId"]!!.jsonPrimitive.content)
        val pairingKey = SyncEnvelopeCodec.derivePairingWorkspaceSyncKeyBytes(secret)

        assertEquals(fixture["derivedKeyBase64"]!!.jsonPrimitive.content, Base64.getEncoder().encodeToString(key))
        assertEquals(fixture["pairingDerivedKeyBase64"]!!.jsonPrimitive.content, Base64.getEncoder().encodeToString(pairingKey))
    }

    @Test
    fun decryptsTheSharedEnvelopeFixture() {
        val (key, fixture) = fixtureKey()
        val envelope = SyncEnvelopeCodec.decodeJson(fixture["envelope"]!!.jsonObject.toString())

        val decrypted = SyncEnvelopeCodec.decrypt(
            key = key,
            envelope = envelope,
            expected = SyncEnvelopeExpectations(
                workspaceId = envelope.workspaceId,
                hostEpoch = envelope.hostEpoch,
            ),
        )

        assertEquals(fixture["plaintextUtf8"]!!.jsonPrimitive.content, decrypted.plaintext.decodeToString())
        assertEquals(fixture["canonicalAadUtf8"]!!.jsonPrimitive.content, SyncEnvelopeCodec.canonicalAad(envelope).decodeToString())
    }

    @Test
    fun resealsTheSharedEnvelopeByteForByte() {
        val (_, fixture) = fixtureKey()
        val envelope = SyncEnvelopeCodec.decodeJson(fixture["envelope"]!!.jsonObject.toString())
        val key = SyncEnvelopeCodec.deriveWorkspaceSyncKeyBytes(
            hexToBytes(fixture["secretHex"]!!.jsonPrimitive.content),
            envelope.workspaceId,
        )

        val resealed = SyncEnvelopeCodec.encrypt(
            key = key,
            workspaceId = envelope.workspaceId,
            senderDeviceId = envelope.senderDeviceId,
            hostEpoch = envelope.hostEpoch,
            syncSeq = envelope.syncSeq,
            plaintext = fixture["plaintextUtf8"]!!.jsonPrimitive.content.encodeToByteArray(),
            aad = fixture["aadUtf8"]!!.jsonPrimitive.content.encodeToByteArray(),
            nonce = Base64.getDecoder().decode(envelope.nonce),
        )

        assertEquals(envelope, resealed)
    }

    @Test
    fun roundTripsASealedEnvelope() {
        val key = ByteArray(32) { it.toByte() }

        val sealed = SyncEnvelopeCodec.encrypt(
            key = key,
            workspaceId = "ws-1",
            senderDeviceId = "ad-device:a",
            hostEpoch = 3,
            syncSeq = 9,
            plaintext = "{\"revision\":2}".encodeToByteArray(),
            aad = "meta".encodeToByteArray(),
        )
        val opened = SyncEnvelopeCodec.decrypt(
            key = key,
            envelope = sealed,
            expected = SyncEnvelopeExpectations(workspaceId = "ws-1", hostEpoch = 3),
        )

        assertEquals("{\"revision\":2}", opened.plaintext.decodeToString())
        assertEquals(sealed, opened.envelope)
    }

    @Test
    fun rejectsTamperedCiphertext() {
        val key = ByteArray(32) { it.toByte() }
        val sealed = SyncEnvelopeCodec.encrypt(
            key = key,
            workspaceId = "ws-1",
            senderDeviceId = "ad-device:a",
            hostEpoch = 3,
            syncSeq = 9,
            plaintext = "payload".encodeToByteArray(),
        )
        val tampered = sealed.copy(ciphertext = sealed.ciphertext.dropLast(4) + "AAAA")

        try {
            SyncEnvelopeCodec.decrypt(
                key = key,
                envelope = tampered,
                expected = SyncEnvelopeExpectations(workspaceId = "ws-1", hostEpoch = 3),
            )
            throw AssertionError("expected AuthenticationFailed")
        } catch (error: SyncEnvelopeError) {
            assertEquals(SyncEnvelopeErrorCode.AuthenticationFailed, error.code)
        }
    }

    @Test
    fun rejectsStaleSequencesRevokedSendersAndMismatchedScopes() {
        val key = ByteArray(32) { it.toByte() }
        val sealed = SyncEnvelopeCodec.encrypt(
            key = key,
            workspaceId = "ws-1",
            senderDeviceId = "ad-device:a",
            hostEpoch = 3,
            syncSeq = 9,
            plaintext = "payload".encodeToByteArray(),
        )

        val cases = listOf(
            SyncEnvelopeExpectations(workspaceId = "ws-1", hostEpoch = 3, lastSyncSeq = 9) to SyncEnvelopeErrorCode.StaleSequence,
            SyncEnvelopeExpectations(workspaceId = "ws-1", hostEpoch = 3, revokedSenderDeviceIds = setOf("ad-device:a")) to SyncEnvelopeErrorCode.SenderRevoked,
            SyncEnvelopeExpectations(workspaceId = "ws-2", hostEpoch = 3) to SyncEnvelopeErrorCode.WorkspaceMismatch,
            SyncEnvelopeExpectations(workspaceId = "ws-1", hostEpoch = 4) to SyncEnvelopeErrorCode.EpochMismatch,
        )
        for ((expected, code) in cases) {
            try {
                SyncEnvelopeCodec.decrypt(key = key, envelope = sealed, expected = expected)
                throw AssertionError("expected $code")
            } catch (error: SyncEnvelopeError) {
                assertEquals(code, error.code)
            }
        }
    }

    @Test
    fun outboxSurvivesRecreationAndGuardsReplays() {
        val store = FakeKeyValueStore()
        val outbox = WorkspaceSyncOutbox(store, "ws-1")
        val key = ByteArray(32) { it.toByte() }
        val seq = outbox.allocateSeq()
        outbox.enqueue(
            SyncEnvelopeCodec.encrypt(
                key = key,
                workspaceId = "ws-1",
                senderDeviceId = "ad-device:a",
                hostEpoch = 3,
                syncSeq = seq,
                plaintext = "one".encodeToByteArray(),
            )
        )

        val reopened = WorkspaceSyncOutbox(store, "ws-1")
        assertEquals(1, reopened.state.pending.size)
        assertEquals(2L, reopened.allocateSeq())

        reopened.recordReceived("ad-device:b", 5)
        assertEquals(5L, reopened.lastReceivedSeq("ad-device:b"))
        reopened.recordReceived("ad-device:b", 5)
        assertEquals(5L, reopened.lastReceivedSeq("ad-device:b"))
        reopened.recordReceived("ad-device:b", 6)
        assertEquals(6L, reopened.lastReceivedSeq("ad-device:b"))
    }

    @Test
    fun flushStopsAtTheFirstFailedSend() = runBlocking {
        val outbox = WorkspaceSyncOutbox(FakeKeyValueStore(), "ws-1")
        val key = ByteArray(32) { it.toByte() }
        val transport = RecordingSyncTransport(succeed = false)
        val coordinator = WorkspaceSyncCoordinator(
            key = key,
            workspaceId = "ws-1",
            senderDeviceId = "ad-device:a",
            hostEpoch = 3,
            transport = transport,
            outbox = outbox,
            runtime = null,
        )

        coordinator.localSnapshotJson = "{\"revision\":1}"
        coordinator.publishLocalSnapshot()
        coordinator.localSnapshotJson = "{\"revision\":2}"
        coordinator.publishLocalSnapshot()

        assertEquals(0, coordinator.flushPending())
        assertEquals(2, outbox.state.pending.size)

        transport.succeed = true
        assertEquals(2, coordinator.flushPending())
        assertEquals(0, outbox.state.pending.size)
        assertEquals(listOf(1L, 2L), transport.sent.map { SyncEnvelopeCodec.decodeJson(it.decodeToString()).syncSeq })
    }

    @Test
    fun coordinatorReceivesAndMergesCoreFirst() = runBlocking {
        val key = SyncEnvelopeCodec.deriveWorkspaceSyncKeyBytes(ByteArray(32) { it.toByte() }, "ws-1")
        val senderOutbox = WorkspaceSyncOutbox(FakeKeyValueStore(), "ws-1")
        val senderTransport = RecordingSyncTransport()
        val sender = WorkspaceSyncCoordinator(
            key = key,
            workspaceId = "ws-1",
            senderDeviceId = "ad-device:a",
            hostEpoch = 3,
            transport = senderTransport,
            outbox = senderOutbox,
            runtime = null,
        )
        sender.localSnapshotJson = "{\"workspaceId\":\"ws-1\",\"revision\":4}"
        sender.publishLocalSnapshot()
        sender.flushPending()

        val mergedJson = """{"status":"applied","snapshot":{"workspaceId":"ws-1","revision":5},"fieldResults":[],"conflicts":[]}"""
        val receiverOutbox = WorkspaceSyncOutbox(FakeKeyValueStore(), "ws-1")
        val receiver = WorkspaceSyncCoordinator(
            key = key,
            workspaceId = "ws-1",
            senderDeviceId = "ad-device:b",
            hostEpoch = 3,
            transport = RecordingSyncTransport(),
            outbox = receiverOutbox,
            runtime = WorkspaceSyncRuntime(
                object : WorkspaceSyncCoreBridge {
                    override fun mergeSnapshots(localJson: String, remoteJson: String): String {
                        assertEquals("{\"workspaceId\":\"ws-1\",\"revision\":3}", localJson)
                        return mergedJson
                    }
                }
            ),
        )
        receiver.localSnapshotJson = "{\"workspaceId\":\"ws-1\",\"revision\":3}"

        val received = receiver.receive(senderTransport.sent.single())!!
        assertEquals("{\"workspaceId\":\"ws-1\",\"revision\":4}", received.plaintextUtf8)
        assertEquals(mergedJson, received.mergedSnapshotJson)
        assertEquals("{\"workspaceId\":\"ws-1\",\"revision\":5}", receiver.localSnapshotJson)
        assertEquals(1L, receiverOutbox.lastReceivedSeq("ad-device:a"))

        assertNull(receiver.receive(senderTransport.sent.single()))
    }

    @Test
    fun coordinatorReceivesWithoutACoreBridge() = runBlocking {
        val key = SyncEnvelopeCodec.deriveWorkspaceSyncKeyBytes(ByteArray(32) { it.toByte() }, "ws-1")
        val senderTransport = RecordingSyncTransport()
        val sender = WorkspaceSyncCoordinator(
            key = key,
            workspaceId = "ws-1",
            senderDeviceId = "ad-device:a",
            hostEpoch = 3,
            transport = senderTransport,
            outbox = WorkspaceSyncOutbox(FakeKeyValueStore(), "ws-1"),
            runtime = null,
        )
        sender.localSnapshotJson = "{\"revision\":1}"
        sender.publishLocalSnapshot()
        sender.flushPending()

        val receiver = WorkspaceSyncCoordinator(
            key = key,
            workspaceId = "ws-1",
            senderDeviceId = "ad-device:b",
            hostEpoch = 3,
            transport = RecordingSyncTransport(),
            outbox = WorkspaceSyncOutbox(FakeKeyValueStore(), "ws-1"),
            runtime = null,
        )

        val received = receiver.receive(senderTransport.sent.single())!!

        assertEquals("{\"revision\":1}", received.plaintextUtf8)
        assertNull(received.mergedSnapshotJson)
    }

    @Test
    fun fabricTransportRoutesTheSyncChannel() = runBlocking {
        val connection = FakeFabricConnection(
            listOf(
                FabricIncoming.Reliable(IrohFabricChannel.SYNC, byteArrayOf(1)),
                FabricIncoming.Reliable(IrohFabricChannel.CONTROL, byteArrayOf(2)),
                FabricIncoming.Movement(byteArrayOf(3)),
            )
        )
        val adapter = FabricSyncTransport(connection)

        assertEquals(1, adapter.incoming.toList().single().size)

        assertFalse(FabricSyncTransport(FakeFabricConnection(emptyList(), throwOnSend = true)).send(byteArrayOf(0)))
        adapter.send(byteArrayOf(9))
        assertEquals(IrohFabricChannel.SYNC, connection.sentChannels.single().first)
    }
}
