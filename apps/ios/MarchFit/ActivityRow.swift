import SwiftUI

/// Double-tapping media likes it, never unlikes it, and pops a heart where the finger landed.
struct DoubleTapLike: ViewModifier {
    private struct Heart: Identifiable {
        let id = UUID()
        let point: CGPoint
        let tilt = Double.random(in: -16...16)
    }

    @EnvironmentObject private var social: Social
    let id, challenge: String
    let likes: Int
    let liked: Bool
    @State private var hearts: [Heart] = []

    func body(content: Content) -> some View {
        content
            .contentShape(Rectangle())
            // Ahead of the media's own tap, so a double tap doesn't also open or play it.
            .highPriorityGesture(SpatialTapGesture(count: 2).onEnded { tap in
                hearts.append(Heart(point: tap.location))
                let current = social.reactions[id] ?? Social.Reaction(liked: liked, count: likes)
                if !current.liked { social.like(id, challenge: challenge, current: current) }
            })
            .overlay {
                ForEach(hearts) { heart in
                    HeartPop(tilt: heart.tilt) { hearts.removeAll { $0.id == heart.id } }
                        .position(heart.point)
                }
                .allowsHitTesting(false).accessibilityHidden(true)
            }
    }
}

private struct HeartPop: View {
    private struct Pose { var scale = 0.2, opacity = 0.0, lift = 0.0 }
    @Environment(\.accessibilityReduceMotion) private var reduced
    let tilt: Double
    let done: () -> Void
    @State private var popped = false

    var body: some View {
        Image(systemName: "heart.fill")
            .font(.system(size: 92))
            .foregroundStyle(.red)
            .shadow(color: .black.opacity(0.35), radius: 10, y: 4)
            .rotationEffect(.degrees(reduced ? 0 : tilt))
            .keyframeAnimator(initialValue: Pose(), trigger: popped) { heart, pose in
                heart.scaleEffect(reduced ? 1 : pose.scale)
                    .offset(y: reduced ? 0 : pose.lift)
                    .opacity(pose.opacity)
            } keyframes: { _ in
                KeyframeTrack(\.scale) {
                    SpringKeyframe(1, duration: 0.55, spring: .bouncy(duration: 0.35, extraBounce: 0.2))
                    CubicKeyframe(1.15, duration: 0.35)
                }
                KeyframeTrack(\.opacity) {
                    LinearKeyframe(1, duration: 0.08)
                    LinearKeyframe(1, duration: 0.52)
                    LinearKeyframe(0, duration: 0.3)
                }
                KeyframeTrack(\.lift) {
                    LinearKeyframe(0, duration: 0.5)
                    CubicKeyframe(-70, duration: 0.4)
                }
            }
            .task {
                popped = true
                try? await Task.sleep(for: .seconds(1))
                done()
            }
    }
}

/// Swipe through a workout's photos and videos. The first photo sets the shape, as on other photo feeds.
struct MediaCarousel: View {
    struct Item { let url: URL; let video: URL? }
    let items: [Item]
    var open: (() -> Void)?
    @State private var page: Int? = 0
    @State private var ratio: CGFloat = 1

    var body: some View {
        VStack(spacing: 10) {
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 0) {
                    ForEach(items.indices, id: \.self) { index in
                        slide(items[index], first: index == 0)
                            .containerRelativeFrame([.horizontal, .vertical])
                            .clipped()
                            .contentShape(Rectangle())
                            .accessibilityLabel("\(items[index].video == nil ? "Photo" : "Video") \(index + 1) of \(items.count)")
                    }
                }.scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $page)
            .aspectRatio(ratio, contentMode: .fit)

