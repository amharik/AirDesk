package com.airdesk.android

import android.app.Application
import android.content.Context
import android.util.Log
import com.airdesk.android.core.CoreFFISmoke
import com.airdesk.android.core.CoreCutoverAvailability
import com.airdesk.android.core.CoreCutoverStore
import com.airdesk.android.core.CoreEnvelopeSupport
import com.airdesk.android.core.CorePairingSupport
import com.airdesk.android.core.CoreSyncSupport
import com.airdesk.android.fabric.IrohFabricPeer
import com.airdesk.android.identity.DeviceIdentity
import com.airdesk.android.identity.DeviceIdentityStore
import com.airdesk.android.pairing.NonceStore
import com.airdesk.android.pairing.PairingService
import com.airdesk.android.pairing.PeerRegistry
import com.airdesk.android.pairing.SharedPreferencesKeyValueStore
import com.airdesk.android.sync.WorkspaceSyncBootstrap
import com.airdesk.android.sync.WorkspaceSyncKeyStore
import com.airdesk.android.sync.WorkspaceSyncManager
import computer.iroh.IrohAndroid
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

class AirDeskApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        IrohAndroid.installAndroidContext(this)
        if (BuildConfig.DEBUG) {
            val label = CoreFFISmoke.label()
            if (label == null) {
                Log.d("CoreFFISmoke", "shared core unavailable for this ABI; using native fallbacks")
            } else {
                Log.d(
                    "CoreFFISmoke",
                    "$label abi=${CoreFFISmoke.isCurrentAbiCompatible()}",
                )
            }
        }
    }

    val container: AppContainer by lazy { AppContainer(this) }
}

class AppContainer(context: Context) {
    private val prefs = context.applicationContext
        .getSharedPreferences("airdesk_state", Context.MODE_PRIVATE)
    private val keyValueStore = SharedPreferencesKeyValueStore(prefs)

    val identityStore = DeviceIdentityStore(context)
    val coreCutover = CoreCutoverStore(
        keyValueStore,
        CoreCutoverAvailability(
            envelope = CoreEnvelopeSupport.isAvailable,
            pairing = CorePairingSupport.isAvailable,
            sync = CoreSyncSupport.isAvailable,
        ),
    )
    val identity: DeviceIdentity by lazy { identityStore.loadOrCreate() }
    val peerRegistry = PeerRegistry(keyValueStore)
    val nonceStore = NonceStore(keyValueStore)
    val pairingService = PairingService(peerRegistry, nonceStore)
    val irohPeer: IrohFabricPeer by lazy { IrohFabricPeer(context) }

    val workspaceSync: WorkspaceSyncManager by lazy {
        WorkspaceSyncManager(
            cutover = coreCutover,
            keyValueStore = keyValueStore,
            scope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
        )
    }

    val workspaceSyncBootstrap: WorkspaceSyncBootstrap by lazy {
        WorkspaceSyncBootstrap(
            manager = workspaceSync,
            keyStore = WorkspaceSyncKeyStore(keyValueStore),
        )
    }
}
