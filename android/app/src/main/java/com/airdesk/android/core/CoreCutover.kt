package com.airdesk.android.core

import com.airdesk.android.pairing.KeyValueStore
import com.airdesk.core.coreAdfpEncode
import com.airdesk.core.coreSpake2plusRegistrationRecord
import com.airdesk.core.coreSyncMergeSnapshots

enum class CoreFeature(val storageKey: String, val label: String) {
    MOVEMENT("airdesk.core.movement", "Pointer movement"),
    ENVELOPE("airdesk.core.envelope", "ADFP envelope"),
    PAIRING("airdesk.core.pairing", "Pairing"),
    SYNC("airdesk.core.sync", "Workspace sync"),
}

enum class CoreFeaturePath(val storageValue: String, val label: String) {
    NATIVE("native", "Native"),
    CORE("core", "Shared core"),
}

enum class CoreFallbackReason(val storageValue: String, val label: String) {
    NONE("none", "Ready"),
    BINDING_UNAVAILABLE("binding-unavailable", "Binding not exported"),
    INDEPENDENT_REVIEW_REQUIRED("independent-review-required", "Independent review required"),
    FIXTURE_MIGRATION_PENDING("fixture-migration-pending", "Fixture migration pending"),
}

data class CoreFeatureSelection(
    val feature: CoreFeature,
    val requested: CoreFeaturePath,
    val active: CoreFeaturePath,
    val reason: CoreFallbackReason,
) {
    val isFallback: Boolean get() = requested != active
    val telemetry: String
        get() = "${feature.storageKey.substringAfterLast('.')}=${active.storageValue} " +
            "requested=${requested.storageValue} reason=${reason.storageValue}"
}

data class CoreCutoverAvailability(
    val movement: Boolean = false,
    val envelope: Boolean = false,
    val pairing: Boolean = false,
    val sync: Boolean = false,
)

object CoreEnvelopeSupport {
    val isAvailable: Boolean by lazy {
        runCatching { coreAdfpEncode(PROBE_ENVELOPE_JSON, 0uL) }.isSuccess
    }

    private const val PROBE_ENVELOPE_JSON =
        """{"header":{"messageId":"probe","senderDeviceId":"probe","senderRole":1,"expiresAt":"9223372036854775807"},""" +
            """"payloadType":"ControlMessage","payload":{"version":1,"type":0,"sessionId":"probe","generation":0,"seq":0,"timestamp":"0","width":0,"height":0}}"""
}

object CoreSyncSupport {
    val isAvailable: Boolean by lazy {
        runCatching {
            coreSyncMergeSnapshots(PROBE_LOCAL_SNAPSHOT, PROBE_REMOTE_SNAPSHOT)
        }.isSuccess
    }

    private const val PROBE_LOCAL_SNAPSHOT =
        """{"workspaceId":"probe","hostEpoch":1,"workspaceSeq":1,"revision":1,"fields":{"probe.field":{"value":1,"revision":1,"deviceId":"probe"}},"metadata":[{"path":"probe.field","merge":"lww","sinceSchemaVersion":1}]}"""
    private const val PROBE_REMOTE_SNAPSHOT =
        """{"workspaceId":"probe","hostEpoch":1,"workspaceSeq":2,"revision":2,"fields":{"probe.field":{"value":2,"revision":1,"deviceId":"remote"}},"metadata":[{"path":"probe.field","merge":"lww","sinceSchemaVersion":1}]}"""
}

object CorePairingSupport {
    val isAvailable: Boolean by lazy {
        runCatching {
            val w1 = ByteArray(32)
            w1[0] = 2
            coreSpake2plusRegistrationRecord(w1)
        }.isSuccess
    }
}

object CoreCutoverPolicy {
    fun resolve(
        feature: CoreFeature,
        requested: CoreFeaturePath,
        availability: CoreCutoverAvailability = CoreCutoverAvailability(),
    ): CoreFeatureSelection {
        if (requested == CoreFeaturePath.NATIVE) {
            return CoreFeatureSelection(feature, requested, CoreFeaturePath.NATIVE, CoreFallbackReason.NONE)
        }
        val reason = when (feature) {
            CoreFeature.MOVEMENT ->
                if (availability.movement) null else CoreFallbackReason.BINDING_UNAVAILABLE
            CoreFeature.ENVELOPE -> if (availability.envelope) null else CoreFallbackReason.BINDING_UNAVAILABLE
            CoreFeature.PAIRING -> if (availability.pairing) null else CoreFallbackReason.BINDING_UNAVAILABLE
            CoreFeature.SYNC -> if (availability.sync) null else CoreFallbackReason.BINDING_UNAVAILABLE
        }
        return CoreFeatureSelection(
            feature = feature,
            requested = requested,
            active = if (reason == null) CoreFeaturePath.CORE else CoreFeaturePath.NATIVE,
            reason = reason ?: CoreFallbackReason.NONE,
        )
    }
}

class CoreCutoverStore(
    private val store: KeyValueStore,
    private val availability: CoreCutoverAvailability = CoreCutoverAvailability(),
) {
    private val requested = CoreFeature.entries.associateWith { feature ->
        store.getString(feature.storageKey)
            ?.let { value -> CoreFeaturePath.entries.firstOrNull { it.storageValue == value } }
            ?: if (feature == CoreFeature.MOVEMENT) CoreFeaturePath.NATIVE else CoreFeaturePath.CORE
    }.toMutableMap()

    fun get(feature: CoreFeature): CoreFeatureSelection =
        CoreCutoverPolicy.resolve(feature, requested.getValue(feature), availability)

    fun set(feature: CoreFeature, path: CoreFeaturePath): CoreFeatureSelection {
        requested[feature] = path
        store.putString(feature.storageKey, path.storageValue)
        return get(feature)
    }

    fun snapshot(): List<CoreFeatureSelection> = CoreFeature.entries.map(::get)

    fun telemetry(): String = snapshot().joinToString(";") { it.telemetry }
}
