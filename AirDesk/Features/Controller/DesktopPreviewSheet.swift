import SwiftUI
import UIKit

private enum PreviewInputMode {
    case direct
    case pointer

    var icon: String {
        switch self {
        case .direct: return "hand.tap"
        case .pointer: return "cursorarrow"
        }
    }

    var title: String {
        switch self {
        case .direct: return "Touch"
        case .pointer: return "Pointer"
        }
    }

    var hint: String {
        switch self {
        case .direct: return "Tap to click · two fingers to scroll"
        case .pointer: return "Drag to move · tap to click · two fingers to scroll"
        }
    }

    var nextTitle: String {
        switch self {
        case .direct: return "Switch to pointer mode"
        case .pointer: return "Switch to touch mode"
        }
    }
}

struct DesktopPreviewSheet: View {
    @EnvironmentObject private var environment: AppEnvironment
    @EnvironmentObject private var session: SessionCoordinator
    @EnvironmentObject private var settings: AppSettings
    @Environment(\.dismiss) private var dismiss

    @State private var inputMode: PreviewInputMode = .direct
    @State private var trackpadVisible = false
    @State private var isKeyboardActive = false
    @State private var keyboardFocusToken = 0
    @State private var showHint = true

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if session.canShowPreview {
                workspace
            } else {
                AirDeskBackground(intensity: 0.7)
                    .ignoresSafeArea()

                unavailable
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }

