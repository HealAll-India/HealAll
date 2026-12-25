import SwiftUI

/// HealAll's colours, matched to frontend/app/styles/tokens.css, each with a
/// dark counterpart so the app follows the phone's appearance.
enum Theme {
    static let background = dynamic(0xFAF8F4, 0x111310)
    static let surface = dynamic(0xFFFFFF, 0x1C1F1B)
    static let sunken = dynamic(0xF4F1EA, 0x262A25)
    static let border = dynamic(0xE8E4DA, 0x343932)

    /// Supporting text. The system's grey is too faint for small print.
    static let muted = dynamic(0x484D45, 0xB6BCB2)

    static let primary = dynamic(0x15803D, 0x4ADE80)
    /// Behind white text, so it stays dark in both appearances.
    static let primaryFill = dynamic(0x15803D, 0x15803D)
    static let primarySoft = dynamic(0xECF7EF, 0x15301F)

    static let danger = dynamic(0xB42318, 0xFF8A80)
    static let warning = dynamic(0xB54708, 0xFDB022)
    static let warningSoft = dynamic(0xFFF6E8, 0x33260F)
    static let info = dynamic(0x1D4ED8, 0x93B4FF)

    static func dynamic(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(uiColor: UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? dark : light) })
    }
}

private extension UIColor {
    convenience init(hex: UInt32) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}

/// The green, full-width main action of a screen.
struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 50)
            .padding(.horizontal, 16)
            .background(Theme.primaryFill, in: .capsule)
            .opacity(isEnabled ? (configuration.isPressed ? 0.8 : 1) : 0.45)
    }
}

struct SecondaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Theme.primary)
            .frame(minHeight: 44)
            .padding(.horizontal, 16)
            .background(Theme.primarySoft, in: .capsule)
            .opacity(isEnabled ? (configuration.isPressed ? 0.7 : 1) : 0.45)
    }
}

extension ButtonStyle where Self == PrimaryButtonStyle {
    static var healPrimary: PrimaryButtonStyle { .init() }
}

extension ButtonStyle where Self == SecondaryButtonStyle {
    static var healSecondary: SecondaryButtonStyle { .init() }
}

extension View {
    func card() -> some View {
        padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.surface, in: .rect(cornerRadius: 18))
            .overlay { RoundedRectangle(cornerRadius: 18).strokeBorder(Theme.border, lineWidth: 1) }
    }
}
