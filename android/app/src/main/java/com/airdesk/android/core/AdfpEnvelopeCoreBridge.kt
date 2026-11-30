package com.airdesk.android.core

import com.airdesk.core.coreAdfpDecode
import com.airdesk.core.coreAdfpEncode
import com.airdesk.android.protocol.AdfpControlHeader
import com.airdesk.android.protocol.AdfpControlMessage
import com.airdesk.android.protocol.AdfpInputEvent
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

interface AdfpEnvelopeCoreBridge {
    fun encode(envelopeJson: String, nowEpochMillis: ULong): ByteArray

    fun decode(data: ByteArray, nowEpochMillis: ULong): String
}

object NativeAdfpEnvelopeCoreBridge : AdfpEnvelopeCoreBridge {
    override fun encode(envelopeJson: String, nowEpochMillis: ULong): ByteArray =
        coreAdfpEncode(envelopeJson, nowEpochMillis)

    override fun decode(data: ByteArray, nowEpochMillis: ULong): String =
        coreAdfpDecode(data, nowEpochMillis)
}

fun createAdfpEnvelopeCoreBridge(): AdfpEnvelopeCoreBridge? =
    if (CoreEnvelopeSupport.isAvailable) NativeAdfpEnvelopeCoreBridge else null

object AdfpEnvelopeJson {
    private val parser = Json {
        ignoreUnknownKeys = true
    }

    private const val CONTROL_MESSAGE = "ControlMessage"
    private const val INPUT_EVENT = "InputEvent"

    fun controlEnvelopeJson(message: AdfpControlMessage, header: AdfpControlHeader): String = JsonObject(
        mapOf(
            "header" to headerJson(header),
            "payloadType" to JsonPrimitive(CONTROL_MESSAGE),
            "payload" to buildJsonObject {
                put("version", message.version.toInt())
                put("type", message.type.toInt())
                put("sessionId", message.sessionId)
                put("generation", message.generation.toInt())
                put("seq", message.seq.toInt())
                put("timestamp", message.timestamp.toString())
                if (message.appearance != null) put("appearance", message.appearance)
                if (message.message != null) put("message", message.message)
                if (message.action != null) put("action", message.action)
                put("width", message.width)
                put("height", message.height)
                if (message.code != null) put("code", message.code)
            },
        ),
    ).toString()

    fun inputEnvelopeJson(event: AdfpInputEvent, header: AdfpControlHeader): String = JsonObject(
        mapOf(
            "header" to headerJson(header),
            "payloadType" to JsonPrimitive(INPUT_EVENT),
            "payload" to buildJsonObject {
                put("version", event.version.toInt())
                put("type", event.type.toInt())
                put("sessionId", event.sessionId)
                put("generation", event.generation.toInt())
                put("seq", event.seq.toInt())
                put("timestamp", event.timestamp.toString())
                put("x", event.x)
                put("y", event.y)
                put("dx", event.dx)
                put("dy", event.dy)
                put("button", event.button.toInt())
                put("clickCount", event.clickCount.toInt())
                put(
                    "modifiers",
                    buildJsonArray { event.modifiers.forEach { add(JsonPrimitive(it)) } },
                )
                put("width", event.width)
                put("height", event.height)
                if (event.key != null) put("key", event.key)
                if (event.code != null) put("code", event.code)
                if (event.text != null) put("text", event.text)
                if (event.target != null) put("target", event.target)
            },
        ),
    ).toString()

    data class Decoded(
        val header: AdfpControlHeader?,
        val payloadType: String,
        val payload: JsonObject,
    )

    fun parseEnvelope(json: String): Decoded {
        val parsed = try {
            parser.parseToJsonElement(json).jsonObject
        } catch (error: IllegalArgumentException) {
            throw IllegalArgumentException("not a canonical ADFP envelope", error)
        }
        val payloadType = parsed["payloadType"]?.jsonPrimitive?.content
            ?: throw IllegalArgumentException("canonical ADFP envelope is missing payloadType")
        val payload = parsed["payload"]?.jsonObject
            ?: throw IllegalArgumentException("canonical ADFP envelope is missing a payload")
        return Decoded(header = parsed["header"]?.jsonObject?.let { headerFromJson(it) }, payloadType, payload)
    }

