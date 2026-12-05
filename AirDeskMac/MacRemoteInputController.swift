import AirDeskCore
import Foundation

@MainActor
final class MacRemoteInputController {
    private struct InputSession: Hashable {
        let id: String
        let generation: Int
    }

    private let registry: DeviceRegistry
    private let deliver: (InputEvent) -> Bool
    private let release: ([InputEvent]) -> Void
    private var connectedEndpointIDs: Set<String> = []
    private var lastReliableSequenceBySession: [InputSession: Int] = [:]
    private var reliableSessionOrder: [InputSession] = []
    private var lastMovementSequence: UInt32?
    private var currentInputSession: InputSession?
    private var heldKeys: Set<String> = []
    private var heldButtons: Set<Int> = []
    private var pointerIsDown = false
    private var lastPointer: (x: Double, y: Double) = (0.5, 0.5)

    private(set) var grantedDeviceID: String?
    private(set) var grantedEndpointID: String?

    init(registry: DeviceRegistry, runtime: MacWanixRuntime) {
        self.registry = registry
        self.deliver = { runtime.sendRemoteInput($0) }
        self.release = { runtime.releaseRemoteInput($0) }
    }

    init(
        registry: DeviceRegistry,
        deliver: @escaping (InputEvent) -> Bool,
        release: @escaping ([InputEvent]) -> Void
    ) {
        self.registry = registry
        self.deliver = deliver
        self.release = release
    }

    func updateConnectedEndpoints(_ endpointIDs: Set<String>) {
        connectedEndpointIDs = endpointIDs
        if let grantedEndpointID, !endpointIDs.contains(grantedEndpointID) {
            reclaimControl()
        }
    }

    func grantControl(deviceID: String) throws {
        guard let record = registry.peer(deviceId: deviceID),
              record.trustState == .trusted,
              let endpointID = record.endpointId,
              !endpointID.isEmpty else {
            throw MacRemoteInputError.peerNotTrusted
        }
        guard connectedEndpointIDs.contains(endpointID) else {
            throw MacRemoteInputError.peerNotConnected
        }
        if let grantedDeviceID, grantedDeviceID != deviceID {
            throw MacRemoteInputError.anotherPeerHasControl
        }
        if grantedDeviceID == deviceID, grantedEndpointID == endpointID { return }
        if grantedDeviceID == deviceID { reclaimControl() }

        clearInputState()
        grantedDeviceID = deviceID
        grantedEndpointID = endpointID
    }

    func reclaimControl() {
        releaseHeldInput()
        grantedDeviceID = nil
        grantedEndpointID = nil
        clearInputState()
    }

    func revokeControl(deviceID: String) {
        guard grantedDeviceID == deviceID else { return }
        reclaimControl()
    }

    func isAuthorized(endpointID: String) -> Bool {
        guard let grantedEndpointID,
              let deviceID = grantedDeviceID else {
            return false
        }
        guard connectedEndpointIDs.contains(grantedEndpointID),
              let record = registry.peer(deviceId: deviceID),
              record.trustState == .trusted,
              record.endpointId == grantedEndpointID else {
            reclaimControl()
            return false
        }
        return endpointID == grantedEndpointID
    }

    func receive(endpointID: String, message: IrohFabricMessage) {
        guard isAuthorized(endpointID: endpointID) else { return }

        switch message {
        case .reliable(let channel, let payload) where channel == .inputEdges:
            guard let event = try? Self.decodeReliableInput(payload, expectedEndpointID: endpointID),
                  Self.isRoutableInput(event.type) else { return }
            receiveReliableInput(event)
        case .movement(let payload):
            receiveMovement(payload)
        default:
            break
        }
    }

    private func receiveReliableInput(_ event: InputEvent) {
        let session = InputSession(id: event.sessionId, generation: event.generation ?? 0)
        if let last = lastReliableSequenceBySession[session], event.seq <= last { return }
        if currentInputSession != session {
            releaseHeldInput()
            currentInputSession = session
            lastMovementSequence = nil
        }
        guard deliver(event) else { return }

        lastReliableSequenceBySession[session] = event.seq
        if !reliableSessionOrder.contains(session) {
            reliableSessionOrder.append(session)
            if reliableSessionOrder.count > 32 {
                let expired = reliableSessionOrder.removeFirst()
                lastReliableSequenceBySession.removeValue(forKey: expired)
            }
        }
        if let x = event.x, let y = event.y {
            lastPointer = (x, y)
        }
        switch event.type {
        case .keyDown:
            if let key = event.key { heldKeys.insert(key) }
        case .keyUp:
            if let key = event.key { heldKeys.remove(key) }
        case .pointerDown:
            pointerIsDown = true
            heldButtons.insert(event.button ?? 0)
        case .pointerUp:
            heldButtons.remove(event.button ?? 0)
            pointerIsDown = !heldButtons.isEmpty
        case .pointerCancel:
            pointerIsDown = false
            heldButtons.removeAll()
        default:
            break
        }
    }

    private func receiveMovement(_ payload: Data) {
        guard let frame = try? PackedMovementFrame.decode(payload),
              currentInputSession.map({ frame.leaseEpochLow == UInt16(truncatingIfNeeded: $0.generation) }) ?? true,
              lastMovementSequence.map({ frame.seq > $0 }) ?? true else { return }
        let event = InputEvent.make(
            .pointerMove,
            sessionId: currentInputSession?.id ?? "mac-remote-input",
            generation: currentInputSession?.generation ?? 0,
            seq: Int(frame.seq),
            x: Double(frame.x),
            y: Double(frame.y)
        )
        guard deliver(event) else { return }
        lastMovementSequence = frame.seq
        lastPointer = (Double(frame.x), Double(frame.y))
    }

