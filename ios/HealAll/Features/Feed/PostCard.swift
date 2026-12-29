import SwiftUI

/// One request in a list.
struct PostCard: View {
    let post: PostSummary

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                UrgencyBadge(urgency: post.urgency)
                CategoryBadge(category: post.category)
                Spacer()
                Text(Format.relative(post.createdAt)).font(.caption).foregroundStyle(Theme.muted)
            }
            Text(post.title).font(.headline).foregroundStyle(.primary).multilineTextAlignment(.leading)
            Text(post.description)
                .font(.subheadline)
                .foregroundStyle(Theme.muted)
                .lineLimit(3)
                .multilineTextAlignment(.leading)
            if post.forSomeoneElse == true { ForSomeoneElse() }
            // Side by side, or stacked when the text is too large for that.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    author
                    Spacer(minLength: 8)
                    city
                }
                VStack(alignment: .leading, spacing: 6) {
                    author
                    city
                }
            }
        }
        .card()
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("post-card")
    }

    private var author: some View {
        HStack(spacing: 8) {
            Avatar(name: post.author.name, size: 26)
            Text(post.author.name).font(.footnote.weight(.medium))
        }
    }

    private var city: some View {
        Label(post.place, systemImage: "mappin.and.ellipse")
            .labelStyle(TightLabelStyle())
            .font(.footnote)
            .foregroundStyle(Theme.muted)
    }
}

struct ForSomeoneElse: View {
    var who: String?

    var body: some View {
        Label("For someone else" + (who.map { " (\($0.lowercased()))" } ?? ""), systemImage: "person.2.fill")
            .labelStyle(TightLabelStyle())
            .font(.footnote)
            .foregroundStyle(Theme.muted)
    }
}

/// The top of a request's own screen.
struct PostHeader: View {
    let title: String
    let text: String
    let category: String
    let urgency: String
    let place: String
    var forSomeoneElse = false
    /// Who it's for, known to the author only.
    var who: String?
    let author: Author
    let date: Date

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 6) {
                UrgencyBadge(urgency: urgency)
                CategoryBadge(category: category)
                Spacer()
                Text(Format.relative(date)).font(.caption).foregroundStyle(Theme.muted)
            }
            Text(title).font(.system(.title2, design: .serif, weight: .semibold)).accessibilityAddTraits(.isHeader)
            Text(text).font(.body).textSelection(.enabled)
            Label(place, systemImage: "mappin.and.ellipse").font(.subheadline).foregroundStyle(Theme.muted)
            if forSomeoneElse {
                ForSomeoneElse(who: who)
                if who == nil {
                    Text("\(author.name.firstWord) is asking for someone else and is your contact. Agree the details with \(author.name.firstWord) before you meet anyone.")
                        .font(.footnote)
                        .foregroundStyle(Theme.muted)
                }
            }
            Divider()
            HStack(spacing: 10) {
                Avatar(name: author.name)
                VStack(alignment: .leading, spacing: 2) {
                    Text(author.name).font(.subheadline.weight(.semibold))
                    VerifiedBadge(level: author.verificationLevel)
                }
            }
        }
        .card()
    }
}

struct CategoryChips: View {
    @Binding var selection: String?

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                chip("All", icon: "square.grid.2x2.fill", value: nil)
                ForEach(CategoryMeta.all) { chip($0.label, icon: $0.icon, value: $0.value) }
            }
        }
        .scrollIndicators(.hidden)
        .scrollClipDisabled()
        .sensoryFeedback(.selection, trigger: selection)
    }

    private func chip(_ label: String, icon: String, value: String?) -> some View {
        let selected = selection == value
        return Button { selection = value } label: {
            Label(label, systemImage: icon)
                .labelStyle(TightLabelStyle())
                .font(.subheadline.weight(.medium))
                .foregroundStyle(selected ? Color.white : Color.primary)
                .padding(.horizontal, 14)
                .frame(minHeight: 38)
                .background(selected ? Theme.primaryFill : Theme.surface, in: .capsule)
                .overlay { Capsule().strokeBorder(selected ? .clear : Theme.border) }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
