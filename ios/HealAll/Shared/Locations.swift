import SwiftUI

/// India's states and cities, the same list the website uses.
struct StateCities: Decodable, Identifiable {
    let code: String
    let name: String
    let cities: [String]

    var id: String { code }

    static let all: [StateCities] = {
        guard let url = Bundle.main.url(forResource: "india-locations", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([StateCities].self, from: data)) ?? []
    }()

    /// Every place as "City, State", the way the API stores a city.
    static let places: [String] = all.flatMap { state in state.cities.map { "\($0), \(state.name)" } }

    /// The listed place for what a map lookup calls the city and state.
    static func match(city: String?, state: String?) -> String? {
        guard let city else { return nil }
        let inState = places.first {
            $0.localizedCaseInsensitiveCompare("\(city), \(state ?? "")") == .orderedSame
        }
        return inState ?? places.first { $0.lowercased().hasPrefix("\(city.lowercased()), ") }
    }
}

/// A form row that opens a searchable list of cities.
struct CityRow: View {
    @Binding var city: String
    @State private var picking = false

    var body: some View {
        Button { picking = true } label: {
            HStack {
                Text("City").foregroundStyle(.primary)
                Spacer()
                Text(city.nilIfEmpty ?? "Choose").foregroundStyle(Theme.muted).multilineTextAlignment(.trailing)
                Image(systemName: "chevron.up.chevron.down").font(.caption).foregroundStyle(.tertiary)
            }
        }
        .accessibilityIdentifier("city-row")
        .sheet(isPresented: $picking) { CityPicker(city: $city) }
    }
}

private struct CityPicker: View {
    @Binding var city: String
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""

    private var results: [String] {
        let term = search.trimmed
        guard !term.isEmpty else { return StateCities.places }
        let starts = StateCities.places.filter { $0.lowercased().hasPrefix(term.lowercased()) }
        return starts + StateCities.places.filter {
            $0.localizedCaseInsensitiveContains(term) && !$0.lowercased().hasPrefix(term.lowercased())
        }
    }

    var body: some View {
        NavigationStack {
            List(results, id: \.self) { place in
                Button {
                    city = place
                    dismiss()
                } label: {
                    HStack {
                        Text(place).foregroundStyle(.primary)
                        Spacer()
                        if place == city { Image(systemName: "checkmark").foregroundStyle(Theme.primary) }
                    }
                }
            }
            .overlay { if results.isEmpty { ContentUnavailableView.search(text: search) } }
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search cities")
            .navigationTitle("City")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }
}
