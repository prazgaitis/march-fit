import SwiftUI
import GoogleSignIn

// Register HealthKit observers even when iOS launches without a visible scene.
final class AppDelegate: NSObject, UIApplicationDelegate {
    let health = Health()
}

@main
struct MarchFitApp: App {
    @AppStorage("appearance") private var appearance = "System"
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    var body: some Scene {
        WindowGroup {
            Home().environmentObject(delegate.health)
                .preferredColorScheme(appearance == "Dark" ? .dark : appearance == "Light" ? .light : nil)
                .onOpenURL { _ = GIDSignIn.sharedInstance.handle($0) }
        }
    }
}

struct Home: View {
    @EnvironmentObject private var health: Health
    @Environment(\.scenePhase) private var phase
    @State private var mentionID: String?
    @State private var feed: Feed?
    @State private var email = ""
    @State private var password = ""
    @State private var busy = false
    @State private var signedOut = false
    @State private var error = ""
    @State private var tabs = FeedTabs()
    @State private var confirm = false

    @State private var tab = 0
    @State private var storyRevision = 0
    @State private var starting = true

    private func profile(_ id: String, in feed: Feed) -> some View {
        MemberProfile(feed: feed, userID: id)
    }

    var body: some View {
        Group {
            if let feed {
                TabView(selection: $tab) {
                    if feed.challenge != nil {
                        NavigationStack {
                            timeline(feed)
                                .navigationDestination(item: $mentionID) { id in profile(id, in: feed) }
                                .navigationTitle(feed.challenge?.name ?? "March Fit")
                                .navigationBarTitleDisplayMode(.inline)
                                .navigationDestination(for: String.self) { id in profile(id, in: feed) }
                                .toolbar { if busy { ProgressView() } }
                        }.tabItem { Label("Home", systemImage: "house") }.tag(0)
                        NavigationStack {
                            Leaderboard(feed: feed)
                                .navigationDestination(for: String.self) { id in profile(id, in: feed) }
                        }.tabItem { Label("Leaderboard", systemImage: "trophy") }.tag(1)
                    }
                    NavigationStack {
                        history(feed, personal: false)
                    }.tabItem { Label("Challenges", systemImage: "calendar") }.tag(3)
                    NavigationStack {
                        Group {
                            if feed.challenge != nil {
                                profile(feed.account, in: feed)
                            } else {
                                history(feed, personal: true)
                            }
                        }.toolbar {
                            ToolbarItem(placement: .topBarTrailing) {
                                NavigationLink { settings(feed) } label: {
                                    Label("Settings", systemImage: "gearshape")
                                }
                            }
                        }
                    }.tabItem { Label("Profile", systemImage: "person") }.tag(2)
                }.id(feed.challenge?.id)
            } else if signedOut {
                SignIn(email: $email, password: $password, busy: busy,
                       apple: { token, nonce in Task { await signInWithApple(token, nonce) } },
                       google: { Task { await signInWithGoogle() } },
                       submit: { Task { await signIn(path: "email", body: ["email": email, "password": password]) } })
            } else if starting || busy {
                FlipBoard()
            } else {
                Button("Try again") { Task { await refresh() } }
            }
        }
            .safeAreaInset(edge: .bottom) {
                if !error.isEmpty { Text(error).font(.callout).padding().background(.regularMaterial) }
            }
            .alert("Share workouts with your challenge?", isPresented: $confirm) {
                Button("Cancel", role: .cancel) {}
                Button("Continue") {
                    guard let feed else { return }
                    Task {
                        busy = true
                        await health.enable(for: feed.account, alongsideStrava: feed.strava)
                        busy = false
                        await refresh()
                    }
                }
            } message: {
                Text("Supported workouts since this challenge began and future active challenge workouts will be posted automatically. Members can see activity type, day, start time, duration, distance and points. Stop sync anytime in Profile → Settings. Existing posts will remain.")
            }
        .tint(.marchLink)
        .task { await refresh(); starting = false }
        .onChange(of: phase) { _, next in
            if next == .active && !signedOut { Task { await refresh() } }
        }
    }

