import Foundation

struct OneEuroFilterParameters: Equatable, Sendable {
    var minCutoff: Double
    var beta: Double
    var dCutoff: Double

    static let pointer = OneEuroFilterParameters(
        minCutoff: 1.0,
        beta: 160.0,
        dCutoff: 1.0
    )

    func validate() throws {
        guard minCutoff.isFinite, minCutoff > 0 else {
            throw OneEuroFilterError.invalidParameters("minCutoff")
        }
        guard beta.isFinite, beta >= 0 else {
            throw OneEuroFilterError.invalidParameters("beta")
        }
        guard dCutoff.isFinite, dCutoff > 0 else {
            throw OneEuroFilterError.invalidParameters("dCutoff")
        }
    }
}

enum OneEuroFilterError: Error, Equatable, LocalizedError {
    case invalidParameters(String)

    var errorDescription: String? {
        switch self {
        case .invalidParameters(let name):
            return "OneEuroFilter: invalid \(name)."
        }
    }
}
