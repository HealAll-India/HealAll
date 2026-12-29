import SwiftUI

/// "Who is it for?": the person asking, or someone else with their OK.
struct WhoForSection: View {
    @Binding var who: String?
    @Binding var consent: Bool

    var body: some View {
        Section {
            Picker("Who is it for?", selection: $who) {
                Text("Me").tag(String?.none)
                ForEach(OnBehalfMeta.all) { Text($0.label).tag(Optional($0.value)) }
            }
            .accessibilityIdentifier("who-for")
            .onChange(of: who) { consent = false }
            if let who {
                Toggle(OnBehalfMeta.of(who).consent, isOn: $consent)
                    .font(.subheadline)
                    .accessibilityIdentifier("who-consent")
            }
        } footer: {
            if let who { Text(note(who)) }
        }
    }

    private func note(_ who: String) -> String {
        "You stay the contact: helpers reply to you. "
            + (who == "child"
                ? "Leave out the child's name, age, school and photo. The HealAll team checks these requests. "
                : "Leave out their name, phone number and medical details. ")
            + "Members see that it's for someone else, but not who."
    }
}

/// The optional society, with the spellings other members already used.
struct SocietySection: View {
    @Binding var society: String?
    let known: [SocietyList.Item]

    private var typed: Binding<String> { Binding { society ?? "" } set: { society = $0.nilIfEmpty } }

    var body: some View {
        Section {
            TextField("Society or locality (optional)", text: typed, prompt: Text("Palm Grove Heights"))
                .autocorrectionDisabled()
                .accessibilityIdentifier("society")
                .onChange(of: society) { _, now in
                    if let now, now.count > 80 { society = String(now.prefix(80)) }
                }
            ForEach(Self.suggestions(for: society ?? "", from: known.map(\.name)), id: \.self) { name in
                Button(name) { society = name }
            }
        } header: {
            Text("Society or locality (optional)")
        } footer: {
            Text("Every signed-in member will see this next to your name, so neighbours can find your request. Leave out the tower and flat. You can remove it at any time.")
        }
    }

    /// Names that look like what's typed. The first few letters are enough,
    /// so a slip later on still finds the society.
    static func suggestions(for typed: String, from names: [String]) -> [String] {
        func letters(_ text: String) -> String { text.lowercased().filter { $0.isLetter || $0.isNumber } }
        let term = letters(typed)
        guard term.count > 1, !names.contains(typed.trimmed) else { return [] }
        return Array(names.filter {
            let name = letters($0)
            return name.contains(term) || (term.count > 4 && name.hasPrefix(term.prefix(4)))
        }.prefix(4))
    }
}
