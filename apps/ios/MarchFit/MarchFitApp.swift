import UserNotifications
import SwiftUI
import GoogleSignIn

// Register HealthKit observers even when iOS launches without a visible scene.
final class AppDelegate: NSObject, UIApplicationDelegate {
    let health = Health()
    let push = PushManager()

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = push
        MarchTheme.apply()
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        push.didRegisterForRemoteNotifications(deviceToken: token)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        push.didFailToRegisterForRemoteNotifications(error: error)
    }
}

@main
struct MarchFitApp: App {
    @AppStorage("appearance") private var appearance = "System"
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    var body: some Scene {
        WindowGroup {
            Home().environmentObject(delegate.health).environmentObject(delegate.push)
                .preferredColorScheme(appearance == "Dark" ? .dark : appearance == "Light" ? .light : nil)
                .onOpenURL { _ = GIDSignIn.sharedInstance.handle($0) }
        }
    }
}

/// Where the feed tabs are scrolled to. A plain class, so scrolling redraws nothing.
private final class ScrolledTabs {
    var pastStories: Set<FeedFilter> = []
    private var turn: CGFloat = 0
    private var last: CGFloat = 0
    private var settled = Date.distantPast

    /// Layout is about to move the list; ignore it until things stop.
    func settle(for seconds: TimeInterval = 0.4) { settled = Date().addingTimeInterval(seconds) }

    /// Whether the bars should be tucked away at this offset, or nil to leave them alone.
    func tucked(at offset: CGFloat, now: Bool) -> Bool? {
        defer { last = offset }
        // Hiding the title moves the list a little; don't read that as a scroll.
        guard Date() > settled else { turn = offset; return nil }
        if (offset > last) != (last > turn) { turn = last }
        let next = offset < 60 ? false : offset - turn > 24 ? true : turn - offset > 24 ? false : now
        guard next != now else { return nil }
        settle()
        return next
    }
}

/// Shrinks the system tab bar a little toward the bottom edge.
@MainActor private func shrinkTabBar(_ shrunk: Bool) {
    func find(_ controller: UIViewController?) -> UITabBarController? {
        guard let controller else { return nil }
        if let tabs = controller as? UITabBarController { return tabs }
        return controller.children.lazy.compactMap { find($0) }.first
    }
    let windows = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.windows }.joined()
    guard let bar = windows.lazy.compactMap({ find($0.rootViewController) }).first?.tabBar else { return }
    let scale = 0.82
    UIView.animate(withDuration: 0.4, delay: 0, usingSpringWithDamping: 0.85, initialSpringVelocity: 0,
                   options: [.allowUserInteraction, .beginFromCurrentState]) {
        // Scale what the bar draws: transforming the bar itself leaves its glass full size.
        for view in bar.subviews {
            view.transform = shrunk
                ? CGAffineTransform(translationX: 0, y: view.bounds.height * (1 - scale) / 4).scaledBy(x: scale, y: scale)
                : .identity
        }
    }
}

struct Home: View {
    @EnvironmentObject private var push: PushManager
    @StateObject private var social = Social()
    @State private var composing = false
    @State private var storyMode = false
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
    @State private var healthConnected = false

