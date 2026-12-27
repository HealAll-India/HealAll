import PhotosUI
import SwiftUI

/// The member's own profile, requests, settings and account.
struct MeView: View {
    @Environment(SessionStore.self) private var session
    @State private var profile: Loadable<MyProfile> = .loading
    @State private var error: String?
    @State private var editing = false
    @State private var choosingPhoto = false
    @State private var pickingPhoto = false
    @State private var takingPhoto = false
    @State private var picked: PhotosPickerItem?
    @State private var uploading = false
    @State private var signingOut = false

    var body: some View {
        List {
            switch profile {
            case .loading: ProgressView().frame(maxWidth: .infinity)
            case .failed(let message): LoadFailure(message: message, retry: load)
            case .loaded(let profile): header(profile)
            }
            if error != nil { ErrorNotice(text: error).listRowInsets(EdgeInsets()) }
            Section {
                NavigationLink(value: Route.myRequests) { Label("My requests", systemImage: "doc.text") }
                NavigationLink(value: Route.cases) { Label("Cases I'm part of", systemImage: "person.2") }
                if let news = session.newsCount {
                    NavigationLink(value: Route.announcements) { Label("Announcements", systemImage: "megaphone") }
                        .badge(news)
                }
            }
            Section {
                NavigationLink { NotificationSettingsView() } label: { Label("Notifications", systemImage: "bell") }
                if let profile = profile.value {
                    NavigationLink {
                        PrivacyView(privacy: profile.privacySettings) { await load() }
                    } label: { Label("Privacy", systemImage: "lock") }
                }
                NavigationLink { BlockedView() } label: { Label("Blocked members", systemImage: "hand.raised") }
            }
            Section { NavigationLink { AboutView() } label: { Label("Help, safety and rules", systemImage: "info.circle") } }
            Section {
                Button("Sign out") { signingOut = true }
                NavigationLink { DeleteAccountView() } label: { Text("Delete account").foregroundStyle(Theme.danger) }
            }
        }
        .navigationTitle("Me")
        .refreshable { await load() }
        .task { await load() }
        .sheet(isPresented: $editing) {
            if let current = profile.value { EditProfileView(profile: current) { profile = .loaded($0) } }
        }
        .confirmationDialog("Profile photo", isPresented: $choosingPhoto) {
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button("Take a photo") { takingPhoto = true }
            }
            Button("Choose from your photos") { pickingPhoto = true }
        }
        .photosPicker(isPresented: $pickingPhoto, selection: $picked, matching: .images)
        .onChange(of: picked) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                    await upload(image)
                } else {
                    error = "We couldn't open that photo. Please try another one."
                }
                picked = nil
            }
        }
        .fullScreenCover(isPresented: $takingPhoto) {
            CameraView { image in Task { await upload(image) } }.ignoresSafeArea()
        }
        .confirmationDialog("Sign out of HealAll?", isPresented: $signingOut, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) { Task { await session.signOut() } }
        } message: {
            Text("This signs you out on all your devices.")
        }
    }

    private func header(_ profile: MyProfile) -> some View {
        Section {
            HStack(spacing: 16) {
                Button { choosingPhoto = true } label: {
                    Avatar(name: profile.name, url: profile.avatarUrl, size: 76)
                        .overlay { if uploading { ProgressView() } }
                        .overlay(alignment: .bottomTrailing) {
                            Image(systemName: "camera.fill")
                                .font(.caption)
                                .foregroundStyle(.white)
                                .padding(6)
                                .background(Theme.primaryFill, in: .circle)
                        }
                }
                .buttonStyle(.plain)
                .disabled(uploading)
                .accessibilityLabel("Change your photo")
                VStack(alignment: .leading, spacing: 4) {
                    Text(profile.name).font(.title3.weight(.semibold))
                    VerifiedBadge(level: profile.verificationLevel)
                    Text(profile.city).font(.subheadline).foregroundStyle(Theme.muted)
                }
            }
            .padding(.vertical, 6)
            if let bio = profile.bio?.nilIfEmpty { Text(bio) }
            if !profile.skills.isEmpty { SkillTags(skills: profile.skills) }
            Button("Edit profile") { editing = true }
        }
    }

    private func load() async {
        do {
            profile = .loaded(try await API.myProfile())
        } catch {
            if let message = error.shown, profile.value == nil { profile = .failed(message) }
        }
    }

    private func upload(_ image: UIImage) async {
        error = nil
        uploading = true
        defer { uploading = false }
        guard let jpeg = image.profileJPEG() else {
            error = "We couldn't read that photo. Please try another one."
            return
        }
        do {
            profile = .loaded(try await API.setProfilePhoto(jpeg))
        } catch {
            self.error = error.shown
        }
    }
}

