import SafariServices
import SwiftUI

struct Avatar: View {
    let name: String
    var url: String?
    var size: CGFloat = 40

    private static let tints = [
        Theme.primary, Theme.info, Theme.warning, Theme.dynamic(0x6941C6, 0xC4B5FD), Theme.dynamic(0xC11574, 0xF9A8D4),
    ]

    var body: some View {
        let tint = Self.tints[Int(name.unicodeScalars.reduce(0) { $0 &+ $1.value }) % Self.tints.count]
        ZStack {
            Circle().fill(tint.opacity(0.16))
            Text(name.initials).font(.system(size: size * 0.38, weight: .semibold)).foregroundStyle(tint)
            if let url, let link = URL(string: url) {
                AsyncImage(url: link) { $0.resizable().scaledToFill() } placeholder: { Color.clear }
            }
        }
        .frame(width: size, height: size)
        .clipShape(.circle)
        .accessibilityHidden(true)
    }
}

/// Says exactly what was checked when tapped.
struct VerifiedBadge: View {
    let level: Int
    @State private var explaining = false

    var body: some View {
        if level >= 1 {
            Button { explaining = true } label: {
                Label(level == 1 ? "Verified" : "ID verified", systemImage: "checkmark.shield.fill")
                    .labelStyle(TightLabelStyle())
                    .font(.caption.weight(.medium))
                    .foregroundStyle(Theme.primary)
                    // A full-size tap target around a small badge, without moving its neighbours.
                    .padding(.vertical, 15)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .padding(.vertical, -15)
            .alert(level == 1 ? "Verified" : "ID verified", isPresented: $explaining) {
            } message: {
                Text(level == 1
                    ? "This member confirmed their email address."
                    : "This member confirmed their email address, and the HealAll team checked a government ID.")
            }
        }
    }
}

/// A coloured strip with an icon: status, errors and safety notes.
struct Notice: View {
    var title: String?
    let text: String
    var icon = "info.circle.fill"
    var tint: Color = Theme.info

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Image(systemName: icon).foregroundStyle(tint).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                if let title { Text(title).font(.subheadline.weight(.semibold)) }
                Text(text).font(.subheadline)
            }
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(tint.opacity(0.1), in: .rect(cornerRadius: 14))
        .accessibilityElement(children: .combine)
    }
}

struct ErrorNotice: View {
    let text: String?

    var body: some View {
        if let text { Notice(text: text, icon: "exclamationmark.circle.fill", tint: Theme.danger) }
    }
}

/// Emergency numbers, one tap to call.
struct CrisisNote: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("HealAll members are volunteers, not an emergency service. If someone is in danger, call for help now.")
                .font(.subheadline)
            HStack {
                Link(destination: URL(string: "tel:112")!) { Label("Emergency 112", systemImage: "phone.fill") }
                Link(destination: URL(string: "tel:14416")!) { Label("Tele-MANAS 14416", systemImage: "phone.fill") }
            }
            .font(.subheadline.weight(.semibold))
            .buttonStyle(.bordered)
            .tint(Theme.danger)
            Text("Tele-MANAS is India's free counselling line, open all day and night.")
                .font(.caption)
                .foregroundStyle(Theme.muted)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.danger.opacity(0.08), in: .rect(cornerRadius: 14))
    }
}

/// What a screen shows while loading, when it failed, and when it's empty.
enum Loadable<Value> {
    case loading
    case failed(String)
    case loaded(Value)

    var value: Value? {
        if case .loaded(let value) = self { return value }
        return nil
    }
}

struct LoadFailure: View {
    let message: String
    let retry: () async -> Void

    var body: some View {
        ContentUnavailableView {
            Label("Couldn't load this", systemImage: "wifi.exclamationmark")
        } description: {
            Text(message)
        } actions: {
            Button("Try again") { Task { await retry() } }.buttonStyle(.healSecondary)
        }
    }
}

/// A button that shows a spinner while its work runs and can't be tapped twice.
struct AsyncButton<Label: View>: View {
    var role: ButtonRole?
    let action: () async -> Void
    @ViewBuilder let label: () -> Label
    @State private var busy = false

    var body: some View {
        Button(role: role) {
            guard !busy else { return }
            busy = true
            Task {
                await action()
                busy = false
            }
        } label: {
            ZStack {
                label().opacity(busy ? 0 : 1)
                if busy { ProgressView() }
            }
        }
        .disabled(busy)
    }
}

extension AsyncButton where Label == Text {
    init(_ title: String, role: ButtonRole? = nil, action: @escaping () async -> Void) {
        self.init(role: role, action: action) { Text(title) }
    }
}

struct WebPage: Identifiable {
    let url: URL
    var id: URL { url }
}

/// Terms and policy pages, in Apple's own in-app browser.
struct SafariView: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController { SFSafariViewController(url: url) }
    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}

extension Error {
    /// The text to show, or nil when the work was only cancelled.
    var shown: String? { self is CancellationError ? nil : localizedDescription }
}
