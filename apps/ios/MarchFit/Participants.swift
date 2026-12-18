import SwiftUI

struct MemberAvatar: View {
    let name: String
    let url: URL?
    var size: CGFloat = 40

    var body: some View {
        ZStack {
            Circle().fill(Color.marchLink.opacity(0.15))
            Text(name.split(separator: " ").prefix(2).compactMap { $0.first }.map(String.init).joined().uppercased())
                .font(.system(size: size / 3, weight: .bold)).foregroundStyle(Color.marchLink)
            if let url {
                AsyncImage(url: url) { phase in
                    if let image = phase.image { image.resizable().scaledToFill() }
                }
            }
        }.frame(width: size, height: size).clipShape(Circle()).accessibilityHidden(true)
    }
}

struct Leaderboard: View {
    let feed: Feed
    @State private var entries: [Feed.Member]?
    @State private var failure = false
    @State private var search = ""

    private var filtered: [Feed.Member] {
        (entries ?? []).filter { search.isEmpty || $0.name.localizedCaseInsensitiveContains(search)
            || $0.username.localizedCaseInsensitiveContains(search) }
    }

    var body: some View {
        List {
            if let mine = entries?.first(where: { $0.id == feed.account }), search.isEmpty {
                Section("Your position") {
                    row(mine).listRowBackground(Color.marchLink.opacity(0.12))
                }
            }
            if let entries {
                Section("\(entries.count) participants") {
                    ForEach(filtered) { member in row(member) }
                    if filtered.isEmpty { Text("No matching participants").foregroundStyle(.secondary) }
                }
            } else if !failure { ProgressView() }
            if failure { Button("Couldn’t load rankings. Retry") { Task { await load() } } }
        }.listStyle(.plain)
            .searchable(text: $search, prompt: "Name or username")
            .navigationTitle("Leaderboard").navigationBarTitleDisplayMode(.inline)
            .task { await load() }.refreshable { await load() }
    }

    private func row(_ member: Feed.Member) -> some View {
        NavigationLink(value: member.id) {
            HStack(spacing: 10) {
                Text("#\(member.rank)").font(.footnote.bold().monospacedDigit())
                    .foregroundStyle(member.rank <= 3 ? Color.marchBonus : .marchMuted)
                    .frame(minWidth: 32, alignment: .leading)
                MemberAvatar(name: member.name, url: member.avatar)
                VStack(alignment: .leading, spacing: 4) {
                    Text(member.name).font(.subheadline.bold()).lineLimit(1)
                    Label("\(member.streak) day streak", systemImage: "flame.fill")
                        .font(.caption).foregroundStyle(Color.marchMuted)
                }
                Spacer(minLength: 2)
                Text(member.points.formatted(.number.precision(.fractionLength(2))))
                    .font(.subheadline.bold().monospacedDigit()).accessibilityLabel("\(member.points) points")
            }.padding(.vertical, 5)
        }
    }

    private func load() async {
        do {
            let page = try await API.feed(leaderboard: true, archive: feed.archive)
            guard page.challenge?.id == feed.challenge?.id, page.account == feed.account,
                  let standings = page.standings else { throw API.Failure.rejected }
            entries = standings
            failure = false
        } catch { if !Task.isCancelled { failure = true } }
    }
}

struct MemberProfile: View {
    let feed: Feed
    let userID: String
    let connect: () -> Void
    let logout: () -> Void
    @EnvironmentObject private var health: Health
    @State private var profile: Feed?
    @State private var posts: [Feed.Post] = []
    @State private var cursor: String?
    @State private var loading = false
    @State private var failure = false

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                if let person = profile?.participant {
                    MemberAvatar(name: person.name, url: person.avatar, size: 76).padding(.top, 18)
                    Text(person.name).font(.title2.bold()).padding(.top, 10)
                    Text("@\(person.username)").font(.subheadline).foregroundStyle(Color.marchMuted)
                    HStack {
                        stat("Rank", "#\(person.rank)")
                        Divider()
                        stat("Points", person.points.formatted(.number.precision(.fractionLength(2))))
                        Divider()
                        stat("Day streak", String(person.streak))
                    }.padding(.vertical, 22)
                }
                if userID == feed.account && feed.archive == nil {
                    VStack(alignment: .leading, spacing: 14) {
                        if health.account == userID {
                            Button("Stop Apple Health sync", systemImage: "heart.fill") { health.disable() }
                        } else if !feed.strava {
                            Button("Connect Apple Health", systemImage: "heart.fill", action: connect)
                        }
                        if let id = feed.challenge?.id {
                            Link(destination: API.site.appending(path: "challenges/\(id)/settings")) {
                                Label(feed.strava ? "Manage Strava · Health sync paused" : "Strava settings", systemImage: "arrow.up.right.square")
                            }
                        }
                    }.font(.subheadline.weight(.medium)).frame(maxWidth: .infinity, alignment: .leading)
                        .padding().background(Color.marchLink.opacity(0.08), in: RoundedRectangle(cornerRadius: 14))
                        .padding(.horizontal)
                }
                if let profile, let challenge = feed.challenge {
                    heading("Achievements")
                    let awards = profile.achievements ?? []
                    if awards.isEmpty {
                        Text("No achievements yet").foregroundStyle(.secondary).font(.subheadline).padding(.bottom)
                    }
                    ForEach(awards.indices, id: \.self) { index in
                        let award = awards[index]
                        HStack {
                            Image(systemName: "medal.fill").foregroundStyle(Color.marchBonus)
                            Text(award.name).fontWeight(.medium)
                            Spacer()
                            if let bonus = award.bonus, bonus > 0 {
                                Text("+\(bonus.formatted()) pts").foregroundStyle(Color.marchBonus)
                            }
                        }.font(.subheadline).padding(.horizontal).padding(.bottom, 12)
                    }
                    heading("Activity history")
                    Divider()
                    if posts.isEmpty { Text("No activities yet").foregroundStyle(.secondary).padding() }
                    ForEach(posts) { post in ActivityRow(post: post, challengeID: challenge.id, linksToProfile: false) }
                    if cursor != nil && !failure && !loading {
                        Button("Older activities") { Task { await load(more: true) } }.padding()
                    }
                }
                if loading { ProgressView().padding() }
                if failure { Button("Couldn’t load profile. Retry") { Task { await load() } }.padding() }
            }
        }.navigationTitle("Profile").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if userID == feed.account {
                    PrivacyButton()
                    Button("Sign out", role: .destructive, action: logout)
                }
            }
            .task { await load() }.refreshable { await load() }
    }

    private func stat(_ label: String, _ value: String) -> some View {
        VStack(spacing: 5) {
            Text(value).font(.headline.monospacedDigit()).lineLimit(1).minimumScaleFactor(0.65)
            Text(label).font(.caption).foregroundStyle(Color.marchMuted)
        }.frame(maxWidth: .infinity)
    }

    private func heading(_ title: String) -> some View {
        Text(title).font(.headline).frame(maxWidth: .infinity, alignment: .leading).padding()
    }

    private func load(more: Bool = false) async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        do {
            let page = try await API.feed(cursor: more ? cursor : nil, profile: userID, archive: feed.archive)
            guard page.challenge?.id == feed.challenge?.id, page.account == feed.account,
                  page.participant?.id == userID else { throw API.Failure.rejected }
            if !more { profile = page }
            posts = (more ? posts : []) + (page.posts ?? [])
            cursor = page.cursor
            failure = false
        } catch { if !Task.isCancelled { failure = true } }
    }
}
