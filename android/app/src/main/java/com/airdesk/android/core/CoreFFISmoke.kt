package com.airdesk.android.core

import com.airdesk.android.BuildConfig
import com.airdesk.core.coreAbiVersion
import com.airdesk.core.coreIsAbiCompatible
import com.airdesk.core.coreSmokeLabel

object CoreFFISmoke {
    private val status: Pair<String?, Boolean> by lazy {
        if (!BuildConfig.DEBUG) {
            null to false
        } else {
            runCatching {
                coreSmokeLabel() to coreIsAbiCompatible(coreAbiVersion())
            }.getOrElse {
                null to false
            }
        }
    }

    val isAvailable: Boolean get() = status.first != null

    fun label(): String? = status.first

    fun isCurrentAbiCompatible(): Boolean = status.second
}
