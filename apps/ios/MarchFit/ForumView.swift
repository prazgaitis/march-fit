import SwiftUI

struct ForumView: View {
    let feed: Feed

    @State private var threads: [ForumThreadSummary] = []
    @State private var cursor: String?
    @State private var isAdmin = false
    @State private var loaded = false
    @State private var loading = false
    @State private var failed = false
    @State private var pendingVotes = Set<String>()
    @State private var selectedThreadID: String?
    @State private var composing = false
    @State private var moderating = false
    @State private var errorMessage: String?

    private var challenge: Feed.Challenge? { feed.challenge }

    var body: some View {
        Group {
            if let challenge {
                let api = ForumAPI(challenge: challenge.id)
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        if failed && threads.isEmpty {
                            VStack(spacing: 12) {
                                ContentUnavailableView(
                                    "Couldn’t load forum",
                                    systemImage: "exclamationmark.triangle",
                                    description: Text("Pull down or tap below to try again.")
                                )
                                Button("Retry") { Task { await load(api: api) } }
                                    .buttonStyle(.bordered)
                            }
                            .padding(.top, 32)
                        } else if loaded && threads.isEmpty && !loading {
                            ContentUnavailableView(
                                "No posts yet",
                                systemImage: "bubble.left.and.bubble.right",
                                description: Text("Start the conversation with your challenge.")
                            )
                            .padding(.top, 48)
                        } else {
                            ForEach(threads) { thread in
                                ForumThreadRow(
                                    thread: thread,
                                    isUpvoting: pendingVotes.contains(thread.id),
                                    onOpen: { selectedThreadID = thread.id },
                                    onUpvote: { toggleUpvote(thread, api: api) }
                                )
                                Divider()
                            }
                            if let cursor {
                                Button {
                                    Task { await load(api: api, moreCursor: cursor) }
                                } label: {
                                    if loading {
                                        ProgressView()
                                    } else {
                                        Text("Older posts")
                                    }
                                }
                                .disabled(loading)
                                .frame(maxWidth: .infinity)
                                .padding()
                            }
                        }
                        if loading && threads.isEmpty {
                            ProgressView()
                                .frame(maxWidth: .infinity)
                                .padding(.top, 48)
                        }
                    }
                }
                .refreshable { await load(api: api) }
                .task(id: challenge.id) {
                    if !loaded { await load(api: api) }
                }
                .navigationDestination(item: $selectedThreadID) { postID in
                    ForumThreadView(
                        feed: feed,
                        challengeID: challenge.id,
                        postID: postID,
                        onMutated: { Task { await load(api: api) } }
                    )
                }
                .toolbar {
                    if isAdmin {
                        ToolbarItem(placement: .topBarTrailing) {
                            Button("Moderate", systemImage: "shield") {
                                moderating = true
                            }
                        }
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("New post", systemImage: "square.and.pencil") {
                            composing = true
                        }
                    }
                }
                .sheet(isPresented: $composing) {
                    ForumComposerSheet(
                        api: api,
                        mode: .newPost
                    ) { createdID in
                        Task { await load(api: api) }
                        if let createdID {
                            selectedThreadID = createdID
                        }
                    }
                }
                .sheet(isPresented: $moderating) {
                    ForumModerationSheet(
                        api: api,
                        onSelectThread: { postID in
                            moderating = false
                            selectedThreadID = postID
                        },
                        onMutated: { Task { await load(api: api) } }
                    )
                }
            } else {
                ContentUnavailableView(
                    "No active challenge",
                    systemImage: "bubble.left.and.bubble.right",
                    description: Text("Join a challenge to participate in the forum.")
                )
            }
        }
        .marchCanvas()
        .navigationTitle("Forum")
        .navigationBarTitleDisplayMode(.inline)
        .alert(
            "Forum",
            isPresented: Binding(
                get: { errorMessage != nil },
                set: { if !$0 { errorMessage = nil } }
            )
        ) {
            Button("OK") { errorMessage = nil }
        } message: {
            Text(errorMessage ?? "")
        }
    }

    private func load(api: ForumAPI, moreCursor: String? = nil) async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        do {
            var args: [String: Any] = [:]
            if let moreCursor { args["cursor"] = moreCursor }
            let page: ForumListPage = try await api.call("list", args)
            if moreCursor != nil {
                let existingIDs = Set(threads.map(\.id))
                threads.append(contentsOf: page.items.filter { !existingIDs.contains($0.id) })
            } else {
                threads = page.items
            }
            cursor = page.cursor
            isAdmin = page.isAdmin
            loaded = true
            failed = false
        } catch {
            if !Task.isCancelled {
                failed = true
                if !threads.isEmpty {
                    errorMessage = "Couldn’t refresh forum posts. Please try again."
                }
            }
        }
    }

    private func toggleUpvote(_ thread: ForumThreadSummary, api: ForumAPI) {
        guard pendingVotes.insert(thread.id).inserted,
              let index = threads.firstIndex(where: { $0.id == thread.id }) else { return }
        let previous = threads[index]
        threads[index].upvoted.toggle()
        threads[index].upvotes = max(0, previous.upvotes + (previous.upvoted ? -1 : 1))

        Task {
            defer { pendingVotes.remove(thread.id) }
            do {
                let result: ForumAPI.UpvoteResult = try await api.call("upvote", ["postId": thread.id])
                if let currentIndex = threads.firstIndex(where: { $0.id == thread.id }) {
                    threads[currentIndex].upvoted = result.upvoted
                }
            } catch {
                if let currentIndex = threads.firstIndex(where: { $0.id == thread.id }) {
                    threads[currentIndex] = previous
                }
                errorMessage = "Couldn’t update upvote. Please try again."
            }
        }
    }
}

