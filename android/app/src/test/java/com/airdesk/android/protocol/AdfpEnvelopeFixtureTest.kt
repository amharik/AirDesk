package com.airdesk.android.protocol

import com.airdesk.android.fabric.IrohFabricChannel
import java.io.File
import java.util.HexFormat
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class AdfpEnvelopeFixtureTest {
    private val session = AdfpFabricSession()
    private val root = Json.parseToJsonElement(fixtureFile().readText()).jsonObject
    private val now = root.getValue("nowEpochMillis").jsonPrimitive.content.toULong()
    private val cases = root.getValue("cases").jsonArray
    private val hex = HexFormat.of()
    private val unavailableCore = object : AdfpEnvelopeCoreBridge {
        override fun encode(envelopeJson: String, nowEpochMillis: ULong): ByteArray =
            throw IllegalStateException("core unavailable")

        override fun decode(data: ByteArray, nowEpochMillis: ULong): String =
            throw IllegalStateException("core unavailable")
    }

    @Test
    fun invalidFixturesAreRejected() {
        val invalid = root.getValue("invalid").jsonArray
        for (item in invalid) {
            val entry = item.jsonObject
            val bytes = hex.parseHex(entry.getValue("hex").jsonPrimitive.content)
            val error = assertThrows(AdfpException::class.java) {
                session.decode(IrohFabricChannel.INPUT_EDGES, bytes, now, unavailableCore)
            }
            when (entry.getValue("name").jsonPrimitive.content) {
                "wrong-file-identifier" ->
                    assertEquals(AdfpError.WRONG_FILE_IDENTIFIER, error.reason)
                "truncated" -> assertEquals(AdfpError.TRUNCATED, error.reason)
            }
        }
    }

    @Test
    fun expiredHeaderIsRejected() {
        val bytes = caseBytes("input-key-down")
        val error = assertThrows(AdfpException::class.java) {
            session.decodeHeader(bytes, 4_102_444_800_000UL)
        }
        assertEquals(AdfpError.HEADER_EXPIRED, error.reason)
    }

    private fun caseBytes(name: String): ByteArray {
        val item = cases.first { it.jsonObject.getValue("name").jsonPrimitive.content == name }
        return hex.parseHex(item.jsonObject.getValue("hex").jsonPrimitive.content)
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
