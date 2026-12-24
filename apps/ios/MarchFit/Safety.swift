import SwiftUI

/// Report and Block, for anything another member wrote and for their profile.
struct SafetyMenu: View {
    let api: SocialAPI
    let person: Person
    /// "comment", "forum_post" or "person".
    let target: String
    let targetID: String
    var blocked = false
    var onBlock: () -> Void = {}
    @State private var reporting = false
    @State private var confirming = false
    @State private var failed = false
    @State private var busy = false

    var body: some View {
        Menu {
            Button("Report…", systemImage: "flag") { reporting = true }
            if blocked {
                Button("Unblock @\(person.username)", systemImage: "hand.raised.slash") { set("unblock") }
            } else {
                Button("Block @\(person.username)…", systemImage: "hand.raised", role: .destructive) { confirming = true }
            }
        } label: {
            Image(systemName: "ellipsis").foregroundStyle(Color.marchMuted)
                .frame(minWidth: 32, minHeight: 28).contentShape(Rectangle())
        }
        .accessibilityLabel("More options for @\(person.username)")
        .disabled(busy)
        .sheet(isPresented: $reporting) { ReportSheet(api: api, target: target, targetID: targetID) }
        .alert("Block @\(person.username)?", isPresented: $confirming) {
            Button("Block", role: .destructive) { set("block") }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("You won’t see each other’s workouts, comments or posts. They won’t be told. You’ll both still be on the leaderboard.")
        }
        .alert("Couldn’t save that. Please try again.", isPresented: $failed) { Button("OK") {} }
    }

    private func set(_ action: String) {
        busy = true
        Task {
            defer { busy = false }
            do {
                let _: SocialAPI.Success = try await AccountAPI.call(action, ["userId": person.id])
                NotificationCenter.default.post(name: .marchFitWorkoutChanged, object: nil)
                onBlock()
            } catch { failed = true }
        }
    }
}

private struct ReportSheet: View {
    let api: SocialAPI
    let target: String
    let targetID: String
    @Environment(\.dismiss) private var dismiss
    @State private var reason = ""
    @State private var busy = false
    @State private var sent = false
    @State private var failed = false

    private var text: String { reason.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            MarchList {
                if sent {
                    Label("Report sent", systemImage: "checkmark.circle")
                } else {
                    Section {
                        TextField("What’s wrong?", text: $reason, axis: .vertical).lineLimit(3...8)
                        Button(busy ? "Sending…" : "Send report") { send() }
                            .fontWeight(.semibold).disabled(busy || text.isEmpty || text.count > 2000)
                    } footer: {
                        Text(failed
                             ? "Couldn’t send your report. Please try again."
                             : "Challenge admins will see your report and your name. The person you’re reporting won’t.")
                    }
                }
            }
            .navigationTitle("Report").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button(sent ? "Done" : "Cancel") { dismiss() } }
        }
        .presentationDetents([.medium, .large])
    }

    private func send() {
        busy = true
        failed = false
        Task {
            defer { busy = false }
            do {
                try await api.send("report", ["target": target, "targetId": targetID, "text": text])
                sent = true
            } catch { failed = true }
        }
    }
}

struct BlockedPeople: View {
    struct Page: Decodable { let people: [Person] }
    @State private var people: [Person]?
    @State private var failed = false
    @State private var busy = false

    var body: some View {
        MarchList {
            if failed { Button("Couldn’t update blocked people. Retry") { Task { await load() } } }
            if let people {
                if people.isEmpty { Text("You haven’t blocked anyone").foregroundStyle(Color.marchMuted) }
                ForEach(people) { person in
                    HStack(spacing: 12) {
                        MemberAvatar(name: person.title, url: person.avatarUrl, size: 34)
                        VStack(alignment: .leading) {
                            Text(person.title)
                            Text("@\(person.username)").font(.caption).foregroundStyle(Color.marchMuted)
                        }
                        Spacer()
                        Button("Unblock") { Task { await unblock(person) } }.buttonStyle(.bordered).disabled(busy)
                    }
                }
            } else if !failed { ProgressView() }
        }
        .navigationTitle("Blocked people").navigationBarTitleDisplayMode(.inline)
        .task { await load() }.refreshable { await load() }
    }

    private func load() async {
        failed = false
        do {
            let page: Page = try await AccountAPI.call("blocked")
            people = page.people
        } catch { if !Task.isCancelled { failed = true } }
    }

    private func unblock(_ person: Person) async {
        busy = true
        defer { busy = false }
        do {
            let _: SocialAPI.Success = try await AccountAPI.call("unblock", ["userId": person.id])
            people?.removeAll { $0.id == person.id }
            NotificationCenter.default.post(name: .marchFitWorkoutChanged, object: nil)
        } catch { failed = true }
    }
}

struct DeleteAccount: View {
    let username: String?
    let onDeleted: () async -> Void
    @State private var confirming = false
    @State private var busy = false
    @State private var failed = false

    var body: some View {
        MarchList {
            Section {
                Text("This deletes your profile, workouts, photos, comments and posts, and removes you from every leaderboard, including finished challenges.")
                Text("If you run a challenge, another member takes it over. Strava is disconnected. Workouts in Apple Health stay on your phone.")
                Text("Payment records are kept without your name or email address. Deleting your account doesn’t refund a challenge fee.")
            }
            Section {
                Button(busy ? "Deleting…" : "Delete account", role: .destructive) { confirming = true }.disabled(busy)
            } footer: {
                Text(failed
                     ? "Couldn’t delete your account. Check your connection and try again."
                     : "If you used Sign in with Apple, you can also remove March Fit in your iPhone’s Settings under your name → Sign in with Apple.")
            }
        }
        .navigationTitle("Delete account").navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(busy)
        .alert(username.map { "Delete @\($0)?" } ?? "Delete your account?", isPresented: $confirming) {
            Button("Delete account", role: .destructive) { delete() }
            Button("Cancel", role: .cancel) {}
        } message: { Text("This can’t be undone.") }
    }

    private func delete() {
        busy = true
        failed = false
        Task {
            do {
                let _: SocialAPI.Success = try await AccountAPI.call("deleteAccount", ["confirm": "delete"])
                await onDeleted()
            } catch { failed = true }
            busy = false
        }
    }
}
