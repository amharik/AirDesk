package com.airdesk.android.protocol

import AirDesk.Protocol.SenderRole
import com.airdesk.android.core.AdfpEnvelopeCoreBridge
import com.airdesk.android.core.AdfpEnvelopeJson
import com.airdesk.android.fabric.IrohFabricChannel
import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class AdfpEnvelopeCoreBridgeTest {
    private val session = AdfpFabricSession()
    private val root = Json.parseToJsonElement(fixtureFile().readText()).jsonObject
    private val now = root.getValue("nowEpochMillis").jsonPrimitive.content.toULong()
    private val header = AdfpControlHeader(
        messageId = "message-1",
        senderDeviceId = "device-controller-1",
        senderRole = SenderRole.controller,
        correlationId = "correlation-1",
        idempotencyKey = "idempotency-1",
        expiresAtEpochMillis = 4_102_444_800_000UL,
        cancellationId = "cancel-1",
    )

    @Test
    fun inputEnvelopeJsonMatchesTheSharedFixtureShape() {
        val event = fixtureInputEvent()
        val envelope = Json.parseToJsonElement(AdfpEnvelopeJson.inputEnvelopeJson(event, header)).jsonObject

        assertEquals("InputEvent", envelope.getValue("payloadType").jsonPrimitive.content)
        val payload = envelope.getValue("payload").jsonObject
        assertEquals("1", payload.getValue("version").jsonPrimitive.content)
        assertEquals("6", payload.getValue("type").jsonPrimitive.content)
        assertEquals("session-1", payload.getValue("sessionId").jsonPrimitive.content)
        assertEquals("7", payload.getValue("generation").jsonPrimitive.content)
        assertEquals("42", payload.getValue("seq").jsonPrimitive.content)
        assertEquals("1700000000123", payload.getValue("timestamp").jsonPrimitive.content)
        assertEquals("a", payload.getValue("key").jsonPrimitive.content)
        assertEquals("KeyA", payload.getValue("code").jsonPrimitive.content)
        assertEquals("window-1", payload.getValue("target").jsonPrimitive.content)

        val headerJson = envelope.getValue("header").jsonObject
        assertEquals("message-1", headerJson.getValue("messageId").jsonPrimitive.content)
        assertEquals("device-controller-1", headerJson.getValue("senderDeviceId").jsonPrimitive.content)
        assertEquals("1", headerJson.getValue("senderRole").jsonPrimitive.content)
        assertEquals("4102444800000", headerJson.getValue("expiresAt").jsonPrimitive.content)
        assertEquals("cancel-1", headerJson.getValue("cancellationId").jsonPrimitive.content)
    }

    @Test
    fun envelopeBuildersOmitZeroExpiryAndNullOptionals() {
        val bareHeader = AdfpControlHeader(
            messageId = "message-1",
            senderDeviceId = "device-controller-1",
            senderRole = SenderRole.controller,
        )
        val event = fixtureInputEvent().copy(key = null, code = null, target = null, text = null)
        val envelope = Json.parseToJsonElement(AdfpEnvelopeJson.inputEnvelopeJson(event, bareHeader)).jsonObject

        assertTrue("expiresAt" !in envelope.getValue("header").jsonObject)
        val payload = envelope.getValue("payload").jsonObject
        assertTrue("key" !in payload)
        assertTrue("code" !in payload)
        assertTrue("text" !in payload)
        assertTrue("target" !in payload)
    }

    @Test
    fun decodedInputAndControlRoundTripThroughTheCanonicalJson() {
        val input = fixtureInputEvent()
        val inputJson = AdfpEnvelopeJson.inputEnvelopeJson(input, header)
        val decodedInput = AdfpEnvelopeJson.decodedInput(AdfpEnvelopeJson.parseEnvelope(inputJson))
        assertEquals(input, decodedInput)

        val control = AdfpControlMessage(
            type = 3u,
            sessionId = "session-1",
            generation = 7u,
            seq = 43u,
            timestamp = 1_700_000_000_124UL,
            message = "connected",
            action = "focus",
        )
        val controlJson = AdfpEnvelopeJson.controlEnvelopeJson(control, header)
        val decodedControl = AdfpEnvelopeJson.decodedControl(AdfpEnvelopeJson.parseEnvelope(controlJson))
        assertEquals(control, decodedControl)
    }

    @Test
    fun sessionEncodeRoutesInputAndControlThroughTheCoreBridge() {
        val marker = ByteArray(16) { 0x5a }
        val routedJsons = mutableListOf<String>()
        val core = recordingCore(marker, routedJsons)

        val encodedInput = session.encode(
            IrohFabricChannel.INPUT_EDGES,
            AdfpSessionPayload.Input(fixtureInputEvent()),
            header,
            core,
        )
        assertEquals(marker.toList(), encodedInput.toList())
        assertEquals("InputEvent", AdfpEnvelopeJson.parseEnvelope(routedJsons.single()).payloadType)

        val routedControl = mutableListOf<String>()
        val controlCore = recordingCore(marker, routedControl)
        val control = AdfpControlMessage(type = 3u, sessionId = "session-1")
        val encodedControl = session.encode(
            IrohFabricChannel.CONTROL,
            AdfpSessionPayload.Control(control),
            header,
            controlCore,
        )
        assertEquals(marker.toList(), encodedControl.toList())
        assertEquals("ControlMessage", AdfpEnvelopeJson.parseEnvelope(routedControl.single()).payloadType)
    }

    @Test
    fun sessionEncodeFallsBackToNativeWhenTheCoreBridgeFails() {
        val event = fixtureInputEvent()
        val core = failingCore()

        val encoded = session.encode(IrohFabricChannel.INPUT_EDGES, AdfpSessionPayload.Input(event), header, core)
        val decoded = session.decode(IrohFabricChannel.INPUT_EDGES, encoded, now) as AdfpSessionPayload.Input
        assertEquals(event, decoded.event)
    }

    @Test
    fun sessionDecodePrefersTheCoreBridgeAndFallsBackWhenItFails() {
        val event = fixtureInputEvent()
        val native = session.encode(IrohFabricChannel.INPUT_EDGES, AdfpSessionPayload.Input(event), header)
        val decodedJson = AdfpEnvelopeJson.inputEnvelopeJson(event, header)
        val core = object : AdfpEnvelopeCoreBridge {
            override fun encode(envelopeJson: String, nowEpochMillis: ULong): ByteArray =
                throw UnsupportedOperationException()

            override fun decode(data: ByteArray, nowEpochMillis: ULong): String = decodedJson
        }

        val viaCore = session.decode(IrohFabricChannel.INPUT_EDGES, native, now, core) as AdfpSessionPayload.Input
        assertEquals(event, viaCore.event)

        val viaNative = session.decode(
            IrohFabricChannel.INPUT_EDGES,
            native,
            now,
            failingCore(),
        ) as AdfpSessionPayload.Input
        assertEquals(event, viaNative.event)
    }

    @Test
    fun sessionDecodeStillEnforcesChannelAllowanceOnTheCorePath() {
        val decodedJson = AdfpEnvelopeJson.inputEnvelopeJson(fixtureInputEvent(), header)
        val core = object : AdfpEnvelopeCoreBridge {
            override fun encode(envelopeJson: String, nowEpochMillis: ULong): ByteArray =
                throw UnsupportedOperationException()

            override fun decode(data: ByteArray, nowEpochMillis: ULong): String = decodedJson
        }

        assertThrows(AdfpException::class.java) {
            session.decode(IrohFabricChannel.CONTROL, ByteArray(8), now, core)
        }
    }

    private fun recordingCore(
        marker: ByteArray,
        routedJsons: MutableList<String>,
    ): AdfpEnvelopeCoreBridge = object : AdfpEnvelopeCoreBridge {
        override fun encode(envelopeJson: String, nowEpochMillis: ULong): ByteArray {
            routedJsons += envelopeJson
            return marker
        }

        override fun decode(data: ByteArray, nowEpochMillis: ULong): String =
            throw UnsupportedOperationException()
    }

    private fun failingCore(): AdfpEnvelopeCoreBridge = object : AdfpEnvelopeCoreBridge {
        override fun encode(envelopeJson: String, nowEpochMillis: ULong): ByteArray =
            throw IllegalStateException("core unavailable")

        override fun decode(data: ByteArray, nowEpochMillis: ULong): String =
            throw IllegalStateException("core unavailable")
    }

    private fun fixtureInputEvent(): AdfpInputEvent {
        val input = root.getValue("cases").jsonArray
            .map { it.jsonObject }
            .first { it.getValue("name").jsonPrimitive.content == "input-key-down" }
        val payload = input.getValue("payload").jsonObject
        return AdfpInputEvent(
            version = payload.getValue("version").jsonPrimitive.content.toUInt(),
            type = payload.getValue("type").jsonPrimitive.content.toUByte(),
            sessionId = payload.getValue("sessionId").jsonPrimitive.content,
            generation = payload.getValue("generation").jsonPrimitive.content.toUInt(),
            seq = payload.getValue("seq").jsonPrimitive.content.toUInt(),
            timestamp = payload.getValue("timestamp").jsonPrimitive.content.toULong(),
            button = payload.getValue("button").jsonPrimitive.content.toUByte(),
            clickCount = payload.getValue("clickCount").jsonPrimitive.content.toUByte(),
            key = payload.getValue("key").jsonPrimitive.content,
            code = payload.getValue("code").jsonPrimitive.content,
            modifiers = listOf("Shift"),
            text = payload["text"]?.jsonPrimitive?.content,
            target = payload.getValue("target").jsonPrimitive.content,
        )
    }

    private fun fixtureFile(): File {
        var directory = File(System.getProperty("user.dir") ?: ".")
        repeat(5) {
            val candidate = File(directory, "protocol/fixtures/adfp/envelope-v1.json")
            if (candidate.isFile) return candidate
            directory = directory.parentFile ?: return@repeat
        }
        error("could not find protocol/fixtures/adfp/envelope-v1.json from ${System.getProperty("user.dir")}")
    }
}