    private func releaseHeldInput() {
        guard let currentInputSession else {
            heldKeys.removeAll()
            heldButtons.removeAll()
            pointerIsDown = false
            return
        }
        var sequence = Self.nextReleaseSequence(after: lastReliableSequenceBySession[currentInputSession] ?? 0)
        var events: [InputEvent] = []
        for key in heldKeys.sorted() {
            events.append(InputEvent.make(
                .keyUp,
                sessionId: currentInputSession.id,
                generation: currentInputSession.generation,
                seq: sequence,
                key: key
            ))
            sequence = Self.nextReleaseSequence(after: sequence)
        }
        for button in heldButtons.sorted() {
            events.append(InputEvent.make(
                .pointerUp,
                sessionId: currentInputSession.id,
                generation: currentInputSession.generation,
                seq: sequence,
                x: lastPointer.x,
                y: lastPointer.y,
                button: button
            ))
            sequence = Self.nextReleaseSequence(after: sequence)
        }
        if pointerIsDown {
            events.append(InputEvent.make(
                .pointerCancel,
                sessionId: currentInputSession.id,
                generation: currentInputSession.generation,
                seq: sequence
            ))
        }
        if !events.isEmpty { release(events) }
        heldKeys.removeAll()
        heldButtons.removeAll()
        pointerIsDown = false
    }

    private static func nextReleaseSequence(after sequence: Int) -> Int {
        sequence == Int.max ? 0 : sequence + 1
    }

    private func clearInputState() {
        lastReliableSequenceBySession.removeAll()
        reliableSessionOrder.removeAll()
        lastMovementSequence = nil
        currentInputSession = nil
        heldKeys.removeAll()
        heldButtons.removeAll()
        pointerIsDown = false
        lastPointer = (0.5, 0.5)
    }

    private static func isRoutableInput(_ type: InputEvent.Kind) -> Bool {
        switch type {
        case .pointerMove, .pointerDown, .pointerUp, .pointerClick, .pointerCancel,
             .scroll, .keyDown, .keyUp, .textInput, .focusChanged:
            return true
        case .viewportChanged, .sessionStart, .sessionEnd:
            return false
        }
    }

    private static func decodeReliableInput(
        _ data: Data,
        expectedEndpointID: String,
        now: Date = Date()
    ) throws -> InputEvent {
        guard !data.isEmpty, data.count <= 1_048_576 else {
            throw MacRemoteInputError.invalidEnvelope
        }
        let decoded = try coreAdfpDecode(
            data: data,
            nowEpochMillis: UInt64(max(0, now.timeIntervalSince1970 * 1000))
        )
        guard let jsonData = decoded.data(using: .utf8),
              let envelope = try JSONSerialization.jsonObject(with: jsonData) as? [String: Any],
              let header = envelope["header"] as? [String: Any],
              let payload = envelope["payload"] as? [String: Any],
              envelope["payloadType"] as? String == "InputEvent",
              header["senderDeviceId"] as? String == expectedEndpointID,
              (header["senderRole"] as? NSNumber)?.intValue == 1,
              let sessionId = payload["sessionId"] as? String,
              let sequence = integer(payload["seq"]),
              header["correlationId"] as? String == sessionId,
              header["idempotencyKey"] as? String == "\(sessionId):\(integer(payload["generation"]) ?? 0):\(sequence)",
              let timestamp = number(payload["timestamp"]),
              let type = inputKind(integer(payload["type"]) ?? -1) else {
            throw MacRemoteInputError.invalidEnvelope
        }

        let generation = integer(payload["generation"]) ?? 0
        let event = InputEvent(
            version: integer(payload["version"]) ?? 1,
            type: type,
            sessionId: sessionId,
            generation: generation,
            seq: sequence,
            timestamp: timestamp,
            x: number(payload["x"]),
            y: number(payload["y"]),
            dx: number(payload["dx"]),
            dy: number(payload["dy"]),
            button: integer(payload["button"]),
            clickCount: integer(payload["clickCount"]).flatMap { $0 > 0 ? $0 : nil },
            key: payload["key"] as? String,
            code: payload["code"] as? String,
            modifiers: payload["modifiers"] as? [String],
            text: payload["text"] as? String,
            width: number(payload["width"]),
            height: number(payload["height"]),
            target: payload["target"] as? String
        )
        return try event.validated()
    }

    private static func inputKind(_ value: Int) -> InputEvent.Kind? {
        switch value {
        case 0: return .pointerMove
        case 1: return .pointerDown
        case 2: return .pointerUp
        case 3: return .pointerClick
        case 4: return .pointerCancel
        case 5: return .scroll
        case 6: return .keyDown
        case 7: return .keyUp
        case 8: return .textInput
        case 9: return .focusChanged
        case 10: return .viewportChanged
        default: return nil
        }
    }

    private static func integer(_ value: Any?) -> Int? {
        (value as? NSNumber)?.intValue
    }

    private static func number(_ value: Any?) -> Double? {
        if let value = value as? String { return Double(value) }
        return (value as? NSNumber)?.doubleValue
    }
}

enum MacRemoteInputError: LocalizedError {
    case peerNotTrusted
    case peerNotConnected
    case anotherPeerHasControl
    case invalidEnvelope

    var errorDescription: String? {
        switch self {
        case .peerNotTrusted:
            return "Only a SAS-trusted device can be granted remote control."
        case .peerNotConnected:
            return "Reconnect the trusted device before granting remote control."
        case .anotherPeerHasControl:
            return "Reclaim control from the current device before granting it to another."
        case .invalidEnvelope:
            return "The remote input message is invalid or expired."
        }
    }
}
