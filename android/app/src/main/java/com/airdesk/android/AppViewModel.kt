package com.airdesk.android

import android.Manifest
import android.app.Application
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.IBinder
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.airdesk.android.capabilities.CapabilityCatalog
import com.airdesk.android.capabilities.CapabilityDescriptor
import com.airdesk.android.core.CoreFeature
import com.airdesk.android.core.CoreFeaturePath
import com.airdesk.android.core.CoreFeatureSelection
import com.airdesk.android.identity.DeviceIdentity
import com.airdesk.android.pairing.AdPairChannelBinding
import com.airdesk.android.pairing.AdPairCodec
import com.airdesk.android.pairing.AdPairCoordinator
import com.airdesk.android.pairing.AdPairIrohTransport
import com.airdesk.android.pairing.AdPairWireSession
import com.airdesk.android.pairing.AndroidAdPairSigner
import com.airdesk.android.pairing.AndroidAdPairVerifier
import com.airdesk.android.pairing.LocalOffer
import com.airdesk.android.pairing.LocalOfferFactory
import com.airdesk.android.pairing.PairingResult
import com.airdesk.android.pairing.PeerRecord
import com.airdesk.android.protocol.AdfpProtocol
import com.airdesk.android.protocol.AdfpSelfTestResult
import com.airdesk.android.fabric.AndroidFabricService
import com.airdesk.android.remote.AndroidSSHService
import com.airdesk.android.remote.RemoteSSHContext
import com.airdesk.android.remote.RemoteSSHLease
import com.airdesk.android.remote.RemoteSSHLeaseRegistry
import com.airdesk.android.remote.RemoteSSHOperation
import com.airdesk.android.remote.RemoteSSHServiceController
import com.airdesk.android.remote.RemoteTerminalProfileDraft
import com.airdesk.android.workspace.DisplaySessionController
import com.airdesk.android.workspace.WindowProjectionRegistry
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class AppViewModel(application: Application) : AndroidViewModel(application) {
    private val container = (application as AirDeskApplication).container

    val displaySession = DisplaySessionController()
    val windowProjections = WindowProjectionRegistry()

    var coreCutover by mutableStateOf(container.coreCutover.snapshot())
        private set

    var fabricAvailabilityEnabled by mutableStateOf(
        application.getSharedPreferences("airdesk_state", Context.MODE_PRIVATE)
            .getBoolean(FABRIC_AVAILABILITY_ENABLED, false),
    )
        private set

    var remoteTerminalProfile by mutableStateOf(RemoteTerminalProfileDraft())
        private set
    var remoteTerminalService by mutableStateOf<RemoteSSHServiceController?>(null)
        private set
    var remoteTerminalLeaseId by mutableStateOf<String?>(null)
        private set
    var remoteTerminalMessage by mutableStateOf<String?>(null)
        private set
    private var remoteTerminalBound = false
    private val remoteTerminalConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val local = service as? AndroidSSHService.LocalBinder ?: return
            val controller = local.controller()
            val leaseId = remoteTerminalLeaseId
            if (leaseId != null && controller.terminal.lease(leaseId) == null) {
                remoteTerminalLeaseId = null
            }
            remoteTerminalService = controller
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            remoteTerminalService = null
            remoteTerminalLeaseId = null
        }

        override fun onBindingDied(name: ComponentName?) {
            remoteTerminalService = null
            remoteTerminalLeaseId = null
        }
    }

    var identity by mutableStateOf<DeviceIdentity?>(null)
        private set
    var identityError by mutableStateOf<String?>(null)
        private set
    var peers by mutableStateOf<List<PeerRecord>>(emptyList())
        private set
    var capabilities by mutableStateOf<List<CapabilityDescriptor>>(emptyList())
        private set
    var localOffer by mutableStateOf<LocalOffer?>(null)
        private set
    var pairingMessage by mutableStateOf<String?>(null)
        private set
    var pairingMessageIsError by mutableStateOf(false)
        private set
    var displayNameDraft by mutableStateOf("")
        private set
    val adfpVersion: String = AdfpProtocol.versionLabel()
    var lastEnvelopeSize by mutableStateOf<Int?>(null)
        private set
    var lastEnvelopeSha256 by mutableStateOf<String?>(null)
        private set
    var decodeSelfTest by mutableStateOf<AdfpSelfTestResult?>(null)
        private set

    init {
        runCatching { container.identity }
            .onSuccess { loaded ->
                identity = loaded
                displayNameDraft = loaded.displayName
                refreshPeers()
                refreshCapabilities()
                regenerateOffer()
            }
            .onFailure { error ->
                identityError = error.message ?: error::class.java.simpleName
                refreshCapabilities()
            }
        bindRemoteTerminalService()
    }

    fun ensureRemoteTerminalService() {
        if (remoteTerminalService == null) {
            bindRemoteTerminalService()
        }
    }

    fun refreshFabricAvailability() {
        fabricAvailabilityEnabled = getApplication<Application>()
            .getSharedPreferences("airdesk_state", Context.MODE_PRIVATE)
            .getBoolean(FABRIC_AVAILABILITY_ENABLED, false)
    }

    fun updateFabricAvailabilityEnabled(enabled: Boolean) {
        if (fabricAvailabilityEnabled == enabled) return
        fabricAvailabilityEnabled = enabled
        getApplication<Application>()
            .getSharedPreferences("airdesk_state", Context.MODE_PRIVATE)
            .edit()
            .putBoolean(FABRIC_AVAILABILITY_ENABLED, enabled)
            .apply()
        if (enabled) {
            AndroidFabricService.start(getApplication())
        } else {
            AndroidFabricService.stop(getApplication())
        }
    }

    fun applyRemoteTerminalProfile(
        draft: RemoteTerminalProfileDraft,
        authorize: Boolean,
    ): String? {
        if (draft.enabled) {
            runCatching { draft.configuration() }.getOrElse { error ->
                return error.message ?: "The remote terminal profile is invalid."
            }
        }
        remoteTerminalProfile = draft
        if (!draft.enabled) {
            remoteTerminalLeaseId?.let { leaseId ->
                remoteTerminalService?.terminal?.revokeLease(leaseId)
            }
            remoteTerminalLeaseId = null
            remoteTerminalMessage = "Remote terminal disabled."
            return null
        }
        if (authorize) {
            return authorizeRemoteTerminal()
        }
        remoteTerminalMessage =
            "Profile saved. Authorize this session before the terminal can connect."
        return null
    }

    fun authorizeRemoteTerminal(): String? {
        val profile = remoteTerminalProfile
        if (!profile.enabled) {
            return "Enable the remote terminal before authorizing it."
        }
        runCatching { profile.configuration() }.getOrElse { error ->
            return error.message ?: "The remote terminal profile is invalid."
        }
        val currentIdentity = identity ?: return "The device identity is not loaded."
        val controller = remoteTerminalService
            ?: return "The remote terminal service is not connected yet. Try again."
        val now = System.currentTimeMillis()
        remoteTerminalLeaseId?.let { existing ->
            controller.terminal.revokeLease(existing, "Replaced by a new authorization")
        }
        val lease = RemoteSSHLease(
            leaseId = UUID.randomUUID().toString(),
            capUri = RemoteSSHLeaseRegistry.CAPABILITY_URI,
            workspaceId = displaySession.snapshot().workspace,
            applicationId = REMOTE_TERMINAL_APPLICATION_ID,
            requesterDeviceId = currentIdentity.deviceId,
            sessionId = displaySession.sessionId,
            issuedAtEpochMillis = now,
            expiresAtEpochMillis = now + REMOTE_TERMINAL_LEASE_MILLIS,
            operations = RemoteSSHOperation.entries.toSet(),
            auditId = UUID.randomUUID().toString(),
        )
        return runCatching {
            controller.terminal.grantLease(lease)
            remoteTerminalLeaseId = lease.leaseId
            remoteTerminalMessage = "Authorized this session for the remote terminal."
            null
        }.getOrElse { error ->
            error.message ?: "The remote terminal could not be authorized."
        }
    }

    fun remoteTerminalConfiguration() = remoteTerminalProfile.configuration()

    fun remoteTerminalContext(): RemoteSSHContext = RemoteSSHContext(
        capUri = RemoteSSHLeaseRegistry.CAPABILITY_URI,
        workspaceId = displaySession.snapshot().workspace,
        applicationId = REMOTE_TERMINAL_APPLICATION_ID,
        requesterDeviceId = identity?.deviceId.orEmpty(),
        sessionId = displaySession.sessionId,
        leaseId = remoteTerminalLeaseId,
    )

    fun clearRemoteTerminalMessage() {
        remoteTerminalMessage = null
    }

    fun setCorePath(feature: CoreFeature, path: CoreFeaturePath): CoreFeatureSelection {
        val selection = container.coreCutover.set(feature, path)
        coreCutover = container.coreCutover.snapshot()
        return selection
    }

    fun coreCutoverTelemetry(): String = container.coreCutover.telemetry()

    fun refreshCapabilities() {
        val context = getApplication<Application>()
        val cameraHardware = context.packageManager
            .hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
        val cameraGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA,
        ) == PackageManager.PERMISSION_GRANTED
        capabilities = CapabilityCatalog.seed(
            providerDeviceId = identity?.deviceId.orEmpty(),
            cameraHardware = cameraHardware,
            cameraPermissionGranted = cameraGranted,
        )
    }

    fun refreshPeers() {
        peers = container.peerRegistry.all()
    }

    fun regenerateOffer() {
        val current = identity ?: return
        val generated = LocalOfferFactory.create(
            identity = current,
            capabilities = capabilities.map { it.capUri },
            nowEpochSeconds = System.currentTimeMillis() / 1000L,
        )
        localOffer = generated
        generated.canonical?.let { canonical ->
            lastEnvelopeSize = canonical.bytes.size
            lastEnvelopeSha256 = canonical.sha256Hex
            decodeSelfTest = AdfpProtocol.selfTest(canonical)
        }
    }

    fun updateDisplayNameDraft(value: String) {
        displayNameDraft = value
    }

    fun saveDisplayName() {
        val trimmed = displayNameDraft.trim()
        if (trimmed.isEmpty()) {
            pairingMessage = "Display name cannot be empty"
            pairingMessageIsError = true
            return
        }
        runCatching { container.identityStore.setDisplayName(trimmed) }
            .onSuccess { saved ->
                identity = identity?.copy(displayName = saved)
                displayNameDraft = saved
                pairingMessage = "Display name saved"
                pairingMessageIsError = false
            }
            .onFailure {
                pairingMessage = "Could not save display name"
                pairingMessageIsError = true
            }
    }

    fun acceptPeerOffer(text: String, label: String) {
        val result = container.pairingService.accept(
            text = text,
            ownDeviceId = identity?.deviceId,
            label = label,
        )
        when (result) {
            is PairingResult.Accepted -> {
                pairingMessage = "Peer offer validated and added to the local registry"
                pairingMessageIsError = false
                refreshPeers()
            }
            is PairingResult.Rejected -> {
                pairingMessage = "${result.error}: ${result.message}"
                pairingMessageIsError = true
            }
        }
    }

    fun clearPairingMessage() {
        pairingMessage = null
    }

    fun revokePeer(deviceId: String) {
        val revoked = container.peerRegistry.revoke(
            deviceId,
            System.currentTimeMillis() / 1000L,
        )
        pairingMessage = if (revoked) {
            "Peer revoked locally"
        } else {
            "Peer not found"
        }
        pairingMessageIsError = !revoked
        refreshPeers()
    }

    var irohCode by mutableStateOf<String?>(null)
        private set
    var irohShortAuthenticationString by mutableStateOf<String?>(null)
        private set
    var irohStatus by mutableStateOf("Ready to pair.")
        private set
    var irohStatusIsError by mutableStateOf(false)
        private set
    var irohRoleLabel by mutableStateOf<String?>(null)
        private set
    var irohPairingComplete by mutableStateOf(false)
        private set
    var irohConfirming by mutableStateOf(false)
        private set

    private var irohTransport: AdPairIrohTransport? = null
    private var irohPairingJob: Job? = null
    private var irohOperationId = 0L

    fun startIrohHost() {
        val current = identity ?: return
        cancelIrohPairing()
        val operationId = irohOperationId
        irohRoleLabel = "Host"
        irohStatus = "Getting a QR invite ready…"
        irohStatusIsError = false
        irohPairingJob = viewModelScope.launch {
            try {
                val endpoint = container.irohPeer.start()
                if (operationId != irohOperationId) return@launch
                val session = AdPairWireSession(
                    AdPairWireSession.Role.HOST,
                    pairingCoordinator(current, AdPairCoordinator.Role.INITIATOR),
                )
                val transport = AdPairIrohTransport(session, container.irohPeer)
                if (operationId != irohOperationId) {
                    transport.close()
                    return@launch
                }
                irohTransport = transport
                val challenge = withContext(Dispatchers.Default) {
                    session.startHost(
                        mode = AdPairCodec.MODE_QR_SECRET,
                        channelBinding = AdPairChannelBinding("iroh-endpoint", endpoint.endpointId),
                        endpointHint = endpoint.ticket,
                        capabilities = capabilities.map { it.capUri },
                    )
                }
                if (operationId != irohOperationId) {
                    transport.close()
                    return@launch
                }
                irohCode = challenge.serialized
                irohShortAuthenticationString = null
                irohStatus = "Waiting for the other device to scan the invite."
                transport.accept { updated -> refreshIrohState(updated, operationId) }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                reportIrohError(error, operationId)
            }
        }
    }

    fun joinIrohPairing(code: String, pin: String? = null) {
        val current = identity ?: return
        cancelIrohPairing()
        val operationId = irohOperationId
        irohRoleLabel = "Controller"
        irohStatus = "Connecting…"
        irohStatusIsError = false
        irohPairingJob = viewModelScope.launch {
            try {
                val normalizedCode = code.trim()
                val parsed = withContext(Dispatchers.Default) {
                    AdPairCodec.parse(
                        normalizedCode,
                        nowEpochMillis = System.currentTimeMillis(),
                        localDeviceId = current.deviceId,
                    )
                }
                if (operationId != irohOperationId) return@launch
                if (parsed.mode == AdPairCodec.MODE_PIN && pin == null) {
                    irohRoleLabel = null
                    irohStatus = "This older invite needs its six-digit PIN. Enter it under Advanced details."
                    irohStatusIsError = false
                    return@launch
                }
                val binding = parsed.offer.channelBinding
                require(binding.kind == "iroh-endpoint") { "pairing code does not use an Iroh endpoint binding" }
                val ticket = parsed.offer.endpointHint
                    ?: error("pairing code does not include an Iroh ticket")
                val endpoint = container.irohPeer.start()
                if (operationId != irohOperationId) return@launch
                val session = AdPairWireSession(
                    AdPairWireSession.Role.CONTROLLER,
                    pairingCoordinator(current, AdPairCoordinator.Role.RESPONDER),
                )
                val response = withContext(Dispatchers.Default) {
                    session.join(
                        code = normalizedCode,
                        pin = pin,
                        endpointHint = endpoint.ticket,
                        capabilities = capabilities.map { it.capUri },
                    )
                }
                if (operationId != irohOperationId) return@launch
                val transport = AdPairIrohTransport(session, container.irohPeer)
                irohTransport = transport
                irohCode = null
                irohShortAuthenticationString = null
                transport.connect(
                    ticket = ticket,
                    expectedEndpointId = binding.value,
                    initialMessage = response,
                ) { updated -> refreshIrohState(updated, operationId) }
                if (operationId == irohOperationId) refreshIrohState(transport, operationId)
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                reportIrohError(error, operationId)
            }
        }
    }

    fun confirmIrohShortAuthenticationString() {
        if (irohConfirming || irohPairingComplete) return
        val transport = irohTransport ?: return
        val displayedCode = irohShortAuthenticationString ?: return
        val operationId = irohOperationId
        irohConfirming = true
        irohStatus = "Verifying pairing and saving the sync key…"
        irohStatusIsError = false
        viewModelScope.launch {
            val confirmation = runCatching {
                val keys = withContext(Dispatchers.Default) {
                    transport.confirmShortAuthenticationString(displayedCode)
                }
                withContext(Dispatchers.IO) {
                    container.workspaceSyncBootstrap.storePairingSyncKey(keys.transport.bytes)
                }
            }
            if (operationId != irohOperationId) return@launch
            irohConfirming = false
            if (confirmation.isSuccess) {
                completeIrohPairing("Paired and trusted.")
            } else if (transport.state == AdPairWireSession.State.COMPLETED) {
                completeIrohPairing(
                    "Paired and trusted, but workspace sync setup failed: " +
                        (confirmation.exceptionOrNull()?.message ?: "unknown error"),
                    isError = true,
                )
            } else {
                reportIrohError(
                    confirmation.exceptionOrNull() ?: IllegalStateException("Pairing confirmation failed."),
                    operationId,
                )
            }
        }
    }

    fun prepareAnotherIrohPairing() {
        if (!irohPairingComplete) return
        irohPairingComplete = false
        irohStatus = "Ready to pair."
        irohStatusIsError = false
    }

    private fun completeIrohPairing(status: String, isError: Boolean = false) {
        irohOperationId += 1
        irohPairingJob?.cancel()
        irohPairingJob = null
        irohTransport?.close()
        irohTransport = null
        irohPairingComplete = true
        irohCode = null
        irohShortAuthenticationString = null
        irohRoleLabel = null
        irohStatus = status
        irohStatusIsError = isError
        refreshPeers()
    }

    fun cancelIrohPairing() {
        irohOperationId += 1
        irohPairingJob?.cancel()
        irohPairingJob = null
        irohTransport?.close()
        irohTransport = null
        irohCode = null
        irohShortAuthenticationString = null
        irohRoleLabel = null
        irohPairingComplete = false
        irohConfirming = false
        irohStatus = "Pairing cancelled."
        irohStatusIsError = false
    }

    override fun onCleared() {
        irohOperationId += 1
        irohPairingJob?.cancel()
        irohPairingJob = null
        if (remoteTerminalBound) {
            runCatching {
                getApplication<Application>().unbindService(remoteTerminalConnection)
            }
            remoteTerminalBound = false
        }
        remoteTerminalService = null
        irohTransport?.close()
        irohTransport = null
        super.onCleared()
    }

    private fun bindRemoteTerminalService() {
        if (remoteTerminalBound) return
        val application = getApplication<Application>()
        val intent = Intent(application, AndroidSSHService::class.java)
        remoteTerminalBound = runCatching {
            application.bindService(intent, remoteTerminalConnection, Context.BIND_AUTO_CREATE)
        }.getOrDefault(false)
    }

    private fun pairingCoordinator(
        current: DeviceIdentity,
        role: AdPairCoordinator.Role,
    ): AdPairCoordinator = AdPairCoordinator(
        role = role,
        deviceId = current.deviceId,
        publicKey = current.publicKeyBase64Url,
        signer = AndroidAdPairSigner(container.identityStore),
        verifier = AndroidAdPairVerifier(),
        registry = container.peerRegistry,
        peerDisplayLabel = null,
    )

    private fun refreshIrohState(transport: AdPairIrohTransport, operationId: Long) {
        viewModelScope.launch {
            if (operationId != irohOperationId || transport !== irohTransport) return@launch
            irohShortAuthenticationString = transport.shortAuthenticationString
            irohStatus = when (transport.state) {
                AdPairWireSession.State.AWAITING_USER_VERIFICATION ->
                    "Pairing transcript verified; compare the 6-digit code on both devices."
                AdPairWireSession.State.COMPLETED -> "Direct pairing complete"
                AdPairWireSession.State.FAILED ->
                    "Pairing failed: ${transport.lastError ?: "unknown error"}"
                AdPairWireSession.State.WAITING_FOR_CONTROLLER ->
                    "Waiting for the other device to join over Iroh..."
                AdPairWireSession.State.AWAITING_SHARE,
                AdPairWireSession.State.AWAITING_VERIFIER_RESPONSE,
                AdPairWireSession.State.AWAITING_INITIATOR_FINISH,
                -> "Exchanging authenticated pairing messages over Iroh..."
                AdPairWireSession.State.IDLE -> "Iroh pairing idle"
            }
            irohStatusIsError = transport.state == AdPairWireSession.State.FAILED
            if (transport.state == AdPairWireSession.State.COMPLETED) {
                refreshPeers()
            }
        }
    }

    private fun reportIrohError(error: Throwable, operationId: Long) {
        if (operationId != irohOperationId || error is CancellationException) return
        irohStatus = error.message ?: error.javaClass.simpleName
        irohStatusIsError = true
    }

    companion object {
        private const val FABRIC_AVAILABILITY_ENABLED = "fabric_availability_enabled"
        private const val REMOTE_TERMINAL_APPLICATION_ID = "terminal"
        private const val REMOTE_TERMINAL_LEASE_MILLIS = 8L * 60 * 60 * 1_000
    }
}