    private func liveHeader(_ feed: Feed, _ challenge: Feed.Challenge) -> some View {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withFullDate]
        return HStack(spacing: 14) {
            if let start = formatter.date(from: challenge.start),
               let end = formatter.date(from: challenge.end),
               let today = formatter.date(from: API.day()), start <= today, today <= end {
                let day = Int(today.timeIntervalSince(start) / 86400) + 1
                let total = Int(end.timeIntervalSince(start) / 86400) + 1
                VStack(alignment: .leading, spacing: 5) {
                    Text(day == total ? "Final day" : "Day \(day) of \(total)")
                        .font(.caption.bold()).monospacedDigit()
                    ProgressView(value: Double(day), total: Double(total))
                }
            }
            NavigationLink { settings(feed) } label: {
                Label(importStatus(feed), systemImage: "heart.fill")
                    .font(.caption.weight(.semibold))
            }.buttonStyle(.bordered).accessibilityHint("Manage workout imports")
        }.padding(.horizontal).padding(.vertical, 6)
    }

    private func importStatus(_ feed: Feed) -> String {
        if health.account == feed.account && (!feed.strava || health.dualImport) {
            return feed.strava ? "Health + Strava" : "Apple Health"
        }
        return feed.strava ? "Strava" : "Connect Health"
    }

    private func timeline(_ feed: Feed) -> some View {
        VStack(spacing: 0) {
            if let challenge = feed.challenge {
                if feed.archive == nil {
                    liveHeader(feed, challenge)
                }
                StoryStrip(feed: feed, challenge: challenge, revision: storyRevision).id(challenge.id)
                HStack(spacing: 0) {
                    ForEach(FeedFilter.allCases, id: \.self) { tab in
                        Button {
                            tabs.select(tab, context: feed)
                        } label: {
                            Text(tab.title).font(.subheadline.weight(.semibold))
                                .foregroundStyle(tabs.selected == tab ? Color.primary : .marchMuted)
                                .frame(maxWidth: .infinity, minHeight: 48)
                                .overlay(alignment: .bottom) {
                                    if tabs.selected == tab { Capsule().fill(Color.indigo).frame(width: 60, height: 4) }
                                }
                        }.accessibilityAddTraits(tabs.selected == tab ? .isSelected : [])
                    }
                }
                Divider()
                // Retain each scroll view so a tab switch preserves its offset.
                ZStack {
                    ForEach(FeedFilter.allCases, id: \.self) { key in
                        feedList(key, context: feed, challengeID: challenge.id)
                            .opacity(tabs.selected == key ? 1 : 0)
                            .allowsHitTesting(tabs.selected == key)
                            .accessibilityHidden(tabs.selected != key)
                    }
                }
            }
        }
    }

    private func feedList(_ key: FeedFilter, context: Feed, challengeID: String) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                if let page = tabs.pages[key] {
                    if page.posts?.isEmpty == true {
                        ContentUnavailableView(key == .following ? "No activities from people you follow" : "No activities yet", systemImage: "figure.run")
                    }
                    ForEach(page.posts ?? []) { post in
                        ActivityRow(post: post, challengeID: challengeID) { mentionID = $0 }
                    }
                    if let cursor = page.cursor {
                        Button("Older activities") { tabs.request(key, context: context, cursor: cursor) }
                            .disabled(tabs.requests[key] != nil).frame(maxWidth: .infinity).padding()
                    } else if key == .forYou && page.posts?.isEmpty == false {
                        Button("See all activities") { tabs.select(.all, context: context) }
                            .frame(maxWidth: .infinity).padding()
                    }
                }
                if tabs.failures.contains(key) {
                    Button("Couldn’t update feed. Retry") { Task { await refresh() } }
                        .frame(maxWidth: .infinity).padding()
                } else if tabs.requests[key] != nil {
                    ProgressView().frame(maxWidth: .infinity).padding()
                }
            }
        }.refreshable { await refresh() }
    }

    @AppStorage("appearance") private var appearance = "System"

    private func settings(_ feed: Feed) -> some View {
        List {
            Section("Workout imports") {
                LabeledContent("Strava", value: feed.strava ? "Connected" : "Not connected")
                // TODO: Route to native Strava connection management when available.
                let enabled = health.account == feed.account
                let paused = enabled && feed.strava && !health.dualImport
                if enabled {
                    LabeledContent("Apple Health", value: paused ? "Paused" : "Enabled")
                }
                if !enabled || paused {
                    Button("Connect Apple Health", systemImage: "heart.fill") { confirm = true }.disabled(busy)
                }
                if feed.strava {
                    Text("Use both to include workouts missing from Strava. When recordings match, the first one imported counts. Different start times or categories may still create duplicates.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                if enabled {
                    if !paused {
                        Button("Sync now") { Task { await refresh() } }.disabled(busy)
                    }
                    Button("Stop Apple Health sync", role: .destructive) { health.disable() }.disabled(busy)
                }
                if !health.message.isEmpty {
                    Text(health.message).font(.footnote)
                }
            }
            Section("Display") {
                Picker("Appearance", selection: $appearance) {
                    ForEach(["System", "Light", "Dark"], id: \.self) { Text($0) }
                }
            }
            Section("About") {
                PrivacyButton()
                LabeledContent("Version", value: "\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "") (\(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? ""))")
            }
            Section {
                Button("Sign out", role: .destructive) { Task { await logout() } }.disabled(busy)
            }
        }.navigationTitle("Settings").navigationBarTitleDisplayMode(.inline)
    }

    private func history(_ feed: Feed, personal: Bool) -> some View {
        List {
            if personal, let person = feed.identity {
                VStack(spacing: 8) {
                    MemberAvatar(name: person.name, url: person.avatar, size: 80)
                    Text(person.name).font(.title2.bold())
                    Text("@\(person.username)").foregroundStyle(.secondary)
                    Text("\(feed.history?.count ?? 0) completed challenges").font(.subheadline)
                }.frame(maxWidth: .infinity).padding(.vertical).listRowBackground(Color.clear)
            }
            Section(personal ? "My results and activities" : "Past challenges") {
                if feed.history == nil {
                    Text("History is unavailable. Pull down to refresh.").foregroundStyle(.secondary)
                } else if feed.history?.isEmpty == true {
                    Text("No completed challenges yet.").foregroundStyle(.secondary)
                }
                ForEach(feed.history ?? [], id: \.id) { challenge in
                    NavigationLink {
                        archived(feed, challenge, personal: personal)
                    } label: {
                        HStack(spacing: 14) {
                            Image(systemName: personal ? "medal" : "trophy").foregroundStyle(Color.marchLink)
                            VStack(alignment: .leading, spacing: 5) {
                                Text(challenge.name).font(.headline)
                                Text("\(challenge.start) – \(challenge.end)").font(.caption).foregroundStyle(.secondary)
                            }
                        }.padding(.vertical, 8)
                    }
                }
            }
        }.navigationTitle(personal ? "Profile" : "Challenges")
            .refreshable { await refresh() }
    }

    private func archived(_ feed: Feed, _ challenge: Feed.Challenge, personal: Bool) -> some View {
        var snapshot = feed
        snapshot.challenge = challenge
        let past = snapshot
        return Group {
            if personal {
                profile(past.account, in: past)
            } else {
                Leaderboard(feed: past)
                    .navigationDestination(for: String.self) { id in profile(id, in: past) }
            }
        }.navigationTitle(challenge.name)
    }

    @MainActor private func refresh(afterLogin: Bool = false, syncHealth: Bool = true) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        error = ""
        do {
            let requested = tabs.selected
            let page = try await API.feed(filter: requested, home: true)
            tabs.seed(page, for: requested)
            signedOut = false
            if page.challenge == nil && (tab == 0 || tab == 1) { tab = 3 }
            if page.challenge != nil && feed?.challenge == nil { tab = 0 }
            feed = page
            if syncHealth {
                storyRevision += 1
                var snapshot = page
                // Browsing an archive never turns it into an active import target.
                if snapshot.archive != nil { snapshot.challenge = nil }
                Task { @MainActor in
                    guard await health.sync(snapshot), feed?.account == snapshot.account,
                          feed?.challenge?.id == page.challenge?.id, tabs.selected == requested,
                          feed?.cursor == snapshot.cursor else { return }
                    await refresh(syncHealth: false)
                }
            }
        } catch API.Failure.expired {
            tabs.reset()
            feed = nil
            signedOut = true
            if afterLogin { error = "Your session didn’t start. Please sign in again." }
        } catch API.Failure.server(let status, let reference) {
            error = "March Fit couldn’t load your account (HTTP \(status)). Reference \(reference)."
        } catch is DecodingError {
            error = "March Fit returned unexpected account data. Please try again."
        } catch is URLError {
            error = "Couldn’t connect to March Fit. Check your connection and try again."
        } catch {
            self.error = "Couldn’t load March Fit. Please try again."
        }
    }

    @MainActor private func signInWithApple(_ token: String?, _ nonce: String?) async {
        guard !busy else { return }
        guard let token, let nonce else {
            error = "Apple sign-in failed. Try again."
            return
        }
        await signIn(path: "social", body: [
            "provider": "apple", "idToken": ["token": token, "nonce": nonce]
        ])
    }

    @MainActor private func signIn(path: String, body: [String: Any]) async {
        guard !busy else { return }
        busy = true
        error = ""
        defer { busy = false }
        do {
            try await API.request("api/auth/sign-in/" + path, body: body)
            password = ""
            signedOut = false
            busy = false
            await refresh(afterLogin: true)
        } catch API.Failure.server(let status, _) {
            error = "Sign-in is unavailable (HTTP \(status)). Try again."
        } catch is URLError {
            error = "Couldn’t connect to March Fit. Check your connection."
        } catch {
            self.error = path == "email" ? "Check your email and password." : "Sign-in failed. Try the method linked to your March Fit account."
        }
    }

    @MainActor private func signInWithGoogle() async {
        guard !busy else { return }
        guard let client = Bundle.main.object(forInfoDictionaryKey: "GIDClientID") as? String,
              !client.hasPrefix("unconfigured"), client.hasSuffix(".apps.googleusercontent.com"),
              let web = Bundle.main.object(forInfoDictionaryKey: "GIDServerClientID") as? String,
              web.hasSuffix(".apps.googleusercontent.com") else {
            error = "Google sign-in isn’t configured for this build."
            return
        }
        guard let presenter = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive })?.keyWindow?.rootViewController else {
            error = "Couldn’t open Google sign-in. Try again."
            return
        }
        busy = true
        error = ""
        defer { busy = false }
        do {
            let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: presenter)
            guard let token = result.user.idToken?.tokenString else { throw API.Failure.rejected }
            busy = false
            await signIn(path: "social", body: [
                "provider": "google", "idToken": ["token": token]
            ])
        } catch let failure as NSError {
            if failure.domain == kGIDSignInErrorDomain && failure.code == GIDSignInError.canceled.rawValue { return }
            error = "Google sign-in failed. Please try again."
        }
    }

    @MainActor private func logout() async {
        busy = true
        tab = 0
        tabs.reset()
        health.disable()
        GIDSignIn.sharedInstance.signOut()
        _ = try? await API.request("api/auth/sign-out", body: [:])
        for cookie in HTTPCookieStorage.shared.cookies(for: API.site) ?? [] {
            HTTPCookieStorage.shared.deleteCookie(cookie)
        }
        feed = nil
        signedOut = true
        busy = false
        error = ""
    }
}
