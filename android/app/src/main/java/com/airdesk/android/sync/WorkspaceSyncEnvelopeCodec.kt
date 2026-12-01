package com.airdesk.android.sync

import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray

enum class SyncEnvelopeErrorCode {
    InvalidEnvelope,
    UnsupportedVersion,
    WorkspaceMismatch,
    EpochMismatch,
    DeviceMismatch,
    SenderRevoked,
    StaleSequence,
    TruncatedCiphertext,
    AuthenticationFailed,
}

class SyncEnvelopeError(
    val code: SyncEnvelopeErrorCode,
    message: String,
) : Exception("${code.name}: $message")

class SyncKeyError(message: String) : Exception("InvalidSyncKey: $message")

@Serializable
data class SyncEnvelope(
    val version: Int,
    val workspaceId: String,
    val senderDeviceId: String,
    val hostEpoch: Long,
    val syncSeq: Long,
    val nonce: String,
    val ciphertext: String,
    val aad: String,
)

data class SyncEnvelopeExpectations(
    val workspaceId: String,
    val hostEpoch: Long,
    val senderDeviceId: String? = null,
    val revokedSenderDeviceIds: Set<String> = emptySet(),
    val lastSyncSeq: Long? = null,
)

data class DecryptedSyncEnvelope(
    val plaintext: ByteArray,
    val envelope: SyncEnvelope,
)

object SyncEnvelopeCodec {
    const val SYNC_ENVELOPE_VERSION = 1
    const val SYNC_NONCE_BYTES = 12
    const val SYNC_TAG_BYTES = 16
    const val SYNC_KEY_BYTES = 32
    const val PAIRING_SYNC_SALT = "airdesk.sync.v1"
    const val PAIRING_SYNC_INFO = "pairing-workspace-sync"

    private val json = Json {
        ignoreUnknownKeys = false
        isLenient = false
        encodeDefaults = true
    }

    fun requireKey(rawKey: ByteArray) {
        if (rawKey.size != SYNC_KEY_BYTES) {
            throw SyncKeyError("a workspace sync key must be $SYNC_KEY_BYTES bytes.")
        }
    }

    fun deriveWorkspaceSyncKeyBytes(secret: ByteArray, workspaceId: String): ByteArray {
        if (secret.size < SYNC_TAG_BYTES) {
            throw SyncKeyError("workspace sync key material is too short.")
        }
        if (workspaceId.isEmpty()) {
            throw SyncKeyError("a workspace identifier is required.")
        }
        return hkdfSha256(secret, PAIRING_SYNC_SALT.encodeToByteArray(), "workspace:$workspaceId".encodeToByteArray(), SYNC_KEY_BYTES)
    }

    fun derivePairingWorkspaceSyncKeyBytes(secret: ByteArray): ByteArray {
        if (secret.size < SYNC_TAG_BYTES) {
            throw SyncKeyError("pairing sync key material is too short.")
        }
        return hkdfSha256(secret, PAIRING_SYNC_SALT.encodeToByteArray(), PAIRING_SYNC_INFO.encodeToByteArray(), SYNC_KEY_BYTES)
    }

    fun canonicalAad(envelope: SyncEnvelope): ByteArray = buildJsonArray {
        add(envelope.version)
        add(envelope.workspaceId)
        add(envelope.senderDeviceId)
        add(envelope.hostEpoch)
        add(envelope.syncSeq)
        add(envelope.aad)
    }.toString().encodeToByteArray()