    @State private var tab = 0
    @State private var storyRevision = 0
    @StateObject private var stories = StoryStore()
    @State private var scrolled = ScrolledTabs()
    @State private var tucked = false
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
                                .background(Color.marchGround.ignoresSafeArea())
                                .navigationDestination(item: $mentionID) { id in profile(id, in: feed) }
                                .toolbar(tucked ? .hidden : .visible, for: .navigationBar)
                                .onAppear { scrolled.settle(for: 0.6) }
                                .onDisappear {
                                    scrolled.settle(for: .infinity)
                                    tucked = false
                                }
                                .navigationTitle(feed.challenge?.name ?? "March Fit")
                                .navigationBarTitleDisplayMode(.inline)
                                .navigationDestination(for: String.self) { id in profile(id, in: feed) }
                                .toolbar {
                                    if let challenge = feed.challenge {
                                        ToolbarItem(placement: .topBarLeading) {
                                            NavigationLink { Inbox(feed: feed, api: SocialAPI(challenge: challenge.id)) } label: {
                                                Label("Notifications", systemImage: "bell")
                                            }
                                        }
                                        if feed.archive == nil {
                                            ToolbarItem(placement: .topBarTrailing) {
                                                Button("Log workout", systemImage: "plus") { storyMode = false; composing = true }
                                            }
                                        }
                                    }
                                }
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
                        }
                        .toolbar {
                            ToolbarItem(placement: .topBarTrailing) {
                                NavigationLink { settings(feed) } label: {
                                    Label("Settings", systemImage: "gearshape")
                                }
                            }
                        }
                    }.tabItem { Label("Profile", systemImage: "person") }.tag(2)
                }.id(feed.challenge?.id)
                    .background(Color.marchGround.ignoresSafeArea())
                    .sheet(isPresented: $composing) {
                        if let challenge = feed.challenge, feed.archive == nil {
                            WorkoutComposer(challenge: challenge, account: feed.account, story: storyMode, saved: {})
                        }
                    }
                    .onChange(of: social.followRevision) { _, _ in
                        tabs.reloadFollowing(context: feed)
                    }
                    .task(id: feed.account) { await push.syncIfOptedIn(account: feed.account) }
                    .sheet(item: $push.pendingRoute) { route in
                        NavigationStack {
                            if let id = route.challengeId ?? feed.challenge?.id {
                                Inbox(feed: feed, api: SocialAPI(challenge: id), opening: route.notificationId)
                            } else {
                                ContentUnavailableView("No challenge available", systemImage: "bell")
                            }
                        }
                    }
                    .environmentObject(social)
                    .alert("March Fit", isPresented: Binding(get: { social.error != nil }, set: { if !$0 { social.error = nil } })) {
                        Button("OK") { social.error = nil }
                    } message: { Text(social.error ?? "") }
            } else if signedOut {
                SignIn(email: $email, password: $password, busy: busy,
                       apple: { token, nonce in Task { await signInWithApple(token, nonce) } },
                       google: { Task { await signInWithGoogle() } },
                       submit: { Task { await signIn(path: "email", body: ["email": email, "password": password]) } })
            } else if starting || busy {
                RibbonSplash()
            } else {
                VStack(spacing: 8) {
                    RibbonMark(motion: .miss, width: 128)
                        .padding(.top, 96)
                        .padding(.bottom, 20)
                    Text("Couldn’t load March Fitness").font(.marchDisplay(24)).foregroundStyle(Color.marchInk)
                    Text(error.isEmpty ? "Please try again." : error).foregroundStyle(Color.marchMuted)
                    Button { Task { await refresh() } } label: {
                        Text("Try again").fontWeight(.semibold)
                            .padding(.horizontal, 24)
                            .frame(minHeight: 46)
                            .foregroundStyle(Color.marchCtaForeground).background(Color.marchIndigo, in: RoundedRectangle(cornerRadius: 11))
                    }
                    .padding(.top, 12)
                }
                .multilineTextAlignment(.center)
                .padding()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color.marchGround.ignoresSafeArea())
            }
        }
            .safeAreaInset(edge: .bottom) {
                // With nothing loaded, the full-screen message already shows the error.
                if !error.isEmpty, feed != nil || signedOut { Text(error).font(.callout).padding().background(.regularMaterial) }
            }
            .alert("Share workouts with your challenge?", isPresented: $confirm) {
                Button("Cancel", role: .cancel) {}
                Button("Continue") {
                    guard let feed else { return }
                    Task {
                        busy = true
                        await health.enable(for: feed.account, alongsideStrava: feed.strava)
                        busy = false
                        healthConnected = health.account == feed.account
                        await refresh()
                    }
                }
            } message: {
                Text("Supported workouts since this challenge began and future active challenge workouts will be posted automatically. Members can see activity type, day, start time, duration, distance and points. Stop sync anytime in Profile → Settings. Existing posts will remain.")
            }
        .sheet(isPresented: $healthConnected) {
            RibbonCelebration(motion: .highFive, title: "Apple Health connected", detail: "Your workouts will be added automatically.")
                .presentationDetents([.medium])
                .task {
                    try? await Task.sleep(for: .seconds(3.5))
                    if !Task.isCancelled { healthConnected = false }
                }
        }
        .tint(.marchLink)
        .onReceive(NotificationCenter.default.publisher(for: .marchFitWorkoutChanged)) { _ in
            Task { await refresh(syncHealth: false) }
        }
        .task { await refresh(); starting = false }
        .onChange(of: phase) { _, next in
            if next == .active && !signedOut { Task { await refresh() } }
        }
    }

    private func challengeRow(_ challenge: Feed.Challenge, active: Bool) -> some View {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withFullDate]
        let start = formatter.date(from: challenge.start)
        let end = formatter.date(from: challenge.end)
        let today = formatter.date(from: API.day())
        return HStack(spacing: 14) {
            if active, let start, let end, let today, start <= today, today <= end {
                let day = Int(today.timeIntervalSince(start) / 86400) + 1
                let total = Int(end.timeIntervalSince(start) / 86400) + 1
                ZStack {
                    Circle().stroke(Color.secondary.opacity(0.18), lineWidth: 3)
                    Circle().trim(from: 0, to: CGFloat(day) / CGFloat(total))
                        .stroke(Color.marchLink, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                }.frame(width: 24, height: 24).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 5) {
                    Text(challenge.name).font(.headline)
                    Text(day == total ? "Final day" : "Day \(day) of \(total)")
                        .font(.caption).foregroundStyle(.secondary)
                }
            } else {
                Image(systemName: "checkmark.circle").font(.title2)
                    .foregroundStyle(.secondary).frame(width: 24).accessibilityLabel("Completed")
                VStack(alignment: .leading, spacing: 5) {
                    Text(challenge.name).font(.headline)
                    Text("\(challenge.start) – \(challenge.end)").font(.caption).foregroundStyle(.secondary)
                }
            }
        }.padding(.vertical, 8)
    }

    @ViewBuilder private func timeline(_ feed: Feed) -> some View {
        if let challenge = feed.challenge {
            // Retain each scroll view so a tab switch preserves its offset.
            ZStack {
                ForEach(FeedFilter.allCases, id: \.self) { key in
                    feedList(key, context: feed, challenge: challenge)
                        .opacity(tabs.selected == key ? 1 : 0)
                        .allowsHitTesting(tabs.selected == key)
                        .accessibilityHidden(tabs.selected != key)
                }
            }
            // Keep posts from showing behind the clock once the title is gone.
            .overlay(alignment: .top) {
                if tucked { Color.clear.frame(height: 0).background(Color.marchGround.ignoresSafeArea(edges: .top)) }
            }
            .onChange(of: tucked) { _, tucked in shrinkTabBar(tucked) }
            .task(id: "\(challenge.id) \(storyRevision)") { await stories.load(feed) }
        }
    }

    private func filterBar(_ feed: Feed) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                ForEach(FeedFilter.allCases, id: \.self) { tab in
                    Button {
                        tabs.select(tab, context: feed)
                    } label: {
                        Text(tab.title).font(.subheadline.weight(.semibold))
                            .foregroundStyle(tabs.selected == tab ? Color.primary : .marchMuted)
                            .frame(maxWidth: .infinity, minHeight: 48)
                            .contentShape(Rectangle())
                            .overlay(alignment: .bottom) {
                                if tabs.selected == tab { Capsule().fill(Color.marchBonus).frame(width: 60, height: 3) }
                            }
                    }.buttonStyle(.plain).accessibilityAddTraits(tabs.selected == tab ? .isSelected : [])
                }
            }
            Divider()
        }.background(Color.marchGround)
    }

    /// Stories scroll away with the feed; the filter bar stays pinned under the title.
    private func feedList(_ key: FeedFilter, context: Feed, challenge: Feed.Challenge) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
                    VStack(spacing: 0) {
                        StoryStrip(feed: context, challenge: challenge, store: stories, compose: { storyMode = true; composing = true })
                            .id(challenge.id)
                        Color.clear.frame(height: 0).id("filters")
                    }
                    .background(GeometryReader { strip in
                        Color.clear.onChange(of: strip.frame(in: .named(key)).maxY < 1, initial: true) { _, past in
                            if past { scrolled.pastStories.insert(key) } else { scrolled.pastStories.remove(key) }
                        }
                    })
                    Section {
                        posts(key, context: context, challengeID: challenge.id)
                    } header: { filterBar(context) }
                }
                .background(GeometryReader { list in
                    Color.clear.onChange(of: -list.frame(in: .named(key)).minY) { _, offset in
                        guard tabs.selected == key, let next = scrolled.tucked(at: offset, now: tucked) else { return }
                        withAnimation(.easeOut(duration: 0.25)) { tucked = next }
                    }
                })
            }
            .coordinateSpace(name: key)
            .refreshable { await refresh() }
            // Keep the bar under the finger: don't bring stories back on a tab switch.
            .onChange(of: tabs.selected) { old, new in
                scrolled.settle()
                if new == key, scrolled.pastStories.contains(old), !scrolled.pastStories.contains(key) {
                    proxy.scrollTo("filters", anchor: .top)
                }
            }
        }
    }

    @ViewBuilder private func posts(_ key: FeedFilter, context: Feed, challengeID: String) -> some View {
        if let page = tabs.pages[key] {
            if page.posts?.isEmpty == true {
                ContentUnavailableView(key == .following ? "No activities from people you follow" : "No activities yet", systemImage: "figure.run")
            }
            ForEach(page.posts ?? []) { post in
                ActivityRow(post: post, challengeID: challengeID, account: context.account) { mentionID = $0 }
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

    @AppStorage("appearance") private var appearance = "System"

    private func settings(_ feed: Feed) -> some View {
        List {
            Group {
                AccountSettings(feed: feed, onChange: {
                    Task { await refresh(syncHealth: false) }
                })
                Section("Workout imports") {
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
                PushSettingsSection(account: feed.account)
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
            }.listRowBackground(Color.marchSurface)
        }.marchCanvas().navigationTitle("Settings").navigationBarTitleDisplayMode(.inline)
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
            if !personal, let current = feed.challenge, feed.archive == nil {
                Section("Active challenge") {
                    Button { tab = 0 } label: {
                        HStack {
                            challengeRow(current, active: true)
                            Spacer()
                            Image(systemName: "arrow.right").font(.caption.bold()).foregroundStyle(.secondary)
                        }.contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityHint("Open challenge feed")
                }.listRowBackground(Color.marchSurface)
            }
            if !personal, feed.challenge != nil, feed.archive == nil {
                community(feed)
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
                        challengeRow(challenge, active: false)
                    }
                }
            }.listRowBackground(Color.marchSurface)
        }.marchCanvas().navigationTitle(personal ? "Profile" : "Challenges")
            .refreshable { await refresh() }
    }

    @ViewBuilder private func community(_ feed: Feed) -> some View {
        Section {
            NavigationLink {
                ForumView(feed: feed)
            } label: {
                Label("Forum", systemImage: "bubble.left.and.bubble.right")
            }
        }.listRowBackground(Color.marchSurface)
        ChallengeEvents(feed: feed)
    }

    private func archived(_ feed: Feed, _ challenge: Feed.Challenge, personal: Bool) -> some View {
        var snapshot = feed
        snapshot.challenge = challenge
        let past = snapshot
        return Group {
            if personal {
                profile(past.account, in: past)
            } else {
                List {
                    NavigationLink {
                        Leaderboard(feed: past)
                            .navigationDestination(for: String.self) { id in profile(id, in: past) }
                    } label: {
                        Label("Leaderboard", systemImage: "trophy")
                    }.listRowBackground(Color.marchSurface)
                    community(past)
                }
            }
        }.marchCanvas().navigationTitle(challenge.name)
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
            if let challenge = page.challenge {
                social.reactions = [:]
                social.counts = [:]
                await social.load(challenge.id)
            }
            storyRevision += 1
            if syncHealth {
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
            error = "No connection. Check your internet and try again."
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
        social.poked = []; social.follows = []; social.reactions = [:]; social.counts = [:]
        await push.signOutCleanup()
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
