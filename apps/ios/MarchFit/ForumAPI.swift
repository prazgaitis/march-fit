import SwiftUI

struct ForumTextPart: Decodable {
    let text: String
    let userId: String?
}

struct ForumActivityLink: Decodable, Identifiable {
    let id: String
    let sport: String
    let points: Double
    let authorName: String
    let authorUsername: String
    let day: String
    let createdAt: Double
}

struct ForumThreadSummary: Decodable, Identifiable {
    let id: String
    let title: String
    let preview: String
    var isPinned: Bool
    let createdAt: Double
    let updatedAt: Double
    var upvotes: Int
    var upvoted: Bool
    var replies: Int
    let author: Person
    let mine: Bool
}

struct ForumListPage: Decodable {
    let cursor: String?
    let isAdmin: Bool
    let items: [ForumThreadSummary]
}

struct ForumAdminItem: Decodable, Identifiable {
    let id: String
    let title: String
    let preview: String
    var isPinned: Bool
    var deletedAt: Double?
    let createdAt: Double
    let updatedAt: Double
    let upvotes: Int
    let replies: Int
    let author: Person
}

struct ForumAdminPage: Decodable {
    let cursor: String?
    let items: [ForumAdminItem]
}

struct ForumPostDetail: Decodable, Identifiable {
    let id: String
    var title: String
    var body: String
    let parts: [ForumTextPart]
    let activityLinks: [ForumActivityLink]
    var isPinned: Bool
    let createdAt: Double
    let updatedAt: Double
    var upvotes: Int
    var upvoted: Bool
    let mine: Bool
    let canEdit: Bool
    let canDelete: Bool
    let canPin: Bool
    let author: Person
}

struct ForumReply: Decodable, Identifiable {
    let id: String
    var body: String
    let parts: [ForumTextPart]
    let activityLinks: [ForumActivityLink]
    let createdAt: Double
    let updatedAt: Double
    var upvotes: Int
    var upvoted: Bool
    let mine: Bool
    let canEdit: Bool
    let canDelete: Bool
    let author: Person
}

struct ForumDetailResponse: Decodable {
    let isAdmin: Bool
    var post: ForumPostDetail
    var replies: [ForumReply]
}

struct ForumAPI {
    let challenge: String

    struct Success: Decodable {}
    struct UpvoteResult: Decodable { let upvoted: Bool }
    struct PinResult: Decodable { let isPinned: Bool }
    struct CreateResult: Decodable { let postId: String }
    struct MembersResult: Decodable { let people: [Person] }

    func call<T: Decodable>(_ action: String, _ args: [String: Any] = [:]) async throws -> T {
        var body = args
        body["action"] = action
        body["today"] = API.day()
        body["challengeId"] = challenge
        let data = try await API.request("api/v1/forum", body: body)
        return try JSONDecoder().decode(T.self, from: data)
    }

    func send(_ action: String, _ args: [String: Any] = [:]) async throws {
        let _: Success = try await call(action, args)
    }
}

func forumRelativeTimestamp(_ ms: Double) -> String {
    let age = max(0, Int(Date().timeIntervalSince1970 - ms / 1000))
    if age < 60 { return "now" }
    if age < 3600 { return "\(age / 60)m" }
    if age < 86400 { return "\(age / 3600)h" }
    if age < 604800 { return "\(age / 86400)d" }
    return Date(timeIntervalSince1970: ms / 1000).formatted(.dateTime.month(.abbreviated).day())
}

struct ForumRichText: View {
    let bodyText: String
    let parts: [ForumTextPart]
    let onMention: (String) -> Void

    private var attributed: AttributedString {
        guard !parts.isEmpty else { return AttributedString(bodyText) }
        var result = AttributedString()
        for (index, part) in parts.enumerated() {
            var span = AttributedString(part.text)
            if part.userId != nil {
                span.link = URL(string: "marchfit://forum-mention/\(index)")
                span.foregroundColor = Color.marchLink
            }
            result.append(span)
        }
        return result
    }

    var body: some View {
        Text(attributed)
            .font(.subheadline)
            .foregroundStyle(.primary.opacity(0.88))
            .lineSpacing(3)
            .fixedSize(horizontal: false, vertical: true)
            .environment(\.openURL, OpenURLAction { url in
                guard url.scheme == "marchfit", url.host == "forum-mention",
                      let index = Int(url.lastPathComponent), parts.indices.contains(index),
                      let id = parts[index].userId else { return .discarded }
                onMention(id)
                return .handled
            })
    }
}

struct ForumActivityLinkCard: View {
    let link: ForumActivityLink

    var body: some View {
        HStack(spacing: 12) {
            ZStack {
                Circle()
                    .fill(Color.marchLink.opacity(0.14))
                    .frame(width: 34, height: 34)
                Image(systemName: "bolt.fill")
                    .font(.subheadline)
                    .foregroundStyle(Color.marchLink)
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(link.sport)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Text("\(link.points >= 0 ? "+" : "")\(link.points.formatted(.number.precision(.fractionLength(2)))) pts")
                        .font(.caption.monospacedDigit().weight(.semibold))
                        .foregroundStyle(link.points < 0 ? Color.red : Color.marchBonus)
                }
                Text("by \(link.authorName) · \(forumRelativeTimestamp(link.createdAt))")
                    .font(.caption)
                    .foregroundStyle(Color.marchMuted)
                    .lineLimit(1)
            }
            Spacer(minLength: 4)
            Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(Color.marchMuted)
        }
        .padding(12)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
        .overlay(
            RoundedRectangle(cornerRadius: 10)
                .stroke(Color.primary.opacity(0.08), lineWidth: 1)
        )
    }
}
