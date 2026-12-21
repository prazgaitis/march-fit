import SwiftUI

struct ActivityRow: View {
    let post: Feed.Post
    let challengeID: String

    private var detail: URL {
        API.site.appending(path: "challenges/\(challengeID)/activities/\(post.id)")
    }

    var linksToProfile = true
    let openMention: (String) -> Void

    private func noteText(_ notes: String) -> some View {
        let parts = post.noteParts ?? []
        var text = AttributedString()
        for (index, part) in parts.enumerated() {
            var span = AttributedString(part.text)
            if part.userId != nil {
                span.link = URL(string: "marchfit://mention/\(index)")
                span.foregroundColor = Color.marchLink
            }
            text.append(span)
        }
        return Text(parts.isEmpty ? AttributedString(notes) : text)
            .environment(\.openURL, OpenURLAction { url in
                guard url.scheme == "marchfit", url.host == "mention",
                      let index = Int(url.lastPathComponent), parts.indices.contains(index),
                      let id = parts[index].userId else { return .discarded }
                openMention(id)
                return .handled
            })
    }

    private var timestamp: String {
        guard let ms = post.createdAt else { return post.day }
        let age = max(0, Int(Date().timeIntervalSince1970 - ms / 1000))
        if age < 60 { return "now" }
        if age < 3600 { return "\(age / 60)m" }
        if age < 86400 { return "\(age / 3600)h" }
        if age < 604800 { return "\(age / 86400)d" }
        return Date(timeIntervalSince1970: ms / 1000).formatted(.dateTime.month(.abbreviated).day())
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

            }
            if let photo = post.photo {
                AsyncImage(url: photo) { phase in
                    if let image = phase.image { image.resizable().scaledToFit() }
                }.padding(.horizontal, -16)
            }
            if let notes = post.notes, !notes.isEmpty {
                noteText(notes).foregroundStyle(.primary.opacity(0.8)).lineSpacing(2).fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 10) {
                if let metric = post.metric {
                    Text(metric).fontWeight(.semibold)
                    Text("/").foregroundStyle(Color.marchMuted)
                }
                Text("\(post.points.formatted(.number.precision(.fractionLength(2)))) pts")
                    .foregroundStyle(post.points < 0 ? Color.red : post.bonus == true ? .marchBonus : .marchLink)
            }.font(.system(.subheadline, design: .monospaced, weight: .medium))
            HStack(spacing: 22) {
                Label("\(post.likes ?? 0)", systemImage: post.likedByUser == true ? "heart.fill" : "heart")
                    .foregroundStyle(post.likedByUser == true ? Color.red : .marchMuted)
                    .accessibilityLabel("\(post.likes ?? 0) likes")
                // TODO: Open the native comment thread when activity details are available.
                Label("\(post.comments ?? 0)", systemImage: "bubble.right")
                    .accessibilityLabel("\(post.comments ?? 0) comments")
                Spacer()
                ShareLink(item: detail) { Image(systemName: "square.and.arrow.up").frame(width: 32, height: 40) }
                    .foregroundStyle(Color.marchMuted)
                // TODO: Add the activity menu when native detail and reporting screens exist.
            }.foregroundStyle(Color.marchMuted).font(.subheadline).labelStyle(.titleAndIcon)
        }.font(.subheadline).padding(.horizontal, 16).padding(.vertical, 15)
        Divider()
    }
}

struct StoryStrip: View {
    let feed: Feed
    let challenge: Feed.Challenge
    let revision: Int
    @State private var stories: [Feed.Story] = []
    @State private var selected: Feed.Story?
    @State private var failed = false

    private func portrait(_ name: String, _ url: URL?, mine: Bool) -> some View {
        VStack(spacing: 7) {
            MemberAvatar(name: name, url: url, size: 62).padding(4)
                .overlay(Circle().stroke(LinearGradient(colors: [.indigo, .pink, .orange], startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: 2))
            Text(mine ? "Your story" : name).font(.caption).lineLimit(1).foregroundStyle(.secondary)
        }.frame(width: 76)
    }

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 10) {
                if let own = stories.first(where: { $0.id == feed.account }) {
                    Button { selected = own } label: { portrait(own.user.username, own.user.avatarUrl, mine: true) }
                } else if let person = feed.identity {
                    // TODO: Offer Add Story for active challenges once the native workout composer supports media.
                    NavigationLink(value: feed.account) {
                        VStack(spacing: 6) {
                            MemberAvatar(name: person.name, url: person.avatar, size: 64)
                            Text("My results").font(.caption)
                        }
                    }
                }
                ForEach(stories.filter { $0.id != feed.account }) { story in
                    Button { selected = story } label: {
                        portrait(story.user.username, story.user.avatarUrl, mine: false)
                    }
                }
                if failed { Button("Retry stories") { Task { await load() } } }
            }.buttonStyle(.plain).padding(.horizontal, 16).padding(.vertical, 12)
        }
        .task(id: revision) { await load() }
        .fullScreenCover(item: $selected) { story in
            StoryReader(story: story)
        }
    }

    private func load() async {
        do {
            let page = try await API.feed(archive: feed.archive, stories: true)
            guard page.account == feed.account, page.challenge?.id == challenge.id else { return }
            stories = page.stories ?? []
            failed = false
        } catch { if !Task.isCancelled { failed = true } }
    }
}

private struct StoryReader: View {
    let story: Feed.Story
    @Environment(\.dismiss) private var dismiss
    @State private var index = 0
    var body: some View {
        VStack {
            HStack(spacing: 4) {
                ForEach(story.slides.indices, id: \.self) { i in
                    Capsule().fill(.white.opacity(i <= index ? 1 : 0.35)).frame(height: 3)
                }
            }
            HStack {
                MemberAvatar(name: story.user.username, url: story.user.avatarUrl, size: 34)
                Text(story.user.name ?? story.user.username).bold()
                Spacer()
                Button("Close", systemImage: "xmark") { dismiss() }.labelStyle(.iconOnly).padding()
            }
            TabView(selection: $index) {
                ForEach(story.slides.indices, id: \.self) { i in
                    let slide = story.slides[i]
                    VStack {
                        AsyncImage(url: slide.mediaUrl) { phase in
                            if let image = phase.image { image.resizable().scaledToFit() }
                            else if phase.error != nil { ContentUnavailableView("Media unavailable", systemImage: "photo") }
                            else { ProgressView() }
                        }
                        Text("\(slide.activityType ?? "Workout") · \(slide.pointsEarned.formatted()) pts").bold()
                    }.tag(i)
                }
            }.tabViewStyle(.page(indexDisplayMode: .never))
        }.padding().foregroundStyle(.white).background(Color.black.ignoresSafeArea())
    }
}
