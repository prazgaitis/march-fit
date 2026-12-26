import SwiftUI

struct Person: Decodable, Identifiable, Hashable {
    let id, username: String
    let name: String?
    let avatarUrl: URL?
    var title: String { name ?? username }
}

struct SocialAPI {
    let challenge: String
    func call<T: Decodable>(_ action: String, _ args: [String: Any] = [:]) async throws -> T {
        var body = args
        body["action"] = action
        body["today"] = API.day()
        body["challengeId"] = challenge
        let data = try await API.request("api/v1/social", body: body)
        return try JSONDecoder().decode(T.self, from: data)
    }
    struct Success: Decodable {}
    func send(_ action: String, _ args: [String: Any] = [:]) async throws {
        let _: Success = try await call(action, args)
    }
}

@MainActor final class Social: ObservableObject {
    @Published var follows: Set<String> = []
    @Published var followRevision = 0
    @Published var pending = Set<String>()
    @Published var poked = Set<String>()
    @Published var reactions = [String: Reaction]()
    @Published var reposts = [String: Reaction]()
    @Published var counts = [String: Int]()
    @Published var error: String?
    struct Reaction: Decodable { var liked: Bool; var count: Int }
    struct Following: Decodable { let ids: [String] }

    func load(_ challenge: String) async {
        do {
            let result: Following = try await SocialAPI(challenge: challenge).call("following")
            follows = Set(result.ids)
        } catch { self.error = "Couldn’t load follows. Pull down to refresh." }
    }

    func like(_ id: String, challenge: String, current: Reaction) {
        guard pending.insert(id).inserted else { return }
        reactions[id] = Reaction(liked: !current.liked, count: max(0, current.count + (current.liked ? -1 : 1)))
        Task {
            defer { pending.remove(id) }
            do {
                struct Result: Decodable { let liked: Bool }
                let result: Result = try await SocialAPI(challenge: challenge).call("like", ["activityId": id])
                reactions[id]?.liked = result.liked
            } catch {
                reactions[id] = current
                self.error = "Couldn’t save like. Refresh and try again."
            }
        }
    }

    func repost(_ id: String, challenge: String, current: Reaction) {
        let key = "repost \(id)"
        guard pending.insert(key).inserted else { return }
        reposts[id] = Reaction(liked: !current.liked, count: max(0, current.count + (current.liked ? -1 : 1)))
        Task {
            defer { pending.remove(key) }
            do {
                struct Result: Decodable { let reposted: Bool; let reposts: Int }
                let result: Result = try await WorkoutAPI(challenge: challenge).call("repost", ["activityId": id])
                reposts[id] = Reaction(liked: result.reposted, count: result.reposts)
            } catch {
                reposts[id] = current
                self.error = "Couldn’t update repost. Please try again."
            }
        }
    }

    func interact(_ action: String, target: String, challenge: String) {
        guard pending.insert(target).inserted else { return }
        Task {
            defer { pending.remove(target) }
            do {
                let api = SocialAPI(challenge: challenge)
                if action == "poke" {
                    try await api.send(action, ["userId": target])
                    poked.insert(target)
                } else {
                    struct Result: Decodable { let isFollowing: Bool }
                    let result: Result = try await api.call(action, ["userId": target])
                    if result.isFollowing { follows.insert(target) } else { follows.remove(target) }
                    followRevision += 1
                }
            } catch { self.error = "Couldn’t save that action. Please try again." }
        }
    }
}

struct FollowButton: View {
    @EnvironmentObject var social: Social
    let target, challenge: String
    var body: some View {
        let following = social.follows.contains(target)
        Button {
            social.interact("follow", target: target, challenge: challenge)
        } label: {
            Label(following ? "Following" : "Follow", systemImage: following ? "person.badge.minus" : "person.badge.plus")
        }.disabled(social.pending.contains(target))
    }
}