            HStack(spacing: 6) {
                ForEach(items.indices, id: \.self) { index in
                    Circle().fill(index == (page ?? 0) ? Color.marchLink : .marchMuted.opacity(0.4)).frame(width: 6, height: 6)
                }
            }.accessibilityHidden(true)
        }
    }

    @ViewBuilder private func slide(_ item: Item, first: Bool) -> some View {
        if let video = item.video {
            WorkoutVideoCard(url: video, posterURL: item.url).frame(maxHeight: .infinity).background(.black)
        } else {
            Color.marchSurface.overlay {
                AsyncImage(url: item.url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                            .background(GeometryReader { size in
                                // Between a 4:5 portrait and a wide landscape.
                                Color.clear.onAppear {
                                    if first, size.size.height > 0 { ratio = min(max(size.size.width / size.size.height, 0.8), 1.91) }
                                }
                            })
                    } else if phase.error != nil {
                        Text("Photo unavailable").foregroundStyle(Color.marchMuted)
                    } else {
                        ProgressView()
                    }
                }
            }
            .onTapGesture { open?() }
        }
    }
}

struct ActivityRow: View {
    let post: Feed.Post
    let challengeID: String
    let account: String
    @EnvironmentObject var social: Social
    @State private var showingDetail = false

    private func openOrLike(_ double: Bool) {
        if !double { showingDetail = true; return }
        let current = social.reactions[post.id] ?? Social.Reaction(liked: post.likedByUser == true, count: post.likes ?? 0)
        if !current.liked { social.like(post.id, challenge: challengeID, current: current) }
    }

    private var doubleTapLike: DoubleTapLike {
        DoubleTapLike(id: post.id, challenge: challengeID, likes: post.likes ?? 0, liked: post.likedByUser == true)
    }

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
                if linksToProfile, let target = post.userId, target != account {
                    FollowButton(target: target, challenge: challengeID).labelStyle(.iconOnly)
                        .font(.system(size: 23)).frame(height: 40).contentShape(Rectangle().inset(by: -8))
                }

            }
            if let media = post.media, media.count > 1 {
                MediaCarousel(items: media.map { .init(url: $0.url, video: $0.videoUrl) }) { showingDetail = true }
                    .modifier(doubleTapLike)
                    .padding(.horizontal, -16)
            } else if let video = post.videoUrl {
                WorkoutVideoCard(url: video, posterURL: post.photo).modifier(doubleTapLike)
            } else if let photo = post.photo {
                AsyncImage(url: photo) { phase in
                    if let image = phase.image { image.resizable().scaledToFit() }
                }.padding(.horizontal, -16)
                    .onTapGesture { openOrLike(false) }
                    .modifier(doubleTapLike)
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
                .contentShape(Rectangle())
                .onTapGesture(count: 2) { openOrLike(true) }
                .onTapGesture { openOrLike(false) }
            HStack(spacing: 18) {
                Reactions(id: post.id, challenge: challengeID, likes: post.likes ?? 0, comments: post.comments ?? 0, liked: post.likedByUser == true)
                    .padding(.leading, -2) // the heart's own side bearing
                Spacer()
                ShareLink(item: detail) { Image(systemName: "square.and.arrow.up").font(.system(size: 20)).frame(height: 44).contentShape(Rectangle().inset(by: -7)) }
                    .foregroundStyle(Color.marchMuted)
                Button("Activity details", systemImage: "ellipsis") { showingDetail = true }.labelStyle(.iconOnly)
                    .font(.system(size: 20)).frame(height: 44).contentShape(Rectangle().inset(by: -7))
            // The buttons keep full-height tap targets without the empty space around them.
            }.padding(.vertical, -9).foregroundStyle(Color.marchMuted).font(.subheadline).labelStyle(.titleAndIcon)
        }.font(.subheadline).padding(.horizontal, 16).padding(.vertical, 15)
            .sheet(isPresented: $showingDetail) {
                NavigationStack {
                    WorkoutDetail(api: SocialAPI(challenge: challengeID), id: post.id)
                        .toolbar { Button("Done") { showingDetail = false } }
                }
            }
        Divider()
    }
}

/// Each feed tab shows the same stories, so they load once here.
@MainActor final class StoryStore: ObservableObject {
    @Published private(set) var stories: [Feed.Story] = []
    @Published private(set) var failed = false
    private var challenge: String?

    func load(_ feed: Feed) async {
        guard let id = feed.challenge?.id else { return }
        if challenge != id {
            challenge = id
            stories = []
            failed = false
        }
        do {
            let page = try await API.feed(archive: feed.archive, stories: true)
            guard page.account == feed.account, page.challenge?.id == id, challenge == id else { return }
            stories = page.stories ?? []
            failed = false
        } catch { if !Task.isCancelled, challenge == id { failed = true } }
    }
}