            PreviewKeyboardCapture(
                isActive: isKeyboardActive,
                focusRequest: keyboardFocusToken,
                onText: { session.sendText($0) },
                onBackspace: { session.sendKey("Backspace", code: "Backspace") },
                onReturn: { session.sendKey("Enter", code: "Enter") }
            )
            .frame(width: 1, height: 1)
            .opacity(0.01)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if session.canShowPreview {
                bottomPanel
            }
        }
        .overlay(alignment: .topTrailing) {
            closeButton
        }
        .statusBarHidden(true)
        .persistentSystemOverlays(.hidden)
        .animation(.easeOut(duration: 0.18), value: trackpadVisible)
        .animation(.easeOut(duration: 0.18), value: isKeyboardActive)
        .animation(.easeOut(duration: 0.18), value: showHint)
        .onChange(of: session.previewKeyboardShowRequest) { _, _ in
            keyboardFocusToken += 1
            isKeyboardActive = true
        }
        .onChange(of: session.previewKeyboardDismissRequest) { _, _ in
            isKeyboardActive = false
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            if isKeyboardActive {
                isKeyboardActive = false
            }
        }
        .onAppear {
            environment.diagnostics.mark("preview.present")
            session.setNativeInputCaptured(false)
            session.setPreviewKeyboardRouting(true)
        }
        .onDisappear {
            isKeyboardActive = false
            session.setPreviewKeyboardRouting(false)
        }
        .task {
            guard settings.showInteractionHints else {
                showHint = false
                return
            }
            try? await Task.sleep(nanoseconds: 3_600_000_000)
            guard !Task.isCancelled else { return }
            withAnimation { showHint = false }
        }
    }

    private var workspace: some View {
        GeometryReader { proxy in
            ZStack {
                DesktopPreviewSurface(surface: session.desktopSurface)
                    .ignoresSafeArea()

                if inputMode == .direct {
                    PreviewDirectTouchView { action in
                        session.handleCursor(action, viewport: proxy.size)
                    }
                    .ignoresSafeArea()
                    .accessibilityIdentifier("Preview input surface")
                } else {
                    AirCursorView(
                        onAction: { action in
                            session.handleCursor(action, viewport: proxy.size)
                        },
                        showsHints: false
                    )
                    .ignoresSafeArea()
                    .accessibilityIdentifier("Preview input surface")
                }
            }
        }
    }

    private var closeButton: some View {
        Button {
            dismiss()
        } label: {
            Image(systemName: "xmark")
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(Color.white.opacity(0.86))
                .frame(width: 44, height: 44)
                .background {
                    Circle()
                        .fill(.ultraThinMaterial)
                        .overlay {
                            Circle().strokeBorder(Color.white.opacity(0.14), lineWidth: 0.7)
                        }
                }
        }
        .buttonStyle(.plain)
        .padding(.top, 8)
        .padding(.trailing, 14)
        .accessibilityLabel("Close preview")
    }

    private var bottomPanel: some View {
        VStack(spacing: 10) {
            if showHint, settings.showInteractionHints, !isKeyboardActive {
                hintPill
                    .transition(.opacity.combined(with: .scale(scale: 0.96)))
            }

            if trackpadVisible, !isKeyboardActive {
                trackpadPanel
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }

            controlBar
        }
        .frame(maxWidth: DeviceContext.isPad ? 720 : .infinity)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 12)
        .padding(.bottom, 6)
    }

    private var hintPill: some View {
        HStack(spacing: 7) {
            Image(systemName: "hand.point.up.left")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(ADTheme.accent)
            Text(inputMode.hint)
                .font(.system(size: 11, weight: .medium, design: .monospaced))
                .foregroundStyle(Color.white.opacity(0.76))
        }
        .padding(.horizontal, 13)
        .frame(height: 34)
        .background {
            Capsule()
                .fill(Color.black.opacity(0.62))
                .overlay {
                    Capsule().strokeBorder(Color.white.opacity(0.12), lineWidth: 0.7)
                }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private var controlBar: some View {
        HStack(spacing: 2) {
            previewControl(
                title: inputMode.title,
                icon: inputMode.icon,
                active: false,
                accessibilityLabel: inputMode.title,
                accessibilityHint: inputMode.nextTitle
            ) {
                inputMode = inputMode == .direct ? .pointer : .direct
            }

            controlDivider

            previewControl(
                title: "Trackpad",
                icon: "rectangle.and.hand.point.up.left",
                active: trackpadVisible,
                accessibilityLabel: "Trackpad",
                accessibilityHint: trackpadVisible ? "Hide the precision trackpad" : "Show a precision trackpad"
            ) {
                isKeyboardActive = false
                trackpadVisible.toggle()
            }

            controlDivider

            previewControl(
                title: "Keyboard",
                icon: "keyboard",
                active: isKeyboardActive,
                accessibilityLabel: isKeyboardActive ? "Hide keyboard" : "Show keyboard",
                accessibilityHint: isKeyboardActive ? "Hide the keyboard" : "Type on the remote desktop"
            ) {
                trackpadVisible = false
                keyboardFocusToken += 1
                isKeyboardActive.toggle()
            }
        }
        .padding(4)
        .background {
            Capsule()
                .fill(Color.black.opacity(0.72))
                .overlay {
                    Capsule().strokeBorder(Color.white.opacity(0.12), lineWidth: 0.8)
                }
                .shadow(color: .black.opacity(0.45), radius: 18, y: 8)
        }
        .frame(maxWidth: 340)
    }

    private var controlDivider: some View {
        Rectangle()
            .fill(Color.white.opacity(0.12))
            .frame(width: 0.7, height: 24)
            .accessibilityHidden(true)
    }

    private func previewControl(
        title: String,
        icon: String,
        active: Bool,
        accessibilityLabel: String,
        accessibilityHint: String,
        action: @escaping () -> Void
    ) -> some View {
        Button {
            Haptics.shared.tap()
            action()
        } label: {
            VStack(spacing: 2) {
                Image(systemName: icon)
                    .font(.system(size: 15, weight: .medium))
                Text(title)
                    .font(.system(size: 9.5, weight: .medium, design: .monospaced))
            }
            .foregroundStyle(active ? Color(hex: 0x04131A) : Color.white.opacity(0.84))
            .frame(maxWidth: .infinity, minHeight: 46)
            .background {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(active ? AnyShapeStyle(ADTheme.accentGradient()) : AnyShapeStyle(Color.clear))
            }
            .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(accessibilityLabel)
        .accessibilityHint(accessibilityHint)
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    private var trackpadPanel: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: "rectangle.and.hand.point.up.left")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(ADTheme.accent)
                Text("PRECISION TRACKPAD")
                    .font(.system(size: 9, weight: .bold, design: .monospaced))
                    .tracking(0.7)
                    .foregroundStyle(ADTheme.textSecondary)
                Spacer()
                Text("TAP · DRAG · SCROLL")
                    .font(.system(size: 8.5, weight: .medium, design: .monospaced))
                    .foregroundStyle(ADTheme.textTertiary)
            }
            .padding(.horizontal, 16)
            .padding(.top, 11)
            .padding(.bottom, 8)

            MacTrackpadView(
                onAction: { action, viewport in
                    session.handleCursor(action, viewport: viewport)
                },
                showsHints: settings.showInteractionHints
            )
            .padding(.horizontal, 10)
            .padding(.bottom, 10)
        }
        .frame(height: DeviceContext.isPad ? 226 : 172)
        .background {
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(Color.black.opacity(0.72))
                .overlay {
                    RoundedRectangle(cornerRadius: 20, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.12), lineWidth: 0.8)
                }
                .shadow(color: .black.opacity(0.35), radius: 18, y: 8)
        }
    }

    private var unavailable: some View {
        VStack(spacing: 14) {
            Image(systemName: session.displayModeUnavailableIcon)
                .font(.system(size: 36, weight: .light))
                .foregroundStyle(ADTheme.textTertiary)
            Text("Preview unavailable")
                .font(.system(size: 20, weight: .semibold, design: .rounded))
                .foregroundStyle(.white)
            Text("The desktop is rendering on the active display. Close this preview and use the Air Cursor.")
                .font(.system(size: 13))
                .foregroundStyle(ADTheme.textSecondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 300)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 60)
    }
}

extension SessionCoordinator {
    var displayModeUnavailableIcon: String {
        effectiveMode == .cast ? "airplayvideo" : "rectangle.on.rectangle"
    }
}
