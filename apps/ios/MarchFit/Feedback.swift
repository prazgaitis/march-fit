import SwiftUI

struct FeedbackItem: Decodable, Identifiable, Hashable {
    let id, type, text: String
    let title: String?
    let fixed: Bool
    let createdAt: Double
    /// Who sent it. Only admins get this.
    let from: Person?

    var status: String { fixed ? "Fixed" : "Open" }
    var kind: String { type.prefix(1).uppercased() + type.dropFirst() }
}

/// Send a bug, question or idea to the challenge admins, and read their replies.
struct FeedbackView: View {
    struct Page: Decodable { let items: [FeedbackItem] }
    let api: SocialAPI
    @State private var type = "bug"
    @State private var draft = ""
    @State private var items: [FeedbackItem]?
    @State private var sending = false
    @State private var sent = false
    @State private var loadFailed = false
    @State private var sendFailed = false

    private var text: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        MarchList {
            Section {
                Picker("Type", selection: $type) {
                    ForEach(["bug", "question", "idea", "other"], id: \.self) { Text($0.capitalized).tag($0) }
                }
                TextField("What would you like to tell us?", text: $draft, axis: .vertical).lineLimit(4...12)
                Button(sending ? "Sending…" : "Send") { Task { await send() } }
                    .fontWeight(.semibold).disabled(sending || text.isEmpty || text.count > 2000)
            } footer: {
                Text(text.count > 2000 ? "Use 2,000 characters or fewer." : "Only challenge admins can see this. Your app version is included.")
            }
            Section("Your feedback") {
                if let items {
                    if items.isEmpty { Text("Nothing sent yet").foregroundStyle(Color.marchMuted) }
                    ForEach(items) { item in
                        NavigationLink { FeedbackThread(api: api, item: item) } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(item.title ?? item.text).lineLimit(2)
                                Text("\(item.kind) · \(item.status) · \(shortTimestamp(item.createdAt))")
                                    .font(.caption).foregroundStyle(Color.marchMuted)
                            }
                        }
                    }
                } else if loadFailed {
                    Button("Couldn’t load your feedback. Retry") { Task { await load() } }
                } else { ProgressView() }
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("Feedback").navigationBarTitleDisplayMode(.inline)
        .task { await load() }.refreshable { await load() }
        .alert("Feedback sent", isPresented: $sent) { Button("OK") {} } message: { Text("You’ll get a notification when an admin replies.") }
        .alert("Couldn’t send feedback", isPresented: $sendFailed) { Button("OK") {} } message: { Text("Check your connection and try again.") }
    }

    private func load() async {
        loadFailed = false
        do {
            let page: Page = try await api.call("feedback")
            items = page.items
        } catch { loadFailed = true }
    }

    private func send() async {
        sending = true
        defer { sending = false }
        do {
            try await api.send("sendFeedback", ["type": type, "text": text])
            draft = ""
            sent = true
            await load()
        } catch { sendFailed = true }
    }
}

/// Opens a member's feedback for an admin, from a notification.
struct AdminFeedback: View {
    let api: SocialAPI
    let id: String
    @State private var item: FeedbackItem?
    @State private var failed = false

    var body: some View {
        Group {
            if let item {
                FeedbackThread(api: api, item: item)
            } else {
                MarchList {
                    if failed { Button("Couldn’t load feedback. Retry") { Task { await load() } } } else { ProgressView() }
                }.navigationTitle("Feedback").navigationBarTitleDisplayMode(.inline)
            }
        }.task { if item == nil { await load() } }
    }

    private func load() async {
        failed = false
        do { item = try await api.call("adminFeedback", ["feedbackId": id]) } catch { failed = true }
    }
}

struct FeedbackThread: View {
    struct Reply: Decodable, Identifiable {
        let id, text: String
        let author: Person
        let createdAt: Double
    }
    struct Page: Decodable { let items: [Reply] }
    let api: SocialAPI
    let item: FeedbackItem
    @State private var replies: [Reply]?
    @State private var draft = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        MarchList {
            Section {
                if let title = item.title { Text(title).font(.headline) }
                Text(item.text).textSelection(.enabled)
                if let from = item.from { LabeledContent("From", value: from.title) }
                LabeledContent("Type", value: item.kind)
                LabeledContent("Status", value: item.status)
            }
            Section("Replies") {
                if let replies {
                    if replies.isEmpty { Text("No replies yet").foregroundStyle(Color.marchMuted) }
                    ForEach(replies) { reply in
                        HStack(alignment: .top, spacing: 12) {
                            MemberAvatar(name: reply.author.title, url: reply.author.avatarUrl, size: 34)
                            VStack(alignment: .leading, spacing: 5) {
                                HStack {
                                    Text(reply.author.title).font(.subheadline.bold())
                                    Text(shortTimestamp(reply.createdAt)).font(.caption).foregroundStyle(Color.marchMuted)
                                }
                                Text(reply.text)
                            }
                        }
                    }
                } else if error == nil { ProgressView() }
                if let error { Button(error) { Task { await load() } } }
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("Feedback").navigationBarTitleDisplayMode(.inline)
        .task { await load() }.refreshable { await load() }
        .safeAreaInset(edge: .bottom) {
            let blocked = busy || draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || draft.count > 2000
            HStack {
                TextField("Reply…", text: $draft, axis: .vertical).lineLimit(1...5)
                Button("Send", systemImage: "arrow.up.circle.fill") { Task { await send() } }
                    .labelStyle(.iconOnly).font(.title2).disabled(blocked)
                    .foregroundStyle(blocked ? AnyShapeStyle(Color.marchMuted) : AnyShapeStyle(.tint))
            }.padding().background(Color.marchSurface)
        }
    }

    private func load() async {
        error = nil
        do {
            let page: Page = try await api.call("feedbackReplies", ["feedbackId": item.id])
            replies = page.items
        } catch { self.error = "Couldn’t load replies. Retry" }
    }

    private func send() async {
        busy = true
        defer { busy = false }
        do {
            try await api.send("replyFeedback", ["feedbackId": item.id, "text": draft])
            draft = ""
            await load()
        } catch { self.error = "Couldn’t send your reply. Reload and try again" }
    }
}