struct StoryStrip: View {
    let feed: Feed
    let challenge: Feed.Challenge
    @ObservedObject var store: StoryStore
    let compose: () -> Void
    @State private var selected: Feed.Story?

    private var stories: [Feed.Story] { store.stories }

    private func portrait(_ name: String, _ url: URL?, mine: Bool) -> some View {
        VStack(spacing: 7) {
            MemberAvatar(name: name, url: url, size: 62).padding(4)
                .overlay(Circle().stroke(LinearGradient(colors: [.marchRose, .marchBonus], startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: 2))
            Text(mine ? "Your story" : name).font(.caption).lineLimit(1).foregroundStyle(Color.marchMuted)
        }.frame(width: 76)
    }

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 10) {
                if let own = stories.first(where: { $0.id == feed.account }) {
                    Button { selected = own } label: { portrait(own.user.username, own.user.avatarUrl, mine: true) }
                } else if let person = feed.identity {
                    if feed.archive == nil {
                        Button(action: compose) {
                            VStack(spacing: 7) {
                                MemberAvatar(name: person.name, url: person.avatar, size: 66)
                                    .overlay(alignment: .bottomTrailing) {
                                        Image(systemName: "plus.circle.fill").symbolRenderingMode(.palette)
                                            .foregroundStyle(.white, Color.marchLink).font(.title3)
                                    }
                                Text("Your story").font(.caption)
                            }
                        }
                    } else {
                        NavigationLink(value: feed.account) { portrait(person.name, person.avatar, mine: true) }
                    }
                }
                ForEach(stories.filter { $0.id != feed.account }) { story in
                    Button { selected = story } label: {
                        portrait(story.user.username, story.user.avatarUrl, mine: false)
                    }
                }
                if store.failed { Button("Retry stories") { Task { await store.load(feed) } } }
            }.buttonStyle(.plain).padding(.horizontal, 16).padding(.vertical, 12)
        }
        .fullScreenCover(item: $selected) { story in
            StoryReader(story: story, challenge: challenge.id)
        }
    }
}

private struct StoryReader: View {
    let story: Feed.Story
    let challenge: String
    @Environment(\.dismiss) private var dismiss
    @State private var index = 0

    private func edge(_ label: String, action: @escaping () -> Void) -> some View {
        Color.clear.contentShape(Rectangle())
            .onTapGesture(perform: action)
            .accessibilityElement().accessibilityLabel(label).accessibilityAddTraits(.isButton)
            .accessibilityAction(.default, action)
    }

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
                        Group {
                            if let video = slide.videoUrl, i == index {
                                WorkoutVideoCard(url: video, posterURL: slide.mediaUrl)
                            } else {
                                AsyncImage(url: slide.mediaUrl) { phase in
                                    if let image = phase.image { image.resizable().scaledToFit() }
                                    else if phase.error != nil { ContentUnavailableView("Media unavailable", systemImage: "photo") }
                                    else { ProgressView() }
                                }
                            }
                        }.modifier(DoubleTapLike(id: slide.activityId, challenge: challenge, likes: slide.likes, liked: slide.likedByUser))
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            // The edges turn the page at once; the middle is left for liking and playing.
                            .overlay {
                                HStack(spacing: 0) {
                                    edge("Previous") { index = max(0, i - 1) }
                                    Color.clear.allowsHitTesting(false)
                                    edge("Next") { if i + 1 < story.slides.count { index = i + 1 } else { dismiss() } }
                                }
                            }
                        Text("\(slide.activityType ?? "Workout") · \(slide.pointsEarned.formatted()) pts").bold()
                        Reactions(id: slide.activityId, challenge: challenge, likes: slide.likes, comments: slide.comments, liked: slide.likedByUser)
                    }.tag(i)
                }
            }.tabViewStyle(.page(indexDisplayMode: .never))
        }.padding().foregroundStyle(.white).background(Color.black.ignoresSafeArea())
    }
}