struct Reactions: View {
    @EnvironmentObject var social: Social
    let id, challenge: String
    let likes, comments: Int
    let liked: Bool
    var tint = Color.marchMuted
    /// Opens the comments once, for people arriving from a comment notification.
    var openThread = false
    @State private var openedThread = false
    @State private var likers = false
    @State private var thread = false
    var body: some View {
        let reaction = social.reactions[id] ?? .init(liked: liked, count: likes)
        let count = social.counts[id] ?? comments
        HStack(spacing: 0) {
            Button {
                social.like(id, challenge: challenge, current: reaction)
            } label: {
                Image(systemName: reaction.liked ? "heart.fill" : "heart")
                    .foregroundStyle(reaction.liked ? Color.red : tint)
                    .symbolEffect(.bounce, value: reaction.liked)
                    .font(.system(size: 22))
                    .frame(height: 44).contentShape(Rectangle().inset(by: -7))
            }.accessibilityLabel(reaction.liked ? "Unlike" : "Like")
                .sensoryFeedback(.impact(weight: .light), trigger: reaction.liked)
            if reaction.count > 0 {
                Button { likers = true } label: {
                    Text("\(reaction.count)").padding(.leading, 6).frame(minWidth: 22, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                }.accessibilityLabel("View \(reaction.count) likes")
            }
            Button { thread = true } label: {
                HStack(spacing: 6) {
                    Image(systemName: "bubble.right").font(.system(size: 21))
                    if count > 0 { Text("\(count)") }
                }.frame(minHeight: 44).contentShape(Rectangle().inset(by: -7))
            }.padding(.leading, 16).accessibilityLabel("View \(count) comments")
        }.buttonStyle(.plain)
        .onAppear {
            guard openThread, !openedThread else { return }
            openedThread = true
            thread = true
        }
        .sheet(isPresented: $likers) { PeopleSheet(api: SocialAPI(challenge: challenge), activity: id).foregroundStyle(Color.marchInk) } // sheets inherit the row's colour
        .sheet(isPresented: $thread) { Comments(api: SocialAPI(challenge: challenge), activity: id, count: count).foregroundStyle(Color.marchInk) }
    }
}

struct PeopleSheet: View {
    struct Page: Decodable { let people: [Person] }
    @Environment(\.dismiss) var dismiss
    let api: SocialAPI
    var activity: String?
    var pick: ((Person) -> Void)?
    @State private var people: [Person]?
    @State private var search = ""
    @State private var failed = false

    var body: some View {
        NavigationStack {
            MarchList {
                if let people {
                    if people.isEmpty { Text("No likes yet").foregroundStyle(Color.marchMuted) }
                    ForEach(people.filter { search.isEmpty || ($0.title + $0.username).localizedCaseInsensitiveContains(search) }) { person in
                        let row = HStack {
                                MemberAvatar(name: person.title, url: person.avatarUrl)
                                VStack(alignment: .leading) {
                                    Text(person.title).bold()
                                    Text("@\(person.username)").foregroundStyle(Color.marchMuted)
                                }
                                Spacer(minLength: 0)
                            }.contentShape(Rectangle())
                        if let pick {
                            Button { pick(person); dismiss() } label: { row }.buttonStyle(.plain)
                        } else { row }
                    }
                } else if failed { Button("Retry") { Task { await load() } } }
                else { ProgressView() }
            }.navigationTitle(activity == nil ? "Members" : "Likes")
                .searchable(text: $search)
                .toolbar { Button("Done") { dismiss() }.foregroundStyle(.tint) }
        }.task { await load() }
    }

    func load() async {
        do {
            let page: Page = try await api.call(activity == nil ? "members" : "likers", activity.map { ["activityId": $0] } ?? [:])
            people = page.people
        } catch { failed = true }
    }
}

struct Comments: View {
    struct Item: Decodable, Identifiable {
        let id, notes: String
        let author: Person
        let likes: Int
        let mine, liked: Bool
        /// Challenge admins can delete anyone's.
        let canDelete: Bool?
    }
    struct Page: Decodable { let items: [Item]; let cursor: String? }
    @EnvironmentObject var social: Social
    @Environment(\.dismiss) var dismiss
    let api: SocialAPI
    let activity: String
    let count: Int
    @State private var items = [Item]()
    @State private var cursor: String?
    @State private var mention: Person?
    @State private var choosing = false
    @State private var draft = ""
    @State private var busy = false
    @State private var failed = false
    @FocusState private var typing: Bool

