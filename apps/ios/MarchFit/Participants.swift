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
    enum Tab: String, CaseIterable {
        case overall = "Overall"
        case cumulative = "Category"
        case weekly = "Weekly"
    }

    let feed: Feed
    @State private var tab: Tab = .overall
    @State private var entries: [Feed.Member]?
    @State private var failure = false
    @State private var search = ""

    private var filtered: [Feed.Member] {
        (entries ?? []).filter { search.isEmpty || $0.name.localizedCaseInsensitiveContains(search)
            || $0.username.localizedCaseInsensitiveContains(search) }
    }

    var body: some View {
        VStack(spacing: 0) {
            Picker("Leaderboard", selection: $tab) {
                ForEach(Tab.allCases, id: \.self) { item in
                    Text(item.rawValue).tag(item)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal)
            .padding(.vertical, 8)

            switch tab {
            case .overall:
                List {
                    if let mine = entries?.first(where: { $0.id == feed.account }), search.isEmpty {
                        Section("Your position") {
                            row(mine).listRowBackground(Color.marchLink.opacity(0.12))
                        }
                    }
                    if let entries {
                        Section("\(entries.count) participants") {
                            ForEach(filtered) { member in row(member).listRowBackground(Color.clear) }
                            if filtered.isEmpty { Text("No matching participants").foregroundStyle(Color.marchMuted).listRowBackground(Color.clear) }
                        }
                    } else if !failure { ProgressView().listRowBackground(Color.clear) }
                    if failure { Button("Couldn’t load rankings. Retry") { Task { await load() } }.listRowBackground(Color.clear) }
                }
                .listStyle(.plain)
                .marchCanvas()
                .task { await load() }
                .refreshable { await load() }
            case .cumulative:
                CumulativeCategoryLeaderboardView(feed: feed, search: search)
            case .weekly:
                WeeklyCategoryLeaderboardView(feed: feed, search: search)
            }
        }
        .marchCanvas()
        .searchable(text: $search, prompt: "Name or username")
        .navigationTitle("Leaderboard").navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if feed.challenge != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink { ScoringCatalogView(feed: feed) } label: {
                        Label("Scoring Rules", systemImage: "book.pages")
                    }
                }
            }
        }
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
                    HStack(spacing: 4) {
                        Image(systemName: "flame.fill").accessibilityHidden(true)
                        Text("\(member.streak) day streak")
                    }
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

/// A finger jabs the avatar twice. The avatar is shoved each time and wobbles back, with a tap you can feel.
private struct PokeableAvatar: View {
    private struct Finger { var x = -130.0, opacity = 0.0 }
    private struct Shove { var x = 0.0, tilt = 0.0, squash = 1.0 }
    private static let size: CGFloat = 76
    private static let touching = -60.0

    @Environment(\.accessibilityReduceMotion) private var reduced
    let name: String
    let url: URL?
    /// Goes up by one for each poke.
    let pokes: Int
    @State private var jab = 0
    @State private var shove = 0

    var body: some View {
        MemberAvatar(name: name, url: url, size: Self.size)
            .keyframeAnimator(initialValue: Shove(), trigger: reduced ? 0 : pokes) { avatar, pose in
                avatar.scaleEffect(x: pose.squash, y: 2 - pose.squash, anchor: .trailing)
                    .rotationEffect(.degrees(pose.tilt), anchor: .bottom)
                    .offset(x: pose.x)
            } keyframes: { _ in
                KeyframeTrack(\.x) {
                    LinearKeyframe(0, duration: 0.40)
                    CubicKeyframe(7, duration: 0.06)
                    CubicKeyframe(0, duration: 0.18)
                    CubicKeyframe(16, duration: 0.07)
                    SpringKeyframe(0, duration: 0.7, spring: .init(duration: 0.3, bounce: 0.65))
                }
                KeyframeTrack(\.tilt) {
                    LinearKeyframe(0, duration: 0.40)
                    CubicKeyframe(4, duration: 0.06)
                    CubicKeyframe(0, duration: 0.18)
                    CubicKeyframe(12, duration: 0.07)
                    SpringKeyframe(0, duration: 0.7, spring: .init(duration: 0.3, bounce: 0.7))
                }
                KeyframeTrack(\.squash) {
                    LinearKeyframe(1, duration: 0.38)
                    CubicKeyframe(0.92, duration: 0.05)
                    CubicKeyframe(1, duration: 0.19)
                    CubicKeyframe(0.84, duration: 0.06)
                    SpringKeyframe(1, duration: 0.6, spring: .init(duration: 0.3, bounce: 0.6))
                }
            }
            .overlay {
                Image(systemName: "hand.point.right.fill")
                    .font(.system(size: 42)).foregroundStyle(Color.marchBonus)
                    .shadow(color: .black.opacity(0.35), radius: 5, y: 3)
                    .keyframeAnimator(initialValue: Finger(), trigger: reduced ? 0 : pokes) { hand, pose in
                        hand.offset(x: pose.x, y: 4).opacity(pose.opacity)
                    } keyframes: { _ in
                        KeyframeTrack(\.x) {
                            CubicKeyframe(-84, duration: 0.20)
                            CubicKeyframe(-92, duration: 0.12)
                            CubicKeyframe(Self.touching + 3, duration: 0.08)
                            CubicKeyframe(-96, duration: 0.17)
                            CubicKeyframe(Self.touching + 10, duration: 0.07)
                            CubicKeyframe(-88, duration: 0.18)
                            CubicKeyframe(-130, duration: 0.25)
                        }
                        KeyframeTrack(\.opacity) {
                            LinearKeyframe(1, duration: 0.14)
                            LinearKeyframe(1, duration: 0.68)
                            LinearKeyframe(0, duration: 0.25)
                        }
                    }
                    .allowsHitTesting(false).accessibilityHidden(true)
            }
            .sensoryFeedback(.impact(weight: .medium, intensity: 0.7), trigger: jab)
            .sensoryFeedback(.impact(flexibility: .rigid, intensity: 1), trigger: shove)
            .task(id: pokes) {
                guard pokes > 0 else { return }
                // Felt as the finger lands, not as the button is pressed.
                if !reduced { try? await Task.sleep(for: .seconds(0.40)) }
                guard !Task.isCancelled else { return }
                jab += 1
                try? await Task.sleep(for: .seconds(0.24))
                guard !Task.isCancelled else { return }
                shove += 1
            }
    }
}

