import Foundation

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
    var nilIfEmpty: String? { isEmpty ? nil : self }
    var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
    var firstWord: String { split(separator: " ").first.map(String.init) ?? self }

    /// "skill_sharing" becomes "Skill sharing".
    var humanized: String { replacingOccurrences(of: "_", with: " ").trimmed.capitalizedFirst }

    /// Up to two initials for an avatar.
    var initials: String {
        let words = split(separator: " ").filter { $0.first?.isLetter == true }
        let letters = [words.first, words.count > 1 ? words.last : nil].compactMap { $0?.first }
        return String(letters).uppercased().nilIfEmpty ?? "?"
    }
}

enum Format {
    /// "Just now", "5m ago", "3h ago", "2d ago", then a short date.
    static func relative(_ date: Date, now: Date = .now) -> String {
        let seconds = now.timeIntervalSince(date)
        switch seconds {
        case ..<60: return "Just now"
        case ..<3600: return "\(Int(seconds / 60))m ago"
        case ..<86400: return "\(Int(seconds / 3600))h ago"
        case ..<(7 * 86400): return "\(Int(seconds / 86400))d ago"
        default: return day(date, now: now)
        }
    }

    static func day(_ date: Date, now: Date = .now) -> String {
        let calendar = Calendar.current
        if calendar.isDate(date, inSameDayAs: now) { return "Today" }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now),
           calendar.isDate(date, inSameDayAs: yesterday) { return "Yesterday" }
        let style = Date.FormatStyle.dateTime.day().month(.abbreviated)
        return date.formatted(calendar.isDate(date, equalTo: now, toGranularity: .year) ? style : style.year())
    }

    /// "Palm Grove Heights, Pune, Maharashtra", or just the city.
    static func place(society: String?, city: String) -> String {
        society.map { "\($0), \(city)" } ?? city
    }

    static func plural(_ count: Int, _ one: String, _ many: String? = nil) -> String {
        "\(count) \(count == 1 ? one : many ?? one + "s")"
    }

    /// Plain text with its https addresses made into links.
    static func linked(_ text: String) -> AttributedString {
        var result = AttributedString()
        var rest = text[...]
        while let match = rest.firstMatch(of: #/https:\/\/[^\s<>"]+/#) {
            // Punctuation at the end belongs to the sentence, not the address.
            var address = match.output
            while let last = address.last, ".,;:!?)]'".contains(last) { address.removeLast() }
            result += AttributedString(rest[..<address.startIndex])
            var link = AttributedString(address.dropFirst("https://".count))
            link.link = URL(string: String(address))
            result += link
            rest = rest[address.endIndex...]
        }
        return result + AttributedString(rest)
    }

    /// An Indian mobile number however it was typed, as +91XXXXXXXXXX.
    static func indianPhone(_ typed: String) -> String? {
        var digits = typed.filter(\.isNumber)
        if digits.count == 12, digits.hasPrefix("91") { digits.removeFirst(2) }
        if digits.count == 11, digits.hasPrefix("0") { digits.removeFirst() }
        guard digits.count == 10, digits.allSatisfy(\.isASCII) else { return nil }
        return "+91\(digits)"
    }

    static func looksLikeEmail(_ text: String) -> Bool {
        text.trimmed.wholeMatch(of: #/[^@\s]+@[^@\s]+\.[^@\s]+/#) != nil
    }
}
