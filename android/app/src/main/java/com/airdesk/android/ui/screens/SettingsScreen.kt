package com.airdesk.android.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.core.content.ContextCompat
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.airdesk.android.AppViewModel
import com.airdesk.android.BuildConfig
import com.airdesk.android.ui.components.LabeledValue
import com.airdesk.android.ui.components.MelonMark
import com.airdesk.android.ui.components.ScreenHeader
import com.airdesk.android.ui.components.SectionCard

private enum class SettingsPage {
    ROOT,
    ABILITIES,
    HELP,
}

@Composable
fun SettingsScreen(viewModel: AppViewModel) {
    var page by rememberSaveable { mutableStateOf(SettingsPage.ROOT.name) }
    var showRemoteSettings by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        viewModel.ensureRemoteTerminalService()
        viewModel.refreshFabricAvailability()
    }

    when (SettingsPage.valueOf(page)) {
        SettingsPage.ROOT -> SettingsRoot(
            viewModel = viewModel,
            onOpenAbilities = { page = SettingsPage.ABILITIES.name },
            onOpenHelp = { page = SettingsPage.HELP.name },
            onOpenRemote = { showRemoteSettings = true },
        )

        SettingsPage.ABILITIES -> CapabilitiesScreen(
            viewModel = viewModel,
            onBack = { page = SettingsPage.ROOT.name },
        )

        SettingsPage.HELP -> DiagnosticsScreen(
            viewModel = viewModel,
            onBack = { page = SettingsPage.ROOT.name },
        )
    }

    if (showRemoteSettings) {
        RemoteTerminalSettingsDialog(
            profile = viewModel.remoteTerminalProfile,
            status = viewModel.remoteTerminalMessage,
            leaseAuthorized = viewModel.remoteTerminalLeaseId != null,
            serviceConnected = viewModel.remoteTerminalService != null,
            onDismiss = {
                showRemoteSettings = false
                viewModel.clearRemoteTerminalMessage()
            },
            onApply = { draft, authorize ->
                viewModel.applyRemoteTerminalProfile(draft, authorize)
            },
            onAuthorize = { viewModel.authorizeRemoteTerminal() },
        )
    }
}

@Composable
private fun SettingsRoot(
    viewModel: AppViewModel,
    onOpenAbilities: () -> Unit,
    onOpenHelp: () -> Unit,
    onOpenRemote: () -> Unit,
) {
    val context = LocalContext.current
    var enableAfterNotificationPermission by remember { mutableStateOf(false) }
    val notificationPermissionRequest = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted && enableAfterNotificationPermission) {
            viewModel.updateFabricAvailabilityEnabled(true)
        }
        enableAfterNotificationPermission = false
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        ScreenHeader(
            title = "Settings",
            subtitle = "Choose how AirDesk works.",
        )

        SectionCard(title = "This device") {
            LabeledValue(
                label = "Name",
                value = viewModel.identity?.displayName?.takeIf { it.isNotBlank() } ?: "This device",
            )
        }

        SectionCard(title = "Device fabric") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Keep this device available", style = MaterialTheme.typography.titleMedium)
                    Text(
                        if (viewModel.fabricAvailabilityEnabled) {
                            "On · foreground service"
                        } else {
                            "Off · endpoint stops with the app"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(
                    checked = viewModel.fabricAvailabilityEnabled,
                    onCheckedChange = { enabled ->
                        if (enabled && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                            ContextCompat.checkSelfPermission(
                                context,
                                Manifest.permission.POST_NOTIFICATIONS,
                            ) != PackageManager.PERMISSION_GRANTED
                        ) {
                            enableAfterNotificationPermission = true
                            notificationPermissionRequest.launch(Manifest.permission.POST_NOTIFICATIONS)
                        } else {
                            viewModel.updateFabricAvailabilityEnabled(enabled)
                        }
                    },
                )
            }
            Text(
                "When on, Android keeps the direct-only Iroh endpoint running in a foreground service and shows a persistent notification. Android can still limit or stop background work.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        SectionCard(title = "Help") {
            SettingsNavRow(
                icon = Icons.AutoMirrored.Filled.List,
                title = "Device abilities",
                detail = "See what this device can do.",
                onClick = onOpenAbilities,
            )
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            SettingsNavRow(
                icon = Icons.Filled.Info,
                title = "Help & diagnostics",
                detail = "Share a report with support.",
                onClick = onOpenHelp,
            )
        }

        SectionCard(title = "Remote access") {
            SettingsNavRow(
                icon = Icons.Filled.Settings,
                title = "Remote terminal",
                detail = if (viewModel.remoteTerminalProfile.enabled) {
                    "On · ${viewModel.remoteTerminalProfile.destination}"
                } else {
                    "Connect to a computer with SSH."
                },
                onClick = onOpenRemote,
            )
        }

        SectionCard(title = "About") {
            Row(
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                MelonMark(36.dp)
                Column(modifier = Modifier.weight(1f)) {
                    Text("AirDesk", style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Version ${BuildConfig.VERSION_NAME}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun SettingsNavRow(
    icon: ImageVector,
    title: String,
    detail: String,
    onClick: () -> Unit,
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                Text(
                    detail,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}