struct MemberProfile: View {
    @EnvironmentObject var social: Social
    let feed: Feed
    let userID: String
    @State private var mentionID: String?
    @State private var opened: ActivityLink?
    @State private var pokes = 0
    @State private var profile: Feed?
    @State private var posts: [Feed.Post] = []
    @State private var cursor: String?
    @State private var loading = false
    @State private var failure = false

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                if let person = profile?.participant {
                    PokeableAvatar(name: person.name, url: person.avatar, pokes: pokes).padding(.top, 18)
                    Text(person.name).font(.title2.bold()).padding(.top, 10)
                    Text("@\(person.username)").font(.subheadline).foregroundStyle(Color.marchMuted)
                    HStack {
                        stat("Rank", "#\(person.rank)")
                        Divider()
                        stat("Points", person.points.formatted(.number.precision(.fractionLength(2))))
                        Divider()
                        stat("Day streak", String(person.streak))
                    }.padding(.vertical, 22)
                    if let challenge = feed.challenge {
                        if person.blocked == true {
                            Text("You blocked this person").font(.subheadline).foregroundStyle(Color.marchMuted)
                        } else if person.id != feed.account {
                            HStack {
                                FollowButton(target: person.id, challenge: challenge.id)
                                let sent = social.poked.contains(person.id)
                                Button(sent ? "Poked" : "Poke", systemImage: "hand.point.right") {
                                    pokes += 1
                                    social.interact("poke", target: person.id, challenge: challenge.id)
                                }.disabled(sent || social.pending.contains(person.id))
                            }.buttonStyle(.bordered)
                        }
                        if person.blocked != true {
                            HStack {
                                NavigationLink {
                                    PointsLedgerView(feed: feed, userID: person.id, memberName: person.name)
                                } label: {
                                    Label("Points Ledger", systemImage: "list.bullet.clipboard")
                                }
                                if person.id == feed.account {
                                    NavigationLink {
                                        ScoringCatalogView(feed: feed)
                                    } label: {
                                        Label("Earning Points", systemImage: "book.pages")
                                    }
                                }
                            }
                            .buttonStyle(.bordered)
                            .padding(.top, person.id != feed.account ? 8 : 0)
                        }
                    }
                }
                if let profile, profile.participant?.blocked != true, let challenge = feed.challenge {
                    heading("Achievements")
                    let awards = profile.achievements ?? []
                    if awards.isEmpty {
                        Text("No achievements yet").foregroundStyle(Color.marchMuted).font(.subheadline).padding(.bottom)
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
                    if posts.isEmpty { Text("No activities yet").foregroundStyle(Color.marchMuted).padding() }
                    ForEach(posts) { post in ActivityRow(post: post, challengeID: challenge.id, account: feed.account, linksToProfile: false) { mentionID = $0 } open: { opened = $0 } }
                    if cursor != nil && !failure && !loading {
                        Button("Older activities") { Task { await load(more: true) } }.padding()
                    }
                }
                if loading { ProgressView().padding() }
                if failure { Button("Couldn’t load profile. Retry") { Task { await load() } }.padding() }
            }
        }.navigationDestination(item: $opened) { link in
            WorkoutDetail(api: SocialAPI(challenge: feed.challenge?.id ?? ""), id: link.id)
        }.navigationDestination(item: $mentionID) { id in
            MemberProfile(feed: feed, userID: id)
        }.marchCanvas().navigationTitle("Profile").navigationBarTitleDisplayMode(.inline)
            .task { await load() }.refreshable { await load() }
            .toolbar {
                if let person = profile?.participant, person.id != feed.account, let challenge = feed.challenge {
                    SafetyMenu(
                        api: SocialAPI(challenge: challenge.id),
                        person: Person(id: person.id, username: person.username, name: person.name, avatarUrl: person.avatar),
                        target: "person", targetID: person.id, blocked: person.blocked == true
                    ) { Task { await load(); await social.load(challenge.id) } }
                }
            }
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
