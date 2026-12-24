import SwiftUI

/// Challenge days have no time zone, so they are read and shown in UTC.
extension Feed.Challenge {
    private func date(_ day: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withFullDate]
        return formatter.date(from: day)
    }

    var dates: String {
        guard let start = date(start), let end = date(end), start < end else { return "\(self.start) – \(self.end)" }
        var style = Date.IntervalFormatStyle().day().month(.abbreviated).year()
        style.timeZone = .gmt
        return (start..<end).formatted(style)
    }

    var countdown: String {
        guard let start = date(start), let today = date(API.day()) else { return dates }
        let days = Int(start.timeIntervalSince(today) / 86400)
        return days <= 0 ? "Starts today" : days == 1 ? "Starts tomorrow" : "Starts in \(days) days"
    }
}

/// A joined challenge before its first day: when it starts, who's in, and inviting others.
struct UpcomingChallenge: View {
    private struct Roster: Decodable {
        struct Person: Decodable, Identifiable {
            let id, name: String
            let avatarUrl: URL?
        }
        let count: Int
        let people: [Person]
    }

    let challenge: Feed.Challenge
    @State private var roster: Roster?
    @State private var failed = false

    var body: some View {
        MarchList {
            VStack(spacing: 6) {
                RibbonMark(motion: .slap, width: 88).padding(.bottom, 14)
                Text(challenge.name).font(.marchDisplay(28)).foregroundStyle(Color.marchInk)
                Text(challenge.countdown).font(.headline).foregroundStyle(Color.marchBonus)
                Text(challenge.dates).font(.subheadline).foregroundStyle(Color.marchMuted)
            }
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(.top, 24)
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)

            Section {
                NavigationLink {
                    AccountInvitationsView(challengeID: challenge.id, challengeName: challenge.name)
                } label: {
                    Label("Invite friends", systemImage: "person.badge.plus")
                }
            } footer: {
                Text("You can log workouts from the first day.")
            }

            Section(roster.map { "Who’s in (\($0.count))" } ?? "Who’s in") {
                if let roster {
                    ForEach(roster.people) { person in
                        HStack(spacing: 12) {
                            MemberAvatar(name: person.name, url: person.avatarUrl, size: 36)
                            Text(person.name)
                        }
                    }
                    if roster.count > roster.people.count {
                        Text("And \(roster.count - roster.people.count) more").foregroundStyle(Color.marchMuted)
                    }
                } else if failed {
                    Button("Couldn’t load who’s in. Retry") { Task { await load() } }
                } else {
                    ProgressView()
                }
            }
        }
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: challenge.id) { await load() }
    }

    @MainActor private func load() async {
        failed = false
        do {
            roster = try await AccountAPI.call("roster", ["today": API.day(), "challengeId": challenge.id])
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }
}