    fun decodedControl(decoding: Decoded): AdfpControlMessage {
        if (decoding.payloadType != CONTROL_MESSAGE) {
            throw IllegalArgumentException("not a control message")
        }
        val payload = decoding.payload
        return AdfpControlMessage(
            version = payload.uint("version") ?: 1u,
            type = payload.uByte("type")
                ?: throw IllegalArgumentException("control payload is missing type"),
            sessionId = payload.string("sessionId"),
            generation = payload.uint("generation") ?: 0u,
            seq = payload.uint("seq") ?: 0u,
            timestamp = payload.uLong("timestamp") ?: 0u,
            appearance = payload.stringOrNull("appearance"),
            message = payload.stringOrNull("message"),
            action = payload.stringOrNull("action"),
            width = payload.float("width") ?: 0f,
            height = payload.float("height") ?: 0f,
            code = payload.stringOrNull("code"),
        )
    }

    fun decodedInput(decoding: Decoded): AdfpInputEvent {
        if (decoding.payloadType != INPUT_EVENT) {
            throw IllegalArgumentException("not an input event")
        }
        val payload = decoding.payload
        return AdfpInputEvent(
            version = payload.uint("version") ?: 1u,
            type = payload.uByte("type")
                ?: throw IllegalArgumentException("input payload is missing type"),
            sessionId = payload.string("sessionId"),
            generation = payload.uint("generation") ?: 0u,
            seq = payload.uint("seq") ?: 0u,
            timestamp = payload.uLong("timestamp") ?: 0u,
            x = payload.float("x") ?: 0f,
            y = payload.float("y") ?: 0f,
            dx = payload.float("dx") ?: 0f,
            dy = payload.float("dy") ?: 0f,
            button = payload.uByte("button") ?: 0u,
            clickCount = payload.uByte("clickCount") ?: 0u,
            key = payload.stringOrNull("key"),
            code = payload.stringOrNull("code"),
            modifiers = payload["modifiers"]?.jsonArray?.map { it.jsonPrimitive.content } ?: emptyList(),
            text = payload.stringOrNull("text"),
            width = payload.float("width") ?: 0f,
            height = payload.float("height") ?: 0f,
            target = payload.stringOrNull("target"),
        )
    }

    private fun headerJson(header: AdfpControlHeader): JsonObject = buildJsonObject {
        put("messageId", header.messageId)
        put("senderDeviceId", header.senderDeviceId)
        put("senderRole", header.senderRole.toInt())
        if (header.correlationId != null) put("correlationId", header.correlationId)
        if (header.idempotencyKey != null) put("idempotencyKey", header.idempotencyKey)
        if (header.expiresAtEpochMillis != 0UL) put("expiresAt", header.expiresAtEpochMillis.toString())
        if (header.cancellationId != null) put("cancellationId", header.cancellationId)
    }

    private fun headerFromJson(header: JsonObject): AdfpControlHeader = AdfpControlHeader(
        messageId = header.string("messageId"),
        senderDeviceId = header.string("senderDeviceId"),
        senderRole = header.uByte("senderRole")
            ?: throw IllegalArgumentException("header is missing senderRole"),
        correlationId = header.stringOrNull("correlationId"),
        idempotencyKey = header.stringOrNull("idempotencyKey"),
        expiresAtEpochMillis = header.uLong("expiresAt") ?: 0u,
        cancellationId = header.stringOrNull("cancellationId"),
    )

    private fun JsonObject.string(name: String): String = getValue(name).jsonPrimitive.content

    private fun JsonObject.stringOrNull(name: String): String? =
        (this[name] as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun JsonObject.uint(name: String): UInt? =
        (this[name] as? JsonPrimitive)?.content?.toUIntOrNull()

    private fun JsonObject.uLong(name: String): ULong? =
        (this[name] as? JsonPrimitive)?.content?.toULongOrNull()

    private fun JsonObject.uByte(name: String): UByte? =
        (this[name] as? JsonPrimitive)?.content?.toUByteOrNull()

    private fun JsonObject.float(name: String): Float? =
        (this[name] as? JsonPrimitive)?.content?.toFloatOrNull()
}
