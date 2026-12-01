import SwiftUI
import UIKit

final class PreviewDirectTouchUIView: UIView {
    var onAction: ((CursorAction) -> Void)?

    private enum TrackingState {
        case idle
        case pending
        case moving
        case dragging
        case scrolling
    }

    private var state: TrackingState = .idle
    private var touch: UITouch?
    private var lastPoint: CGPoint = .zero
    private var startTime: TimeInterval = 0
    private var movedDistance: CGFloat = 0
    private var lastTapTime: TimeInterval = -1
    private var lastTapPoint: CGPoint = .zero
    private var scrollLastCentroid: CGPoint = .zero
    private var scrollDistance: CGFloat = 0
    private var scrollStartTime: TimeInterval = 0
    private var longPressTimer: Timer?

    private let tapSlop: CGFloat = 9
    private let dragArmDelay: TimeInterval = 0.26
    private let doubleTapInterval: TimeInterval = 0.34

    override init(frame: CGRect) {
        super.init(frame: frame)
        setup()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        setup()
    }

    deinit {
        longPressTimer?.invalidate()
    }

    private func setup() {
        backgroundColor = .clear
        isMultipleTouchEnabled = true
        isExclusiveTouch = false
        isAccessibilityElement = true
        accessibilityLabel = "Desktop preview"
        accessibilityHint = "Tap to click. Drag to move the pointer. Touch and hold, then drag, to drag. Use two fingers to scroll."
        accessibilityTraits = [.allowsDirectInteraction]
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesBegan(touches, with: event)
        let all = event?.allTouches ?? touches
        let now = CACurrentMediaTime()

        if all.count >= 2 {
            beginScrolling(all: all, now: now)
            return
        }

        guard let touch = touches.first else { return }
        self.touch = touch
        let point = touch.location(in: self)
        lastPoint = point
        startTime = now
        movedDistance = 0
        state = .pending
        movePointer(to: point)
        scheduleDragArm()
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesMoved(touches, with: event)
        let all = event?.allTouches ?? touches
        let now = CACurrentMediaTime()

        if all.count >= 2 {
            if state != .scrolling {
                beginScrolling(all: all, now: now)
            }
            updateScrolling(all: all)
            return
        }

        guard let touch, touches.contains(touch) else { return }
        let point = touch.location(in: self)
        movedDistance += hypot(point.x - lastPoint.x, point.y - lastPoint.y)
        lastPoint = point

        switch state {
        case .pending:
            movePointer(to: point)
            if movedDistance > tapSlop, now - startTime < dragArmDelay {
                state = .moving
                cancelDragArm()
            }
        case .moving, .dragging:
            movePointer(to: point)
        case .scrolling, .idle:
            break
        }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesEnded(touches, with: event)
        let now = CACurrentMediaTime()
        let remaining = (event?.allTouches ?? []).subtracting(touches)

        if state == .scrolling {
            if remaining.isEmpty {
                endScrolling(now: now)
            }
            return
        }

        guard let touch, touches.contains(touch) else { return }
        let point = touch.location(in: self)

        switch state {
        case .pending, .moving:
            if movedDistance < tapSlop, now - startTime < 0.5 {
                handleTap(at: point, now: now)
            }
        case .dragging:
            onAction?(.dragEnded)
        case .idle, .scrolling:
            break
        }

        resetTracking()
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesCancelled(touches, with: event)
        if state == .dragging {
            onAction?(.dragEnded)
        }
        onAction?(.cancel)
        resetTracking()
    }

    private func scheduleDragArm() {
        cancelDragArm()
        longPressTimer = Timer.scheduledTimer(withTimeInterval: dragArmDelay, repeats: false) { [weak self] _ in
            guard let self, self.state == .pending, self.movedDistance < self.tapSlop else { return }
            self.cancelDragArm()
            self.state = .dragging
            self.onAction?(.dragBegan)
            UIImpactFeedbackGenerator(style: .soft).impactOccurred(intensity: 0.45)
        }
    }

    private func cancelDragArm() {
        longPressTimer?.invalidate()
        longPressTimer = nil
    }

    private func beginScrolling(all: Set<UITouch>, now: TimeInterval) {
        guard all.count >= 2 else { return }
        cancelDragArm()
        if state == .dragging {
            onAction?(.dragEnded)
        }
        state = .scrolling
        scrollStartTime = now
        scrollLastCentroid = centroid(of: Array(all))
        scrollDistance = 0
    }

    private func updateScrolling(all: Set<UITouch>) {
        let touches = Array(all)
        guard touches.count >= 2 else { return }
        let current = centroid(of: touches)
        let dx = current.x - scrollLastCentroid.x
        let dy = current.y - scrollLastCentroid.y
        scrollDistance += hypot(dx, dy)
        scrollLastCentroid = current

        if abs(dx) > 0.25 || abs(dy) > 0.25 {
            onAction?(.scroll(dx: dx, dy: dy))
        }
    }

    private func endScrolling(now: TimeInterval) {
        if now - scrollStartTime < 0.34, scrollDistance < 12 {
            movePointer(to: scrollLastCentroid)
            onAction?(.rightClick)
        }
        state = .idle
    }

    private func handleTap(at point: CGPoint, now: TimeInterval) {
        let isDouble = now - lastTapTime < doubleTapInterval &&
            hypot(point.x - lastTapPoint.x, point.y - lastTapPoint.y) < 36
        movePointer(to: point)
        onAction?(.click(count: isDouble ? 2 : 1))
        if isDouble {
            lastTapTime = -1
        } else {
            lastTapTime = now
            lastTapPoint = point
        }
    }

    private func movePointer(to point: CGPoint) {
        guard bounds.width > 0, bounds.height > 0 else { return }
        let x = min(max(point.x / bounds.width, 0), 1)
        let y = min(max(point.y / bounds.height, 0), 1)
        onAction?(.moveTo(x: x, y: y))
    }

    private func centroid(of touches: [UITouch]) -> CGPoint {
        guard !touches.isEmpty else { return .zero }
        let points = touches.map { $0.location(in: self) }
        let sum = points.reduce(CGPoint.zero) { CGPoint(x: $0.x + $1.x, y: $0.y + $1.y) }
        return CGPoint(x: sum.x / CGFloat(points.count), y: sum.y / CGFloat(points.count))
    }

    private func resetTracking() {
        state = .idle
        touch = nil
        cancelDragArm()
    }
}

struct PreviewDirectTouchView: UIViewRepresentable {
    let onAction: (CursorAction) -> Void

    func makeUIView(context: Context) -> PreviewDirectTouchUIView {
        let view = PreviewDirectTouchUIView()
        view.onAction = onAction
        return view
    }

    func updateUIView(_ uiView: PreviewDirectTouchUIView, context: Context) {
        uiView.onAction = onAction
    }
}
