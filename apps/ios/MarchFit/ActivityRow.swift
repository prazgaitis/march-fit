import SwiftUI

struct ActivityRow: View {
    let post: Feed.Post
    let challengeID: String

    private var detail: URL {
        API.site.appending(path: "challenges/\(challengeID)/activities/\(post.id)")
    }

    var linksToProfile = true

    private var timestamp: String {
        guard let ms = post.createdAt else { return post.day }
        let age = max(0, Int(Date().timeIntervalSince1970 - ms / 1000))
        if age < 60 { return "now" }
        if age < 3600 { return "\(age / 60)m" }
        if age < 86400 { return "\(age / 3600)h" }
        if age < 604800 { return "\(age / 86400)d" }
        return post.day
    }

    private var author: some View {
        HStack(spacing: 10) {
            MemberAvatar(name: post.author, url: post.avatar)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    Text(post.author).fontWeight(.semibold).layoutPriority(1)
                    if let username = post.username {
                        Text("@\(username)").foregroundStyle(Color.marchMuted)
                    }
                    Text("· \(timestamp)").font(.caption).foregroundStyle(Color.marchMuted).fixedSize()
                }.lineLimit(1)
                Text(post.sport).font(.footnote).foregroundStyle(Color.marchMuted)
            }
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                if linksToProfile, let id = post.userId {
                    NavigationLink(value: id) { author }.buttonStyle(.plain)
                } else {
                    author
                }
                Spacer(minLength: 0)
                ShareLink(item: detail) { Image(systemName: "square.and.arrow.up").frame(width: 32, height: 40) }
                    .foregroundStyle(Color.marchMuted)
            }
            if let photo = post.photo {
                AsyncImage(url: photo) { phase in
                    if let image = phase.image { image.resizable().scaledToFit() }
                }.padding(.horizontal, -16)
            }
            if let notes = post.notes, !notes.isEmpty {
                Text(notes).foregroundStyle(.primary.opacity(0.8)).lineSpacing(2).fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 10) {
                if let metric = post.metric {
                    Text(metric).fontWeight(.semibold)
                    Text("/").foregroundStyle(Color.marchMuted)
                }
                Text("\(post.points.formatted(.number.precision(.fractionLength(2)))) pts")
                    .foregroundStyle(post.points < 0 ? Color.red : post.bonus == true ? .marchBonus : .primary)
            }.font(.system(.subheadline, design: .monospaced, weight: .medium))
            HStack(spacing: 22) {
                Label("\(post.likes ?? 0)", systemImage: post.likedByUser == true ? "heart.fill" : "heart")
                    .foregroundStyle(post.likedByUser == true ? Color.red : .marchMuted)
                    .accessibilityLabel("\(post.likes ?? 0) likes")
                Link(destination: detail) {
                    Label("\(post.comments ?? 0)", systemImage: "bubble.right")
                }.accessibilityLabel("\(post.comments ?? 0) comments, open on web")
            }.foregroundStyle(Color.marchMuted).font(.subheadline).labelStyle(.titleAndIcon)
        }.font(.subheadline).padding(.horizontal, 16).padding(.vertical, 15)
        Divider()
    }
}
