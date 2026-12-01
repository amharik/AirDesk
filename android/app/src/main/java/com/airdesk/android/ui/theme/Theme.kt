package com.airdesk.android.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val MelonRind = Color(0xFF2F6B3C)
val MelonLeaf = Color(0xFF74B84F)
val MelonFlesh = Color(0xFFF0786A)
val MelonSeed = Color(0xFF231713)
val Paper = Color(0xFFF0E9DA)
val Ink = Color(0xFF071315)
val InkElevated = Color(0xFF0E2022)
val Hull = Color(0xFF152A2C)
val SignalAmber = Color(0xFFE9A33F)
val SeaGlass = Color(0xFF7AC9B8)

private val SignalColors = darkColorScheme(
    primary = SignalAmber,
    onPrimary = MelonSeed,
    primaryContainer = Color(0xFF3A2A12),
    onPrimaryContainer = Paper,
    secondary = SeaGlass,
    onSecondary = Ink,
    secondaryContainer = Color(0xFF173A35),
    onSecondaryContainer = Paper,
    tertiary = Color(0xFF9BAED8),
    onTertiary = Ink,
    background = Ink,
    onBackground = Paper,
    surface = InkElevated,
    onSurface = Paper,
    surfaceVariant = Hull,
    onSurfaceVariant = Color(0xB3F0E9DA),
    outline = Color(0x33F0E9DA),
    outlineVariant = Color(0x21F0E9DA),
    error = Color(0xFFE06A53),
    onError = Ink,
)

private val AirDeskTypography = Typography(
    displayLarge = TextStyle(
        fontFamily = FontFamily.Serif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 48.sp,
        lineHeight = 52.sp,
    ),
    displayMedium = TextStyle(
        fontFamily = FontFamily.Serif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 40.sp,
        lineHeight = 44.sp,
    ),
    headlineMedium = TextStyle(
        fontFamily = FontFamily.Serif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 30.sp,
        lineHeight = 36.sp,
    ),
    titleLarge = TextStyle(
        fontFamily = FontFamily.Serif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 22.sp,
        lineHeight = 28.sp,
    ),
    titleMedium = TextStyle(
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp,
        lineHeight = 22.sp,
    ),
    bodyLarge = TextStyle(
        fontSize = 16.sp,
        lineHeight = 24.sp,
    ),
    bodyMedium = TextStyle(
        fontSize = 14.sp,
        lineHeight = 21.sp,
    ),
    labelLarge = TextStyle(
        fontWeight = FontWeight.Medium,
        fontSize = 14.sp,
        lineHeight = 20.sp,
    ),
    labelSmall = TextStyle(
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        lineHeight = 15.sp,
    ),
)

private val AirDeskShapes = Shapes(
    small = RoundedCornerShape(11.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(22.dp),
)

@Composable
fun AirDeskTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = SignalColors,
        typography = AirDeskTypography,
        shapes = AirDeskShapes,
        content = content,
    )
}
