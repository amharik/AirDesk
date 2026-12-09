import Foundation

struct TerminalGrantRequest: Codable, Equatable, Sendable {
    static let desktopApplicationId = "airdesk.wanix.desktop"

    let requestId: String
    let workspaceId: String
    let applicationId: String
    let sessionId: String
    let epochId: UInt64
    let operations: [String]

    init(
        requestId: String = UUID().uuidString.lowercased(),
        workspaceId: String,
        applicationId: String,
        sessionId: String,
        epochId: UInt64,
        operations: [String] = ["attach", "detach", "resize", "write"]
    ) {
        self.requestId = requestId
        self.workspaceId = workspaceId
        self.applicationId = applicationId
        self.sessionId = sessionId
        self.epochId = epochId
        self.operations = operations
    }
}

struct TerminalRouteDescriptor: Codable, Equatable, Sendable {
    static let alpn = "airdesk/terminal-fabric/0"

    let endpointId: String
    let ticket: String

    func validate() throws {
        guard !endpointId.isEmpty,
              endpointId.utf8.count <= 256,
              !endpointId.contains("\0"),
              !ticket.isEmpty,
              ticket.utf8.count <= 8_192,
              !ticket.contains("\0") else {
            throw TerminalGrantExchangeError.invalidRoute
        }
    }
}

struct TerminalGrantResponse: Codable, Equatable, Sendable {
    let requestId: String
    let grantToken: String
    let expiresAtEpochMilliseconds: UInt64
    let route: TerminalRouteDescriptor
}

struct TerminalGrantRefusal: Codable, Equatable, Sendable {
    let requestId: String
    let message: String
}

enum TerminalGrantExchangeMessage: Codable, Equatable, Sendable {
    case request(TerminalGrantRequest)
    case grant(TerminalGrantResponse)
    case refusal(TerminalGrantRefusal)

    static let maximumMessageBytes = 16_384

    func encode() throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let data = try encoder.encode(self)
        guard data.count <= Self.maximumMessageBytes else {
            throw TerminalGrantExchangeError.messageTooLarge
        }
        return data
    }

    static func decode(_ data: Data) throws -> Self {
        guard !data.isEmpty, data.count <= maximumMessageBytes else {
            throw TerminalGrantExchangeError.messageTooLarge
        }
        let message = try JSONDecoder().decode(Self.self, from: data)
        switch message {
        case .request(let request):
            guard validRequestId(request.requestId),
                  validClaim(request.workspaceId),
                  validClaim(request.applicationId),
                  validClaim(request.sessionId),
                  !request.operations.isEmpty,
                  request.operations.count <= 4,
                  Set(request.operations).count == request.operations.count else {
                throw TerminalGrantExchangeError.invalidMessage
            }
        case .grant(let response):
            guard validRequestId(response.requestId),
                  response.grantToken.hasPrefix("cose1."),
                  response.grantToken.utf8.count <= 12_000,
                  response.expiresAtEpochMilliseconds > 0 else {
                throw TerminalGrantExchangeError.invalidMessage
            }
            try response.route.validate()
        case .refusal(let refusal):
            guard validRequestId(refusal.requestId),
                  !refusal.message.isEmpty,
                  refusal.message.utf8.count <= 256 else {
                throw TerminalGrantExchangeError.invalidMessage
            }
        }
        return message
    }

    private static func validRequestId(_ value: String) -> Bool {
        !value.isEmpty && value.utf8.count <= 64 && !value.contains("\0")
    }

    private static func validClaim(_ value: String) -> Bool {
        !value.isEmpty && value.utf8.count <= 256 && !value.contains("\0")
    }
}

enum TerminalGrantExchangeError: Error, Equatable, LocalizedError {
    case invalidMessage
    case invalidRoute
    case messageTooLarge
    case timedOut
    case peerMismatch
    case providerRefused(String)
    case routeUnavailable

    var errorDescription: String? {
        switch self {
        case .invalidMessage: return "The host sent an invalid terminal grant exchange message."
        case .invalidRoute: return "The host terminal endpoint descriptor is invalid."
        case .messageTooLarge: return "The terminal grant exchange message exceeds its size limit."
        case .timedOut: return "The paired host did not answer the terminal grant request."
        case .peerMismatch: return "The terminal grant response came from a different paired host."
        case .providerRefused(let message): return message
        case .routeUnavailable: return "The paired host terminal endpoint is unavailable."
        }
    }
}