extension UIImage {
    /// A 640-point square JPEG. Redrawing also drops the photo's metadata, so
    /// the place it was taken never leaves the phone.
    func profileJPEG(side: CGFloat = 640) -> Data? {
        guard size.width > 0, size.height > 0 else { return nil }
        let scale = side / min(size.width, size.height)
        let scaled = CGSize(width: size.width * scale, height: size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let square = CGSize(width: side, height: side)
        return UIGraphicsImageRenderer(size: square, format: format).image { _ in
            draw(in: CGRect(
                x: (side - scaled.width) / 2, y: (side - scaled.height) / 2,
                width: scaled.width, height: scaled.height))
        }
        .jpegData(compressionQuality: 0.85)
    }
}

/// The system camera.
struct CameraView: UIViewControllerRepresentable {
    let taken: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let camera = UIImagePickerController()
        camera.sourceType = .camera
        camera.cameraDevice = .front
        camera.delegate = context.coordinator
        return camera
    }

    func updateUIViewController(_ camera: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator {
        Coordinator { image in
            if let image { taken(image) }
            dismiss()
        }
    }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        private let finish: (UIImage?) -> Void

        init(finish: @escaping (UIImage?) -> Void) { self.finish = finish }

        func imagePickerController(
            _ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            finish(info[.originalImage] as? UIImage)
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { finish(nil) }
    }
}

struct SkillTags: View {
    let skills: [String]

    var body: some View {
        ScrollView(.horizontal) {
            HStack {
                ForEach(skills, id: \.self) {
                    Text($0)
                        .font(.footnote.weight(.medium))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(Theme.sunken, in: .capsule)
                }
            }
        }
        .scrollIndicators(.hidden)
    }
}

struct EditProfileView: View {
    let profile: MyProfile
    let saved: (MyProfile) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var city: String
    @State private var bio: String
    @State private var skill = ""
    @State private var skills: [String]
    @State private var error: String?

    init(profile: MyProfile, saved: @escaping (MyProfile) -> Void) {
        self.profile = profile
        self.saved = saved
        _name = State(initialValue: profile.name)
        _city = State(initialValue: profile.city)
        _bio = State(initialValue: profile.bio ?? "")
        _skills = State(initialValue: profile.skills)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section { TextField("Name", text: $name); CityRow(city: $city) }
                Section("About you") {
                    TextField("A line or two for people you might help", text: $bio, axis: .vertical).lineLimit(3...8)
                }
                Section {
                    if !skills.isEmpty { SkillTags(skills: skills) }
                    HStack {
                        TextField("For example: first aid", text: $skill)
                        AsyncButton("Add") { await add() }.disabled(skill.trimmed.count < 2)
                    }
                } header: {
                    Text("Skills")
                } footer: {
                    ErrorNotice(text: error)
                }
            }
            .navigationTitle("Edit profile")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    AsyncButton("Save") { await save() }.disabled(name.trimmed.count < 2)
                }
            }
        }
    }

    private func add() async {
        error = nil
        do {
            skills.append(try await API.addSkill(skill.trimmed).skill)
            skill = ""
        } catch {
            self.error = error.shown
        }
    }

    private func save() async {
        error = nil
        do {
            saved(try await API.updateProfile(ProfileUpdate(
                name: name.trimmed, city: city, bio: String(bio.trimmed.prefix(1000)))))
            dismiss()
        } catch {
            self.error = error.shown
        }
    }
}
