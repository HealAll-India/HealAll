import CoreLocation
import MapKit
import SwiftUI

/// City, landmark and pincode, filled in from the phone's location if the
/// member wants, plus an optional pin on Apple Maps.
struct WhereSection: View {
    @Binding var draft: PostDraft
    @State private var finder = PlaceFinder()
    @State private var pinning = false
    @State private var note: String?

    var body: some View {
        Section {
            AsyncButton { await fillIn() } label: { Label("Use my location", systemImage: "location.fill") }
            CityRow(city: $draft.city)
            TextField("Nearest landmark", text: $draft.address, prompt: Text("Near AIIMS Gate 3"))
                .accessibilityIdentifier("landmark")
            TextField("Pincode", text: $draft.pincode, prompt: Text("110029"))
                .keyboardType(.numberPad)
                .textContentType(.postalCode)
                .accessibilityIdentifier("pincode")
                .onChange(of: draft.pincode) { _, typed in
                    let digits = String(typed.filter(\.isNumber).prefix(6))
                    if digits != typed { draft.pincode = digits }
                }
            if let pin {
                Map(initialPosition: .region(.around(pin))) { Marker("Meet here", coordinate: pin) }
                    .id("\(pin.latitude),\(pin.longitude)")
                    .frame(height: 140)
                    .allowsHitTesting(false)
                    .listRowInsets(EdgeInsets())
                Button("Remove the pin", role: .destructive) {
                    draft.latitude = nil
                    draft.longitude = nil
                }
            }
            Button(pin == nil ? "Add a pin on the map (optional)" : "Move the pin") { pinning = true }
        } header: {
            Text("Where?")
        } footer: {
            VStack(alignment: .leading, spacing: 8) {
                if let note { Text(note).foregroundStyle(Theme.warning) }
                Text("Name a public landmark, never a home address. Other members see only the rough area. Helpers you accept, your case's coordinator, the verifiers who checked your request and HealAll admins see the exact spot. Your live location is never shared.")
            }
        }
        .sheet(isPresented: $pinning) {
            PinPicker(start: pin ?? finder.last ?? .delhi) {
                draft.latitude = $0.latitude
                draft.longitude = $0.longitude
            }
        }
    }

    private var pin: CLLocationCoordinate2D? {
        guard let latitude = draft.latitude, let longitude = draft.longitude else { return nil }
        return CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
    }

    private func fillIn() async {
        note = nil
        do {
            let place = try await finder.find()
            if let city = StateCities.match(city: place.city, state: place.state) { draft.city = city }
            if let pincode = place.pincode { draft.pincode = pincode }
            if draft.city.isEmpty { note = "We couldn't tell which city you're in. Please choose it below." }
        } catch {
            note = error.shown
        }
    }
}

private extension CLLocationCoordinate2D {
    static let delhi = CLLocationCoordinate2D(latitude: 28.6139, longitude: 77.2090)
}

private extension MKCoordinateRegion {
    static func around(_ center: CLLocationCoordinate2D) -> MKCoordinateRegion {
        MKCoordinateRegion(center: center, latitudinalMeters: 1200, longitudinalMeters: 1200)
    }
}

private struct PinPicker: View {
    let start: CLLocationCoordinate2D
    let picked: (CLLocationCoordinate2D) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var center: CLLocationCoordinate2D?

    var body: some View {
        NavigationStack {
            Map(initialPosition: .region(.around(start)))
                .onMapCameraChange(frequency: .continuous) { center = $0.region.center }
                .overlay {
                    Image(systemName: "mappin")
                        .font(.system(size: 40))
                        .foregroundStyle(Theme.danger)
                        .offset(y: -20)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
                .safeAreaInset(edge: .bottom) {
                    Button("Put the pin here") {
                        picked(center ?? start)
                        dismiss()
                    }
                    .buttonStyle(.healPrimary)
                    .padding()
                    .background(.bar)
                }
                .navigationTitle("Move the map to a landmark")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }
}

/// Asks for the phone's location once, only when the member taps the button.
@MainActor
final class PlaceFinder: NSObject, CLLocationManagerDelegate {
    struct Place {
        let city: String?
        let state: String?
        let pincode: String?
    }

    private(set) var last: CLLocationCoordinate2D?
    private let manager = CLLocationManager()
    private var waiting: CheckedContinuation<CLLocation, Error>?

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    func find() async throws -> Place {
        let location: CLLocation = try await withCheckedThrowingContinuation { continuation in
            waiting?.resume(throwing: CancellationError())
            waiting = continuation
            switch manager.authorizationStatus {
            case .notDetermined: manager.requestWhenInUseAuthorization()
            case .denied, .restricted: refuse()
            default: manager.requestLocation()
            }
        }
        last = location.coordinate
        let placemark = try? await CLGeocoder().reverseGeocodeLocation(location).first
        return Place(
            city: placemark?.locality ?? placemark?.subAdministrativeArea, state: placemark?.administrativeArea,
            pincode: placemark?.postalCode)
    }

    private func refuse() {
        finish(.failure(APIError(message: "Location is off for HealAll. You can turn it on in Settings, or fill this in yourself.")))
    }

    private func finish(_ result: Result<CLLocation, Error>) {
        waiting?.resume(with: result)
        waiting = nil
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor in
            guard waiting != nil else { return }
            switch self.manager.authorizationStatus {
            case .notDetermined: break
            case .denied, .restricted: refuse()
            default: self.manager.requestLocation()
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        Task { @MainActor in if let location = locations.last { finish(.success(location)) } }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in
            finish(.failure(APIError(message: "We couldn't find your location. Please fill this in yourself.")))
        }
    }
}
