import Foundation

/// JSON settings shared by every API call.
enum APICoding {
    static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            guard let date = parseDate(text) else {
                throw DecodingError.dataCorrupted(
                    .init(codingPath: decoder.codingPath, debugDescription: "Not an API timestamp: \(text)"))
            }
            return date
        }
        return decoder
    }()

    static let encoder: JSONEncoder = {
        let encoder = JSONEncoder()
        encoder.keyEncodingStrategy = .convertToSnakeCase
        return encoder
    }()

    /// Reads the timestamps Python writes: microseconds or none, and "+00:00",
    /// "Z" or no zone at all (which means UTC).
    static func parseDate(_ text: String) -> Date? {
        let pattern = #/(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})?/#
        guard let match = text.wholeMatch(of: pattern) else { return nil }
        let zone = match.4.map { String($0) } ?? "Z"
        guard let base = ISO8601DateFormatter().date(from: "\(match.1)T\(match.2)\(zone)") else { return nil }
        let fraction = match.3.flatMap { Double("0" + $0) } ?? 0
        return base.addingTimeInterval(fraction)
    }
}