    fun encrypt(
        key: ByteArray,
        workspaceId: String,
        senderDeviceId: String,
        hostEpoch: Long,
        syncSeq: Long,
        plaintext: ByteArray,
        aad: ByteArray = ByteArray(0),
        nonce: ByteArray? = null,
    ): SyncEnvelope {
        requireKey(key)
        if (workspaceId.isEmpty() || senderDeviceId.isEmpty()) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.InvalidEnvelope, "workspace and sender device are required.")
        }
        val nonceBytes = nonce ?: ByteArray(SYNC_NONCE_BYTES).also { java.security.SecureRandom().nextBytes(it) }
        if (nonceBytes.size != SYNC_NONCE_BYTES) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.InvalidEnvelope, "nonce must be $SYNC_NONCE_BYTES bytes.")
        }
        val encodedAad = if (aad.isEmpty()) "" else Base64.getEncoder().encodeToString(aad)
        val header = SyncEnvelope(
            version = SYNC_ENVELOPE_VERSION,
            workspaceId = workspaceId,
            senderDeviceId = senderDeviceId,
            hostEpoch = hostEpoch,
            syncSeq = syncSeq,
            nonce = Base64.getEncoder().encodeToString(nonceBytes),
            ciphertext = "",
            aad = encodedAad,
        )
        val sealed = try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(SYNC_TAG_BYTES * 8, nonceBytes))
            cipher.updateAAD(canonicalAad(header))
            cipher.doFinal(plaintext)
        } catch (error: Exception) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.InvalidEnvelope, "could not encrypt the payload.")
        }
        return header.copy(ciphertext = Base64.getEncoder().encodeToString(sealed))
    }

    fun decrypt(
        key: ByteArray,
        envelope: SyncEnvelope,
        expected: SyncEnvelopeExpectations,
    ): DecryptedSyncEnvelope {
        requireKey(key)
        validateMetadata(envelope, expected)

        val nonce = decodeBase64(envelope.nonce)
        if (nonce.size != SYNC_NONCE_BYTES) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.InvalidEnvelope, "nonce must be $SYNC_NONCE_BYTES bytes.")
        }
        val ciphertext = decodeBase64(envelope.ciphertext)
        if (ciphertext.size < SYNC_TAG_BYTES) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.TruncatedCiphertext, "ciphertext is shorter than its tag.")
        }
        val plaintext = try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(SYNC_TAG_BYTES * 8, nonce))
            cipher.updateAAD(canonicalAad(envelope))
            cipher.doFinal(ciphertext)
        } catch (error: Exception) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.AuthenticationFailed, "envelope authentication failed for this key and metadata.")
        }
        return DecryptedSyncEnvelope(plaintext = plaintext, envelope = envelope)
    }

    fun validateMetadata(envelope: SyncEnvelope, expected: SyncEnvelopeExpectations) {
        if (envelope.version != SYNC_ENVELOPE_VERSION) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.UnsupportedVersion, "unsupported envelope version ${envelope.version}.")
        }
        if (envelope.workspaceId.isEmpty() || envelope.senderDeviceId.isEmpty()) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.InvalidEnvelope, "workspace and sender device are required.")
        }
        if (envelope.workspaceId != expected.workspaceId) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.WorkspaceMismatch, "envelope belongs to another workspace.")
        }
        if (envelope.hostEpoch != expected.hostEpoch) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.EpochMismatch, "envelope belongs to another host epoch.")
        }
        if (expected.senderDeviceId != null && envelope.senderDeviceId != expected.senderDeviceId) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.DeviceMismatch, "envelope sender device does not match.")
        }
        if (envelope.senderDeviceId in expected.revokedSenderDeviceIds) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.SenderRevoked, "envelope sender device is revoked.")
        }
        if (expected.lastSyncSeq != null && envelope.syncSeq <= expected.lastSyncSeq) {
            throw SyncEnvelopeError(SyncEnvelopeErrorCode.StaleSequence, "envelope sequence was already applied.")
        }
    }

    fun encodeJson(envelope: SyncEnvelope): String = json.encodeToString(SyncEnvelope.serializer(), envelope)

    fun decodeJson(payload: String): SyncEnvelope = try {
        json.decodeFromString(SyncEnvelope.serializer(), payload)
    } catch (error: Exception) {
        throw SyncEnvelopeError(SyncEnvelopeErrorCode.InvalidEnvelope, "could not decode the envelope.")
    }

    private fun decodeBase64(value: String): ByteArray = try {
        Base64.getDecoder().decode(value)
    } catch (error: IllegalArgumentException) {
        throw SyncEnvelopeError(SyncEnvelopeErrorCode.InvalidEnvelope, "envelope field is not valid base64.")
    }

    fun hkdfSha256(ikm: ByteArray, salt: ByteArray, info: ByteArray, outputLength: Int): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(if (salt.isEmpty()) ByteArray(32) else salt, "HmacSHA256"))
        val prk = mac.doFinal(ikm)
        val result = ByteArray(outputLength)
        var previous = ByteArray(0)
        var offset = 0
        var counter = 1
        while (offset < outputLength) {
            mac.init(SecretKeySpec(prk, "HmacSHA256"))
            mac.update(previous)
            mac.update(info)
            mac.update(counter.toByte())
            previous = mac.doFinal()
            val take = minOf(previous.size, outputLength - offset)
            System.arraycopy(previous, 0, result, offset, take)
            offset += take
            counter += 1
        }
        return result
    }
}