private struct ForumThreadRow: View {
    let thread: ForumThreadSummary
    let isUpvoting: Bool
    let onOpen: () -> Void
    let onUpvote: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button(action: onOpen) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        if thread.isPinned {
                            Image(systemName: "pin.fill")
                                .font(.caption2)
                                .foregroundStyle(Color.marchBonus)
                                .rotationEffect(.degrees(45))
                                .accessibilityLabel("Pinned")
                        }
                        Text(thread.title)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.primary)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                    }
                    if !thread.preview.isEmpty {
                        Text(thread.preview)
                            .font(.footnote)
                            .foregroundStyle(Color.marchMuted)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            HStack(spacing: 8) {
                MemberAvatar(name: thread.author.title, url: thread.author.avatarUrl, size: 20)
                Text(thread.author.username)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(Color.marchMuted)
                    .lineLimit(1)
                Text("·")
                    .font(.caption)
                    .foregroundStyle(Color.marchMuted)
                Text(forumRelativeTimestamp(thread.createdAt))
                    .font(.caption)
                    .foregroundStyle(Color.marchMuted)
                    .fixedSize()
                Text("·")
                    .font(.caption)
                    .foregroundStyle(Color.marchMuted)
                Button(action: onUpvote) {
                    HStack(spacing: 3) {
                        Image(systemName: thread.upvoted ? "arrowshape.up.fill" : "arrowshape.up")
                            .font(.caption)
                            .symbolEffect(.bounce, value: thread.upvoted)
                        Text("\(thread.upvotes)")
                            .font(.caption.monospacedDigit().weight(.medium))
                    }
                    .foregroundStyle(thread.upvoted ? Color.marchLink : Color.marchMuted)
                    .padding(.vertical, 4)
                    .padding(.horizontal, 6)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(isUpvoting)
                .accessibilityLabel(thread.upvoted ? "Remove upvote, \(thread.upvotes)" : "Upvote, \(thread.upvotes)")
                .sensoryFeedback(.impact(weight: .light), trigger: thread.upvoted)

                Text("·")
                    .font(.caption)
                    .foregroundStyle(Color.marchMuted)

                Button(action: onOpen) {
                    HStack(spacing: 3) {
                        Image(systemName: "bubble.right")
                            .font(.caption2)
                        Text("\(thread.replies)")
                            .font(.caption.monospacedDigit())
                    }
                    .foregroundStyle(Color.marchMuted)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(thread.replies) replies")

                Spacer(minLength: 0)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(thread.isPinned ? Color.marchBonus.opacity(0.06) : Color.clear)
    }
}

struct ForumThreadView: View {
    let feed: Feed
    let challengeID: String
    let postID: String
    let onMutated: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var detail: ForumDetailResponse?
    @State private var loading = false
    @State private var failed = false
    @State private var pendingVotes = Set<String>()
    @State private var pinning = false
    @State private var replyDraft = ""
    @State private var replyMentions: [Person] = []
    @State private var sendingReply = false
    @State private var pickingMention = false
    @State private var editingTarget: ForumEditTarget?
    @State private var deleteTarget: ForumDeleteTarget?
    @State private var mentionUserID: String?
    @State private var linkedActivityID: String?
    @State private var errorMessage: String?
    @FocusState private var replyFocused: Bool

    private var api: ForumAPI { ForumAPI(challenge: challengeID) }

    private struct ForumEditTarget: Identifiable {
        let id: String
        let title: String?
        let body: String
        let mentions: [Person]
        let isTopLevel: Bool
    }

    private func existingMentions(from parts: [ForumTextPart]) -> [Person] {
        var seen = Set<String>()
        var result: [Person] = []
        for part in parts {
            guard let userId = part.userId, seen.insert(userId).inserted else { continue }
            let username = part.text.hasPrefix("@") ? String(part.text.dropFirst()) : part.text
            guard !username.isEmpty else { continue }
            result.append(Person(id: userId, username: username, name: nil, avatarUrl: nil))
        }
        return result
    }

    private struct ForumDeleteTarget: Identifiable {
        let id: String
        let isTopLevel: Bool
    }

    var body: some View {
        Group {
            if let detail {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        mainPostSection(detail.post)
                        Divider()
                            .padding(.vertical, 14)

                        Text("\(detail.replies.count) \(detail.replies.count == 1 ? "REPLY" : "REPLIES")")
                            .font(.caption.weight(.semibold))
                            .tracking(0.8)
                            .foregroundStyle(Color.marchMuted)
                            .padding(.horizontal, 16)
                            .padding(.bottom, 8)

                        if detail.replies.isEmpty {
                            Text("No replies yet. Be the first to respond.")
                                .font(.footnote)
                                .foregroundStyle(Color.marchMuted)
                                .padding(.horizontal, 16)
                                .padding(.vertical, 12)
                        } else {
                            ForEach(detail.replies) { reply in
                                replyRow(reply)
                                Divider()
                                    .padding(.leading, 16)
                            }
                        }
                    }
                    .padding(.bottom, 24)
                }
                .refreshable { await load() }
                .safeAreaInset(edge: .bottom) {
                    replyBar
                }
            } else if failed {
                VStack(spacing: 12) {
                    ContentUnavailableView(
                        "Post unavailable",
                        systemImage: "exclamationmark.triangle",
                        description: Text("This post may have been deleted or couldn’t be loaded.")
                    )
                    Button("Retry") { Task { await load() } }
                        .buttonStyle(.bordered)
                }
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .marchCanvas()
        .navigationTitle("Thread")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: postID) { await load() }
        .navigationDestination(item: $mentionUserID) { userID in
            MemberProfile(feed: feed, userID: userID)
        }
        .navigationDestination(item: $linkedActivityID) { activityID in
            WorkoutDetail(api: SocialAPI(challenge: challengeID), id: activityID)
        }
        .sheet(isPresented: $pickingMention) {
            ForumMentionPickerSheet(api: api) { person in
                insertReplyMention(person)
                replyFocused = true
            }
        }
        .sheet(item: $editingTarget) { target in
            ForumComposerSheet(
                api: api,
                mode: target.isTopLevel
                    ? .editPost(postId: target.id, title: target.title ?? "", body: target.body, mentions: target.mentions)
                    : .editReply(postId: target.id, body: target.body, mentions: target.mentions)
            ) { _ in
                Task {
                    await load()
                    onMutated()
                }
            }
        }
        .confirmationDialog(
            "Delete this post?",
            isPresented: Binding(
                get: { deleteTarget != nil },
                set: { if !$0 { deleteTarget = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("Delete", role: .destructive) {
                if let target = deleteTarget {
                    Task { await performDelete(target) }
                }
            }
            Button("Cancel", role: .cancel) { deleteTarget = nil }
        } message: {
            Text(deleteTarget?.isTopLevel == true
                 ? "This removes the thread from the forum."
                 : "This removes the reply from this thread.")
        }
        .alert(
            "Forum",
            isPresented: Binding(
                get: { errorMessage != nil },
                set: { if !$0 { errorMessage = nil } }
            )
        ) {
            Button("OK") { errorMessage = nil }
        } message: {
            Text(errorMessage ?? "")
        }
    }

    @ViewBuilder
    private func mainPostSection(_ post: ForumPostDetail) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 6) {
                if post.isPinned {
                    Image(systemName: "pin.fill")
                        .font(.subheadline)
                        .foregroundStyle(Color.marchBonus)
                        .rotationEffect(.degrees(45))
                        .padding(.top, 3)
                }
                Text(post.title)
                    .font(.title3.bold())
                    .foregroundStyle(.primary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Button {
                mentionUserID = post.author.id
            } label: {
                HStack(spacing: 8) {
                    MemberAvatar(name: post.author.title, url: post.author.avatarUrl, size: 28)
                    Text(post.author.username)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.primary)
                    Text("·")
                        .foregroundStyle(Color.marchMuted)
                    Text(forumRelativeTimestamp(post.createdAt))
                        .font(.caption)
                        .foregroundStyle(Color.marchMuted)
                    if post.updatedAt != post.createdAt {
                        Text("· edited")
                            .font(.caption)
                            .italic()
                            .foregroundStyle(Color.marchMuted)
                    }
                }
            }
            .buttonStyle(.plain)

            ForumRichText(bodyText: post.body, parts: post.parts) { userID in
                mentionUserID = userID
            }

            if !post.activityLinks.isEmpty {
                VStack(spacing: 8) {
                    ForEach(post.activityLinks) { link in
                        Button {
                            linkedActivityID = link.id
                        } label: {
                            ForumActivityLinkCard(link: link)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            HStack(spacing: 14) {
                Button {
                    toggleMainUpvote()
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: post.upvoted ? "arrowshape.up.fill" : "arrowshape.up")
                            .symbolEffect(.bounce, value: post.upvoted)
                        Text("\(post.upvotes)")
                            .font(.subheadline.monospacedDigit().weight(.medium))
                    }
                    .foregroundStyle(post.upvoted ? Color.marchLink : Color.marchMuted)
                    .padding(.vertical, 6)
                }
                .buttonStyle(.plain)
                .disabled(pendingVotes.contains(post.id))
                .sensoryFeedback(.impact(weight: .light), trigger: post.upvoted)

                if post.canPin {
                    Button {
                        Task { await togglePin() }
                    } label: {
                        Label(post.isPinned ? "Unpin" : "Pin", systemImage: post.isPinned ? "pin.slash" : "pin")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(post.isPinned ? Color.marchBonus : Color.marchMuted)
                    }
                    .buttonStyle(.plain)
                    .disabled(pinning)
                }

                if post.canEdit {
                    Button {
                        editingTarget = ForumEditTarget(
                            id: post.id,
                            title: post.title,
                            body: post.body,
                            mentions: existingMentions(from: post.parts),
                            isTopLevel: true
                        )
                    } label: {
                        Label("Edit", systemImage: "pencil")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(Color.marchMuted)
                    }
                    .buttonStyle(.plain)
                }

                if post.canDelete {
                    Button(role: .destructive) {
                        deleteTarget = ForumDeleteTarget(id: post.id, isTopLevel: true)
                    } label: {
                        Label("Delete", systemImage: "trash")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(Color.red.opacity(0.85))
                    }
                    .buttonStyle(.plain)
                }

                Spacer(minLength: 0)
            }
            .padding(.top, 4)
        }
        .padding(.horizontal, 16)
        .padding(.top, 16)
    }

    @ViewBuilder
    private func replyRow(_ reply: ForumReply) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Button {
                mentionUserID = reply.author.id
            } label: {
                HStack(spacing: 8) {
                    MemberAvatar(name: reply.author.title, url: reply.author.avatarUrl, size: 24)
                    Text(reply.author.username)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.primary)
                    Text("·")
                        .font(.caption)
                        .foregroundStyle(Color.marchMuted)
                    Text(forumRelativeTimestamp(reply.createdAt))
                        .font(.caption)
                        .foregroundStyle(Color.marchMuted)
                    if reply.updatedAt != reply.createdAt {
                        Text("· edited")
                            .font(.caption)
                            .italic()
                            .foregroundStyle(Color.marchMuted)
                    }
                }
            }
            .buttonStyle(.plain)

            ForumRichText(bodyText: reply.body, parts: reply.parts) { userID in
                mentionUserID = userID
            }

            if !reply.activityLinks.isEmpty {
                VStack(spacing: 8) {
                    ForEach(reply.activityLinks) { link in
                        Button {
                            linkedActivityID = link.id
                        } label: {
                            ForumActivityLinkCard(link: link)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            HStack(spacing: 14) {
                Button {
                    toggleReplyUpvote(reply)
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: reply.upvoted ? "arrowshape.up.fill" : "arrowshape.up")
                            .font(.caption)
                            .symbolEffect(.bounce, value: reply.upvoted)
                        Text("\(reply.upvotes)")
                            .font(.caption.monospacedDigit().weight(.medium))
                    }
                    .foregroundStyle(reply.upvoted ? Color.marchLink : Color.marchMuted)
                }
                .buttonStyle(.plain)
                .disabled(pendingVotes.contains(reply.id))
                .sensoryFeedback(.impact(weight: .light), trigger: reply.upvoted)

                Button {
                    insertReplyMention(reply.author)
                    replyFocused = true
                } label: {
                    Text("Reply")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color.marchMuted)
                }
                .buttonStyle(.plain)

                if reply.canEdit {
                    Button {
                        editingTarget = ForumEditTarget(
                            id: reply.id,
                            title: nil,
                            body: reply.body,
                            mentions: existingMentions(from: reply.parts),
                            isTopLevel: false
                        )
                    } label: {
                        Label("Edit", systemImage: "pencil")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(Color.marchMuted)
                    }
                    .buttonStyle(.plain)
                }

                if reply.canDelete {
                    Button(role: .destructive) {
                        deleteTarget = ForumDeleteTarget(id: reply.id, isTopLevel: false)
                    } label: {
                        Label("Delete", systemImage: "trash")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(Color.red.opacity(0.85))
                    }
                    .buttonStyle(.plain)
                }

                Spacer(minLength: 0)
            }
            .padding(.top, 2)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private var replyBar: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !replyMentions.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(replyMentions) { person in
                            Button {
                                replyMentions.removeAll { $0.id == person.id }
                            } label: {
                                Text("@\(person.username) ×")
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(Color.marchLink)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 4)
                                    .background(Color.marchLink.opacity(0.12), in: Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            HStack(alignment: .bottom, spacing: 10) {
                Button("Mention", systemImage: "at") {
                    pickingMention = true
                }
                .labelStyle(.iconOnly)
                .font(.body)
                .foregroundStyle(Color.marchLink)
                .padding(.bottom, 6)

                TextField("Write a reply…", text: $replyDraft, axis: .vertical)
                    .focused($replyFocused)
                    .lineLimit(1...5)
                    .textFieldStyle(.plain)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                    .background(Color.marchSurface, in: RoundedRectangle(cornerRadius: 10))

                Button {
                    Task { await sendReply() }
                } label: {
                    if sendingReply {
                        ProgressView()
                            .frame(width: 28, height: 28)
                    } else {
                        Image(systemName: "arrow.up.circle.fill")
                            .font(.title2)
                    }
                }
                .disabled(
                    sendingReply ||
                    replyDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
                    replyDraft.count > 10000
                )
                .padding(.bottom, 2)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(Color.marchSurface)
        .overlay(alignment: .top) { Divider() }
    }

    private func insertReplyMention(_ person: Person) {
        if !replyMentions.contains(where: { $0.id == person.id }) {
            replyMentions.append(person)
        }
        let token = "@\(person.username)"
        if !replyDraft.localizedCaseInsensitiveContains(token) {
            let separator = replyDraft.isEmpty || replyDraft.hasSuffix(" ") || replyDraft.hasSuffix("\n") ? "" : " "
            replyDraft += "\(separator)\(token) "
        }
    }

    private func load() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        do {
            let response: ForumDetailResponse = try await api.call("detail", ["postId": postID])
            detail = response
            failed = false
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }

    private func sendReply() async {
        let trimmed = replyDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !sendingReply else { return }
        sendingReply = true
        defer { sendingReply = false }
        do {
            var args: [String: Any] = [
                "parentPostId": postID,
                "text": trimmed,
            ]
            if !replyMentions.isEmpty {
                args["mentions"] = replyMentions.map(\.id)
            }
            let _: ForumAPI.CreateResult = try await api.call("reply", args)
            replyDraft = ""
            replyMentions = []
            replyFocused = false
            await load()
            onMutated()
        } catch {
            errorMessage = "Couldn’t post your reply. Please try again."
        }
    }

    private func toggleMainUpvote() {
        guard var current = detail, pendingVotes.insert(current.post.id).inserted else { return }
        let previousPost = current.post
        current.post.upvoted.toggle()
        current.post.upvotes = max(0, previousPost.upvotes + (previousPost.upvoted ? -1 : 1))
        detail = current

        Task {
            defer { pendingVotes.remove(previousPost.id) }
            do {
                let result: ForumAPI.UpvoteResult = try await api.call("upvote", ["postId": previousPost.id])
                detail?.post.upvoted = result.upvoted
                onMutated()
            } catch {
                detail?.post = previousPost
                errorMessage = "Couldn’t update upvote. Please try again."
            }
        }
    }

    private func toggleReplyUpvote(_ reply: ForumReply) {
        guard var current = detail,
              let index = current.replies.firstIndex(where: { $0.id == reply.id }),
              pendingVotes.insert(reply.id).inserted else { return }
        let previous = current.replies[index]
        current.replies[index].upvoted.toggle()
        current.replies[index].upvotes = max(0, previous.upvotes + (previous.upvoted ? -1 : 1))
        detail = current

        Task {
            defer { pendingVotes.remove(reply.id) }
            do {
                let result: ForumAPI.UpvoteResult = try await api.call("upvote", ["postId": reply.id])
                if let currentIndex = detail?.replies.firstIndex(where: { $0.id == reply.id }) {
                    detail?.replies[currentIndex].upvoted = result.upvoted
                }
            } catch {
                if let currentIndex = detail?.replies.firstIndex(where: { $0.id == reply.id }) {
                    detail?.replies[currentIndex] = previous
                }
                errorMessage = "Couldn’t update upvote. Please try again."
            }
        }
    }

    private func togglePin() async {
        guard !pinning else { return }
        pinning = true
        defer { pinning = false }
        do {
            let result: ForumAPI.PinResult = try await api.call("pin", ["postId": postID])
            detail?.post.isPinned = result.isPinned
            onMutated()
        } catch {
            errorMessage = "Couldn’t update pin status."
        }
    }

    private func performDelete(_ target: ForumDeleteTarget) async {
        deleteTarget = nil
        do {
            try await api.send("delete", ["postId": target.id])
            onMutated()
            if target.isTopLevel {
                dismiss()
            } else {
                await load()
            }
        } catch {
            errorMessage = "Couldn’t delete that post. Please try again."
        }
    }
}

struct ForumComposerSheet: View {
    enum Mode {
        case newPost
        case editPost(postId: String, title: String, body: String, mentions: [Person])
        case editReply(postId: String, body: String, mentions: [Person])

        var navigationTitle: String {
            switch self {
            case .newPost: "New Post"
            case .editPost: "Edit Post"
            case .editReply: "Edit Reply"
            }
        }

        var submitLabel: String {
            switch self {
            case .newPost: "Post"
            case .editPost, .editReply: "Save"
            }
        }

        var showsTitle: Bool {
            switch self {
            case .newPost, .editPost: true
            case .editReply: false
            }
        }
    }

    let api: ForumAPI
    let mode: Mode
    let onSaved: (String?) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var title: String
    @State private var bodyText: String
    @State private var mentions: [Person]
    @State private var pickingMention = false
    @State private var busy = false
    @State private var error = ""

    init(api: ForumAPI, mode: Mode, onSaved: @escaping (String?) -> Void) {
        self.api = api
        self.mode = mode
        self.onSaved = onSaved
        switch mode {
        case .newPost:
            _title = State(initialValue: "")
            _bodyText = State(initialValue: "")
            _mentions = State(initialValue: [])
        case .editPost(_, let title, let body, let mentions):
            _title = State(initialValue: title)
            _bodyText = State(initialValue: body)
            _mentions = State(initialValue: mentions)
        case .editReply(_, let body, let mentions):
            _title = State(initialValue: "")
            _bodyText = State(initialValue: body)
            _mentions = State(initialValue: mentions)
        }
    }

    private var canSubmit: Bool {
        let trimmedBody = bodyText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedBody.isEmpty, trimmedBody.count <= 10000 else { return false }
        if mode.showsTitle {
            let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
            return !trimmedTitle.isEmpty && trimmedTitle.count <= 200
        }
        return true
    }

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    if mode.showsTitle {
                        Section("Title") {
                            TextField("Post title", text: $title)
                        }
                    }

                    Section("Message") {
                        TextField(
                            "What’s on your mind?",
                            text: $bodyText,
                            axis: .vertical
                        )
                        .lineLimit(5...12)
                    }

                    Section {
                        Button("Mention a member", systemImage: "at") {
                            pickingMention = true
                        }
                        .disabled(mentions.count >= 20)

                        ForEach(mentions) { person in
                            Button {
                                mentions.removeAll { $0.id == person.id }
                            } label: {
                                HStack {
                                    Text("@\(person.username)")
                                        .foregroundStyle(Color.marchLink)
                                    Spacer()
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(Color.marchMuted)
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    } footer: {
                        Text("Paste a March Fit activity link to attach a workout card automatically.")
                    }

                    if !error.isEmpty {
                        Text(error)
                            .foregroundStyle(.red)
                    }
                    if busy {
                        ProgressView("Saving…")
                    }
                }.listRowBackground(Color.marchSurface)
            }
            .marchCanvas()
            .navigationTitle(mode.navigationTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(mode.submitLabel) {
                        Task { await submit() }
                    }
                    .disabled(!canSubmit || busy)
                }
            }
            .disabled(busy)
            .interactiveDismissDisabled(busy)
            .sheet(isPresented: $pickingMention) {
                ForumMentionPickerSheet(api: api) { person in
                    if !mentions.contains(where: { $0.id == person.id }) {
                        mentions.append(person)
                    }
                    let token = "@\(person.username)"
                    if !bodyText.localizedCaseInsensitiveContains(token) {
                        let sep = bodyText.isEmpty || bodyText.hasSuffix(" ") || bodyText.hasSuffix("\n") ? "" : " "
                        bodyText += "\(sep)\(token) "
                    }
                }
            }
        }
    }

    private func submit() async {
        guard canSubmit, !busy else { return }
        busy = true
        error = ""
        defer { busy = false }

        let trimmedBody = bodyText.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)

        do {
            var args: [String: Any] = ["text": trimmedBody]
            if !mentions.isEmpty {
                args["mentions"] = mentions.map(\.id)
            }

            switch mode {
            case .newPost:
                args["title"] = trimmedTitle
                let result: ForumAPI.CreateResult = try await api.call("create", args)
                dismiss()
                onSaved(result.postId)
            case .editPost(let postId, _, _, _):
                args["postId"] = postId
                args["title"] = trimmedTitle
                try await api.send("update", args)
                dismiss()
                onSaved(nil)
            case .editReply(let postId, _, _):
                args["postId"] = postId
                try await api.send("update", args)
                dismiss()
                onSaved(nil)
            }
        } catch {
            self.error = "Couldn’t save your post. Please try again."
        }
    }
}

private struct ForumMentionPickerSheet: View {
    let api: ForumAPI
    let pick: (Person) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var people: [Person]?
    @State private var search = ""
    @State private var failed = false

    private var filtered: [Person] {
        (people ?? []).filter {
            search.isEmpty ||
            $0.title.localizedCaseInsensitiveContains(search) ||
            $0.username.localizedCaseInsensitiveContains(search)
        }
    }

    var body: some View {
        NavigationStack {
            MarchList {
                if let people {
                    if people.isEmpty {
                        Text("No members found")
                            .foregroundStyle(Color.marchMuted)
                    }
                    ForEach(filtered) { person in
                        Button {
                            pick(person)
                            dismiss()
                        } label: {
                            HStack(spacing: 10) {
                                MemberAvatar(name: person.title, url: person.avatarUrl, size: 36)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(person.title).fontWeight(.semibold)
                                    Text("@\(person.username)")
                                        .font(.caption)
                                        .foregroundStyle(Color.marchMuted)
                                }
                            }
                        }
                        .buttonStyle(.plain)
                    }
                } else if failed {
                    Button("Couldn’t load members. Retry") {
                        Task { await load() }
                    }
                } else {
                    ProgressView()
                }
            }
            .navigationTitle("Mention member")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $search, prompt: "Name or username")
            .toolbar {
                Button("Done") { dismiss() }
            }
        }
        .task { await load() }
    }

    private func load() async {
        failed = false
        do {
            let result: ForumAPI.MembersResult = try await api.call("members")
            people = result.people
        } catch {
            failed = true
        }
    }
}

private struct ForumModerationSheet: View {
    let api: ForumAPI
    let onSelectThread: (String) -> Void
    let onMutated: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var items: [ForumAdminItem] = []
    @State private var cursor: String?
    @State private var loading = false
    @State private var failed = false
    @State private var deleteCandidate: ForumAdminItem?
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            MarchList(row: .clear) {
                if failed && items.isEmpty {
                    Button("Couldn’t load moderation queue. Retry") {
                        Task { await load() }
                    }
                } else if !loading && items.isEmpty {
                    ContentUnavailableView("No forum posts", systemImage: "shield").listRowSeparator(.hidden)
                }

                ForEach(items) { item in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 6) {
                            if item.isPinned {
                                Image(systemName: "pin.fill")
                                    .font(.caption2)
                                    .foregroundStyle(Color.marchBonus)
                                    .rotationEffect(.degrees(45))
                            }
                            Text(item.title)
                                .font(.subheadline.weight(.semibold))
                                .lineLimit(1)
                            if item.deletedAt != nil {
                                Text("DELETED")
                                    .font(.caption2.bold())
                                    .foregroundStyle(.red)
                                    .padding(.horizontal, 5)
                                    .padding(.vertical, 2)
                                    .background(Color.red.opacity(0.12), in: Capsule())
                            }
                            Spacer(minLength: 4)
                        }

                        if !item.preview.isEmpty {
                            Text(item.preview)
                                .font(.caption)
                                .foregroundStyle(Color.marchMuted)
                                .lineLimit(2)
                        }

                        HStack(spacing: 10) {
                            Text("@\(item.author.username)")
                                .font(.caption)
                                .foregroundStyle(Color.marchMuted)
                            Text("· \(forumRelativeTimestamp(item.createdAt))")
                                .font(.caption)
                                .foregroundStyle(Color.marchMuted)
                            Text("· \(item.upvotes) ↑ · \(item.replies) 💬")
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(Color.marchMuted)
                            Spacer(minLength: 0)
                            if item.deletedAt == nil {
                                Button {
                                    onSelectThread(item.id)
                                } label: {
                                    Text("Open")
                                        .font(.caption.weight(.semibold))
                                }
                                .buttonStyle(.borderless)

                                Button {
                                    Task { await togglePin(item) }
                                } label: {
                                    Image(systemName: item.isPinned ? "pin.slash" : "pin")
                                        .foregroundStyle(item.isPinned ? Color.marchBonus : Color.marchMuted)
                                }
                                .buttonStyle(.borderless)
                                .accessibilityLabel(item.isPinned ? "Unpin post" : "Pin post")

                                Button(role: .destructive) {
                                    deleteCandidate = item
                                } label: {
                                    Image(systemName: "trash")
                                        .foregroundStyle(.red)
                                }
                                .buttonStyle(.borderless)
                                .accessibilityLabel("Delete post")
                            }
                        }
                    }
                    .padding(.vertical, 4)
                    .opacity(item.deletedAt != nil ? 0.45 : 1)
                }

                if let cursor {
                    Button("Load more") {
                        Task { await load(moreCursor: cursor) }
                    }
                    .disabled(loading)
                    .frame(maxWidth: .infinity)
                } else if loading {
                    ProgressView()
                        .frame(maxWidth: .infinity)
                }
            }
            .listStyle(.plain)
            .navigationTitle("Moderation")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                Button("Done") { dismiss() }
            }
            .confirmationDialog(
                "Delete this post?",
                isPresented: Binding(
                    get: { deleteCandidate != nil },
                    set: { if !$0 { deleteCandidate = nil } }
                ),
                titleVisibility: .visible
            ) {
                Button("Delete", role: .destructive) {
                    if let target = deleteCandidate {
                        Task { await performDelete(target) }
                    }
                }
                Button("Cancel", role: .cancel) { deleteCandidate = nil }
            } message: {
                Text("This soft-deletes the post and hides it from the forum.")
            }
            .alert(
                "Moderation",
                isPresented: Binding(
                    get: { errorMessage != nil },
                    set: { if !$0 { errorMessage = nil } }
                )
            ) {
                Button("OK") { errorMessage = nil }
            } message: {
                Text(errorMessage ?? "")
            }
        }
        .task { await load() }
    }

    private func load(moreCursor: String? = nil) async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        do {
            var args: [String: Any] = [:]
            if let moreCursor { args["cursor"] = moreCursor }
            let page: ForumAdminPage = try await api.call("adminList", args)
            if moreCursor != nil {
                let existing = Set(items.map(\.id))
                items.append(contentsOf: page.items.filter { !existing.contains($0.id) })
            } else {
                items = page.items
            }
            cursor = page.cursor
            failed = false
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }

    private func togglePin(_ item: ForumAdminItem) async {
        do {
            let result: ForumAPI.PinResult = try await api.call("pin", ["postId": item.id])
            if let index = items.firstIndex(where: { $0.id == item.id }) {
                items[index].isPinned = result.isPinned
            }
            onMutated()
        } catch {
            errorMessage = "Couldn’t update pin status."
        }
    }

    private func performDelete(_ item: ForumAdminItem) async {
        deleteCandidate = nil
        do {
            try await api.send("delete", ["postId": item.id])
            if let index = items.firstIndex(where: { $0.id == item.id }) {
                items[index].deletedAt = Date().timeIntervalSince1970 * 1000
            }
            onMutated()
        } catch {
            errorMessage = "Couldn’t delete that post."
        }
    }
}
