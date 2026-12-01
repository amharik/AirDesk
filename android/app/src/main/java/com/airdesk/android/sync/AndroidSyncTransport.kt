package com.airdesk.android.sync

import com.airdesk.android.fabric.FabricConnection
import com.airdesk.android.fabric.FabricIncoming
import com.airdesk.android.fabric.IrohFabricChannel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.mapNotNull

interface SyncTransport {
    val incoming: Flow<ByteArray>

    suspend fun send(payload: ByteArray): Boolean
}

class FabricSyncTransport(
    private val connection: FabricConnection,
) : SyncTransport {
    override val incoming: Flow<ByteArray> = connection.incoming.mapNotNull { message ->
        (message as? FabricIncoming.Reliable)
            ?.takeIf { it.channel == IrohFabricChannel.SYNC }
            ?.payload
    }

    override suspend fun send(payload: ByteArray): Boolean = try {
        connection.sendReliable(IrohFabricChannel.SYNC, payload)
        true
    } catch (error: Exception) {
        false
    }
}
