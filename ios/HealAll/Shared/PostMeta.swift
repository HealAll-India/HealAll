import SwiftUI

/// Names, icons and colours for the API's categories, urgencies and statuses.
/// Colour always comes with an icon and a word. Mirrors
/// frontend/lib/ui/post-meta.ts.
struct CategoryMeta: Identifiable {
    let value: String
    let label: String
    let hint: String
    let icon: String
    let tint: Color

    var id: String { value }

    static let all = [
        CategoryMeta(value: "urgent", label: "Urgent", hint: "Blood, medical, emergencies",
                     icon: "drop.fill", tint: Theme.danger),
        CategoryMeta(value: "emotional_support", label: "Support", hint: "Someone to talk to",
                     icon: "heart.fill", tint: Theme.dynamic(0xC11574, 0xF9A8D4)),
        CategoryMeta(value: "mentorship", label: "Mentorship", hint: "Guidance from experience",
                     icon: "graduationcap.fill", tint: Theme.info),
        CategoryMeta(value: "skill_sharing", label: "Skills", hint: "Teach or learn something",
                     icon: "wrench.and.screwdriver.fill", tint: Theme.dynamic(0x0E7C66, 0x5EEAD4)),
        CategoryMeta(value: "navigation", label: "Navigation", hint: "Forms, offices, paperwork",
                     icon: "safari.fill", tint: Theme.dynamic(0x6941C6, 0xC4B5FD)),
        CategoryMeta(value: "on_ground", label: "On-ground", hint: "Hands-on volunteers",
                     icon: "hands.and.sparkles.fill", tint: Theme.warning),
    ]

    static func of(_ value: String) -> CategoryMeta {
        all.first { $0.value == value }
            ?? CategoryMeta(value: value, label: value.humanized, hint: "", icon: "doc.text", tint: .secondary)
    }
}

/// Who a request is for, when it isn't for the person asking.
struct OnBehalfMeta: Identifiable {
    let value: String
    let label: String
    /// What the person asking confirms before sending.
    let consent: String

    var id: String { value }

    private static let adultConsent =
        "They know I'm asking for them and they're OK with it, or they're too unwell to be asked right now."

    static let all = [
        OnBehalfMeta(value: "family", label: "A parent or relative", consent: adultConsent),
        OnBehalfMeta(value: "friend", label: "A friend or neighbour", consent: adultConsent),
        OnBehalfMeta(value: "child", label: "A child in my care",
                     consent: "I'm this child's parent or guardian, and I'll be there for any help."),
        OnBehalfMeta(value: "other", label: "Someone else", consent: adultConsent),
    ]

    static func of(_ value: String) -> OnBehalfMeta { all.first { $0.value == value } ?? all[3] }
}

struct UrgencyMeta: Identifiable {
    let value: String
    let label: String
    let hint: String

    var id: String { value }

    static let all = [
        UrgencyMeta(value: "low", label: "Low", hint: "Whenever someone has time, with no deadline."),
        UrgencyMeta(value: "normal", label: "Normal", hint: "Needed in the next few days."),
        UrgencyMeta(value: "high", label: "High", hint: "Needed within a day or two."),
        UrgencyMeta(value: "critical", label: "Critical",
                    hint: "Someone's health or safety is at risk in the next 24 hours."),
    ]

    static func hint(_ value: String) -> String { all.first { $0.value == value }?.hint ?? "" }
}

struct StatusMeta {
    let label: String
    let detail: String
    let icon: String
    let tint: Color

    static func post(_ value: String) -> StatusMeta {
        switch value {
        case "draft":
            StatusMeta(label: "Draft", detail: "Only you can see this. Send it to start community approval.",
                       icon: "doc.text", tint: .secondary)
        case "submitted":
            StatusMeta(label: "Awaiting approval",
                       detail: "Verified members are reviewing it. It shows in the feed once enough of them approve.",
                       icon: "clock", tint: Theme.warning)
        case "needs_info":
            StatusMeta(label: "Needs more details",
                       detail: "A reviewer asked for more. Edit your request to add it, then send it again.",
                       icon: "info.circle", tint: Theme.warning)
        case "verified", "active":
            StatusMeta(label: "Live", detail: "Members can see it, comment and offer help.",
                       icon: "checkmark.circle", tint: Theme.primary)
        case "resolved":
            StatusMeta(label: "Resolved", detail: "Thank you to everyone who helped.",
                       icon: "checkmark.seal", tint: .secondary)
        case "rejected":
            StatusMeta(label: "Not approved",
                       detail: "If you think this was a mistake, write to \(AppConfig.supportEmail).",
                       icon: "nosign", tint: Theme.danger)
        default:
            StatusMeta(label: value.humanized, detail: "", icon: "circle.dashed", tint: .secondary)
        }
    }

    static func helpCase(_ value: String) -> StatusMeta {
        switch value {
        case "active", "reopened":
            StatusMeta(label: "Active", detail: "People are working on this.", icon: "hands.and.sparkles",
                       tint: Theme.info)
        case "closure_requested":
            StatusMeta(label: "Closing", detail: "Waiting for the HealAll team to confirm it's done.",
                       icon: "clock", tint: Theme.warning)
        case "closed":
            StatusMeta(label: "Closed", detail: "This case is closed.", icon: "checkmark.seal", tint: .secondary)
        default:
            StatusMeta(label: value.humanized, detail: "", icon: "circle.dashed", tint: .secondary)
        }
    }
}

struct CategoryBadge: View {
    let category: String

    var body: some View {
        let meta = CategoryMeta.of(category)
        Label(meta.label, systemImage: meta.icon)
            .labelStyle(TightLabelStyle())
            .font(.caption.weight(.semibold))
            .foregroundStyle(meta.tint)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(meta.tint.opacity(0.12), in: .capsule)
    }
}

/// Only high and critical get a badge, so an urgent one stands out.
struct UrgencyBadge: View {
    let urgency: String

    var body: some View {
        if urgency == "critical" || urgency == "high" {
            let critical = urgency == "critical"
            Label(critical ? "Critical" : "High", systemImage: critical ? "exclamationmark.triangle.fill" : "clock.fill")
                .labelStyle(TightLabelStyle())
                .font(.caption.weight(.bold))
                .foregroundStyle(critical ? AnyShapeStyle(.white) : AnyShapeStyle(Theme.warning))
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(critical ? Theme.dynamic(0xB42318, 0xB42318) : Theme.warningSoft, in: .capsule)
        }
    }
}

struct TightLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) {
            configuration.icon
            configuration.title
        }
    }
}