    var body: some View {
        NavigationStack {
            List {
                Group {
                    if failed { Button("Couldn’t update comments. Retry loading") { run() } }
                    if items.isEmpty && !busy && !failed {
                        ContentUnavailableView("No comments yet", systemImage: "bubble.left.and.bubble.right", description: Text("Be the first to cheer them on."))
                    }
                    ForEach(items) { item in
                        HStack(alignment: .top, spacing: 12) {
                            MemberAvatar(name: item.author.title, url: item.author.avatarUrl, size: 34)
                            VStack(alignment: .leading, spacing: 5) {
                                Text(item.author.title).font(.subheadline.bold())
                                Text(item.notes)
                                HStack(spacing: 8) {
                                    Button("Reply") { mention = item.author; typing = true }.font(.caption.bold()).foregroundStyle(Color.marchMuted)
                                    if !item.mine {
                                        SafetyMenu(api: api, person: item.author, target: "comment", targetID: item.id) { run() }
                                    }
                                }
                            }
                            Spacer()
                            Button { run("likeComment", comment: item.id) } label: {
                                VStack { Image(systemName: item.liked ? "heart.fill" : "heart"); Text("\(item.likes)") }
                                    .foregroundStyle(item.liked ? Color.red : .marchMuted).font(.caption)
                            }.accessibilityLabel(item.liked ? "Unlike comment" : "Like comment")
                        }.padding(.vertical, 5).buttonStyle(.borderless)
                            .swipeActions { if item.canDelete ?? item.mine { Button("Delete", role: .destructive) { run("deleteComment", comment: item.id) } } }
                    }
                    if busy { ProgressView() }
                    else if cursor != nil { Button("Older comments") { run(more: true) } }
                }.listRowBackground(Color.clear)
            }.listStyle(.plain).marchCanvas().navigationTitle("Comments").navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Done") { dismiss() }.foregroundStyle(.tint) }
                .safeAreaInset(edge: .bottom) {
                    VStack(alignment: .leading) {
                        if let mention { Button("@\(mention.username)  ×") { self.mention = nil } }
                        HStack {
                            Button("Mention", systemImage: "at") { choosing = true }.labelStyle(.iconOnly).foregroundStyle(.tint)
                            TextField("Add a comment…", text: $draft, axis: .vertical).focused($typing).lineLimit(1...5)
                            let blocked = draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || draft.count > 2000
                            Button("Send", systemImage: "arrow.up.circle.fill") { run("comment") }
                                .labelStyle(.iconOnly).font(.title2).disabled(blocked)
                                .foregroundStyle(blocked ? AnyShapeStyle(Color.marchMuted) : AnyShapeStyle(.tint))
                        }
                    }.padding().background(Color.marchSurface).disabled(busy)
                }
        }.onAppear { if items.isEmpty { run() } }
            .sheet(isPresented: $choosing) { PeopleSheet(api: api, pick: { mention = $0; typing = true }) }
    }

    func run(_ action: String = "comments", comment: String? = nil, more: Bool = false) {
        guard !busy else { return }
        busy = true
        failed = false
        Task {
            defer { busy = false }
            do {
                var args: [String: Any] = ["activityId": activity]
                if more { args["cursor"] = cursor }
                if action != "comments" {
                    args["commentId"] = comment
                    args["text"] = draft
                    args["mention"] = mention?.id
                    try await api.send(action, args)
                    if action == "comment" { draft = ""; mention = nil; typing = false }
                    let delta = action == "comment" ? 1 : action == "deleteComment" ? -1 : 0
                    social.counts[activity] = max(0, (social.counts[activity] ?? count) + delta)
                }
                let page: Page = try await api.call("comments", args)
                items = (more ? items : []) + page.items
                cursor = page.cursor
            } catch { failed = true }
        }
    }
}

struct Inbox: View {
    struct Notice: Decodable, Identifiable, Hashable {
        let id, type: String
        let actor: Person
        let createdAt: Double
        let unread: Bool
        let activityId, challengeId, threadId, feedbackId: String?
        var aboutComment: Bool { ["comment", "comment_like", "comment_mention"].contains(type) }
        var message: String {
            switch type {
            case "like": "liked your workout"
            case "comment": "commented on your workout"
            case "comment_like": "liked your comment"
            case "comment_mention", "mention": "mentioned you"
            case "forum_reply": "replied to your forum post"
            case "forum_new_post": "posted in the forum"
            case "forum_mention": "mentioned you in the forum"
            case "poke": "poked you"
            case "new_follower": "followed you"
            case "achievement": "earned an achievement"
            case "feedback_new": "sent feedback"
            case "feedback_reply": "replied about their feedback"
            case "feedback_comment": "replied to your feedback"
            case "feedback_response": "marked your feedback as fixed"
            default: type.replacingOccurrences(of: "_", with: " ")
            }
        }
    }
    struct Page: Decodable { let items: [Notice] }
    let feed: Feed
    let api: SocialAPI
    /// A tapped push notification opens its own item on top of the list.
    var opening: String? = nil
    @State private var page: Page?
    @State private var failed = false
    @State private var opened: Notice?
    @State private var openedPush = false

    @ViewBuilder private func destination(_ item: Notice) -> some View {
        let challenge = item.challengeId ?? api.challenge
        if ["feedback_new", "feedback_reply"].contains(item.type), let id = item.feedbackId {
            AdminFeedback(api: SocialAPI(challenge: challenge), id: id)
        } else if item.type.hasPrefix("feedback_") {
            FeedbackView(api: SocialAPI(challenge: challenge))
        } else if let thread = item.threadId {
            ForumThreadView(feed: context(challenge), challengeID: challenge, postID: thread, onMutated: {})
        } else if let activity = item.activityId {
            WorkoutDetail(api: SocialAPI(challenge: challenge), id: activity, openThread: item.aboutComment)
        } else {
            MemberProfile(feed: context(challenge), userID: item.actor.id)
        }
    }

    var body: some View {
        List {
            Group {
                if failed { Button("Couldn’t update notifications. Retry") { Task { await load() } } }
                if let page {
                    if page.items.isEmpty { ContentUnavailableView("No notifications yet", systemImage: "bell") }
                    ForEach(page.items) { item in
                        NavigationLink { destination(item) } label: {
                            HStack {
                                MemberAvatar(name: item.actor.title, url: item.actor.avatarUrl)
                                VStack(alignment: .leading) {
                                    Text(item.actor.title).bold() + Text(" " + item.message)
                                    Text(shortTimestamp(item.createdAt)).font(.caption).foregroundStyle(Color.marchMuted)
                                }
                                if item.unread { Circle().fill(Color.marchLink).frame(width: 7, height: 7) }
                            }.padding(.vertical, 5)
                        }
                    }
                } else if !failed { ProgressView() }
            }.listRowBackground(Color.clear)
        }.marchCanvas().navigationTitle("Notifications").listStyle(.plain)
            .toolbar { Button("Mark all read") { Task { await load(read: true) } } }
            .navigationDestination(item: $opened) { destination($0) }
            .task { await load() }.refreshable { await load() }
    }
    func context(_ id: String) -> Feed {
        var value = feed
        if let past = feed.history?.first(where: { $0.id == id }) { value.challenge = past }
        return value
    }
    func load(read: Bool = false) async {
        failed = false
        do {
            if read { try await api.send("read") }
            let latest: Page = try await api.call("notifications")
            page = latest
            if let opening, !openedPush {
                openedPush = true
                opened = latest.items.first { $0.id == opening }
            }
        } catch { failed = true }
    }
}
