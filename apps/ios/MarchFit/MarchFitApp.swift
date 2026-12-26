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

/// Moves the feed's title and filter bar point for point with the scroll.
/// Only the small views that read it redraw while scrolling.
@MainActor @Observable
private final class FeedChrome {
    static let height: CGFloat = 52
    /// How much of the title has scrolled off, from 0 to its full height.
    private(set) var hidden: CGFloat = 0
    /// How far each tab has scrolled past its stories, up to the title's height.
    private(set) var past: [FeedFilter: CGFloat] = [:]
    @ObservationIgnored private var storyHeight: [FeedFilter: CGFloat] = [:]
    @ObservationIgnored private var offsets: [FeedFilter: CGFloat] = [:]
    @ObservationIgnored private var snap: Task<Void, Never>?
    @ObservationIgnored private var jumping = false

    func measured(stories height: CGFloat, in tab: FeedFilter) {
        storyHeight[tab] = height
        place(tab)
    }

    func scrolled(_ tab: FeedFilter, to raw: CGFloat, end: CGFloat, current: Bool) {
        // The bounce at the end of the list isn't a scroll back up.
        let offset = min(raw, max(0, end))
        let delta = offset - (offsets[tab] ?? 0)
        offsets[tab] = offset
        place(tab)
        guard current, delta != 0 else { return }
        let next = min(max(hidden + (jumping ? 0 : delta), 0), Self.height, max(0, offset))
        if next != hidden { hidden = next }
        snapWhenStill(offset)
    }

    /// Show the title in full again, for example after leaving the feed.
    func reset() {
        snap?.cancel()
        hidden = 0
    }

    /// Line the new tab up with the bar as it stands. Returns the anchor to scroll its filter bar to, if it needs to move.
    func switched(from old: FeedFilter, to new: FeedFilter, viewport: CGFloat) -> UnitPoint? {
        let pinned = (offsets[old] ?? 0) >= (storyHeight[old] ?? 0) + hidden
        if pinned, (offsets[new] ?? 0) < (storyHeight[new] ?? 0) + hidden, viewport > Self.height {
            jumping = true
            Task { try? await Task.sleep(for: .milliseconds(150)); jumping = false }
            // Measured from below the title's space, so a hidden title means a little above it.
            return UnitPoint(x: 0, y: -hidden / (viewport - Self.height))
        }
        let limit = max(0, offsets[new] ?? 0)
        if hidden > limit { withAnimation(.easeOut(duration: 0.2)) { hidden = limit } }
        return nil
    }

    private func place(_ tab: FeedFilter) {
        let next = min(max((offsets[tab] ?? 0) - (storyHeight[tab] ?? 0), 0), Self.height)
        if past[tab] != next { past[tab] = next }
    }

    /// Never rest with half a title showing.
    private func snapWhenStill(_ offset: CGFloat) {
        snap?.cancel()
        guard hidden > 0, hidden < Self.height, offset > Self.height else { return }
        snap = Task {
            try? await Task.sleep(for: .milliseconds(180))
            guard !Task.isCancelled else { return }
            withAnimation(.easeOut(duration: 0.2)) { hidden = hidden > Self.height / 2 ? Self.height : 0 }
        }
    }
}

/// The feed's title row. It replaces the system bar, which can't follow a finger.
private struct FeedTitleBar<Leading: View, Trailing: View>: View {
    let chrome: FeedChrome
    let title: String
    @ViewBuilder let leading: Leading
    @ViewBuilder let trailing: Trailing

    var body: some View {
        ZStack {
            Text(title).font(.marchDisplay(18)).foregroundStyle(Color.marchInk)
                .lineLimit(1).minimumScaleFactor(0.7).padding(.horizontal, 60)
                .accessibilityAddTraits(.isHeader)
            HStack { leading; Spacer(); trailing }
        }
        .padding(.horizontal, 16)
        .frame(height: FeedChrome.height)
        // Gone before it reaches the clock.
        .opacity(1 - chrome.hidden / FeedChrome.height * 1.2)
        .frame(maxWidth: .infinity)
        .background(alignment: .bottom) { Color.marchGround.frame(height: 400) }
        .offset(y: -chrome.hidden)
        .allowsHitTesting(chrome.hidden < FeedChrome.height / 2)
        .accessibilityHidden(chrome.hidden >= FeedChrome.height)
        .onChange(of: chrome.hidden > FeedChrome.height / 2) { _, tucked in shrinkTabBar(tucked) }
    }
}

private struct TitleBarButton: ViewModifier {
    func body(content: Content) -> some View {
        let icon = content.labelStyle(.iconOnly).font(.system(size: 19)).frame(width: 42, height: 42).contentShape(Circle())
        if #available(iOS 26, *) {
            icon.glassEffect(.regular.interactive(), in: .circle)
        } else {
            icon.background(Color.marchSurface, in: Circle())
        }
    }
}

/// Lifts the pinned filter bar into the space the title leaves.
private struct FollowsTitle: ViewModifier {
    let chrome: FeedChrome
    let tab: FeedFilter
    func body(content: Content) -> some View {
        content.offset(y: -min(chrome.past[tab] ?? 0, chrome.hidden))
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

private struct FullScreenMessage: View {
    let title, detail: String
    let button: String?
    let action: () -> Void

    var body: some View {
        VStack(spacing: 8) {
            RibbonMark(motion: .miss, width: 128)
                .padding(.top, 96)
                .padding(.bottom, 20)
            Text(title).font(.marchDisplay(24)).foregroundStyle(Color.marchInk)
            Text(detail).foregroundStyle(Color.marchMuted)
            if let button {
                Button(action: action) {
                    Text(button).fontWeight(.semibold)
                        .padding(.horizontal, 24)
                        .frame(minHeight: 46)
                        .foregroundStyle(Color.marchCtaForeground).background(Color.marchLink, in: RoundedRectangle(cornerRadius: 11))
                }
                .padding(.top, 12)
            }
        }
        .multilineTextAlignment(.center)
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.marchGround.ignoresSafeArea())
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
    @State private var opened: ActivityLink?
    @State private var feed: Feed?
    @State private var email = ""
    @State private var password = ""
    @State private var unconfirmed = false
    @State private var busy = false
    @State private var signedOut = false
    @State private var error = ""
    @State private var tabs = FeedTabs()
    @State private var confirm = false
    @State private var healthConnected = false

    @State private var tab = 0
    @State private var storyRevision = 0
    @StateObject private var stories = StoryStore()
    @State private var chrome = FeedChrome()
    @State private var starting = true
    @State private var outdated = false
    @State private var updateLink: URL?
    @Environment(\.openURL) private var openURL

    private func profile(_ id: String, in feed: Feed) -> some View {
        MemberProfile(feed: feed, userID: id)
    }

    var body: some View {
        Group {
            if outdated {
                FullScreenMessage(title: "Update March Fitness", detail: "This version no longer works. Install the latest one to continue.",
                                  button: updateLink == nil ? nil : "Update") { if let updateLink { openURL(updateLink) } }
            } else if let feed {
                TabView(selection: $tab) {
                    if feed.challenge != nil {
                        NavigationStack {
                            timeline(feed)
                                .background(Color.marchGround.ignoresSafeArea())
                                .navigationDestination(item: $mentionID) { id in profile(id, in: feed) }
                                .navigationDestination(item: $opened) { link in
                                    WorkoutDetail(api: SocialAPI(challenge: feed.challenge?.id ?? ""), id: link.id)
                                }
                                .toolbar(.hidden, for: .navigationBar)
                                .onDisappear { chrome.reset() }
                                .navigationTitle(feed.challenge?.name ?? "March Fit")
                                .navigationBarTitleDisplayMode(.inline)
                                .navigationDestination(for: String.self) { id in profile(id, in: feed) }
                        }.tabItem { Label("Home", systemImage: "house") }.tag(0)
                        NavigationStack {
                            Leaderboard(feed: feed)
                                .navigationDestination(for: String.self) { id in profile(id, in: feed) }
                        }.tabItem { Label("Leaderboard", systemImage: "trophy") }.tag(1)
                    } else if let next = feed.next {
                        NavigationStack {
                            UpcomingChallenge(challenge: next).refreshable { await refresh() }
                        }.tabItem { Label("Home", systemImage: "house") }.tag(0)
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
                       apple: { token, nonce, name in Task { await signInWithApple(token, nonce, name) } },
                       google: { Task { await signInWithGoogle() } },
                       submit: { Task { await signIn(path: "email", body: ["email": email, "password": password]) } },
                       created: { unconfirmed = true })
                    .alert("Confirm your email", isPresented: $unconfirmed) {
                        Button("Resend email") { Task { await resendConfirmation() } }
                        Button("OK", role: .cancel) {}
                    } message: { Text("Open the link we sent to \(email), then sign in.") }
            } else if starting || busy {
                RibbonSplash()
            } else {
                FullScreenMessage(title: "Couldn’t load March Fitness", detail: error.isEmpty ? "Please try again." : error,
                                  button: "Try again") { Task { await refresh() } }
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
                Text("Supported workouts since this challenge began and future active challenge workouts will be posted automatically. Members can see activity type, day, start time, duration, distance and points. Heart rate is only used to choose the activity type, in challenges that need it, and isn’t shown. Stop sync anytime in Profile → Settings. Existing posts will remain.")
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
                    Circle().stroke(Color.marchMuted.opacity(0.18), lineWidth: 3)
                    Circle().trim(from: 0, to: CGFloat(day) / CGFloat(total))
                        .stroke(Color.marchLink, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                }.frame(width: 24, height: 24).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 5) {
                    Text(challenge.name).font(.headline)
                    Text(day == total ? "Final day" : "Day \(day) of \(total)")
                        .font(.caption).foregroundStyle(Color.marchMuted)
                }
            } else {
                Image(systemName: "checkmark.circle").font(.title2)
                    .foregroundStyle(Color.marchMuted).frame(width: 24).accessibilityLabel("Completed")
                VStack(alignment: .leading, spacing: 5) {
                    Text(challenge.name).font(.headline)
                    Text(challenge.dates).font(.caption).foregroundStyle(Color.marchMuted)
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
            .overlay(alignment: .top) {
                FeedTitleBar(chrome: chrome, title: challenge.name) {
                    NavigationLink { Inbox(feed: feed, api: SocialAPI(challenge: challenge.id)) } label: {
                        Label("Notifications", systemImage: "bell").modifier(TitleBarButton())
                    }
                } trailing: {
                    if feed.archive == nil {
                        Button { storyMode = false; composing = true } label: {
                            Label("Log workout", systemImage: "plus").modifier(TitleBarButton())
                        }
                    }
                }
            }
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
                                if tabs.selected == tab { Capsule().fill(Color.marchLink).frame(width: 60, height: 3) }
                            }
                    }.buttonStyle(.plain).accessibilityAddTraits(tabs.selected == tab ? .isSelected : [])
                }
            }
            Divider()
        }.background(Color.marchGround)
    }

    /// Stories scroll away with the feed; the filter bar stays pinned under the title.
    private func feedList(_ key: FeedFilter, context: Feed, challenge: Feed.Challenge) -> some View {
        GeometryReader { screen in
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
                        VStack(spacing: 0) {
                            StoryStrip(feed: context, challenge: challenge, store: stories, compose: { storyMode = true; composing = true })
                                .id(challenge.id)
                            Color.clear.frame(height: 0).id("filters")
                        }
                        .background(GeometryReader { strip in
                            Color.clear.onChange(of: strip.size.height, initial: true) { _, height in
                                chrome.measured(stories: height, in: key)
                            }
                        })
                        Section {
                            posts(key, context: context, challengeID: challenge.id)
                        } header: { filterBar(context).modifier(FollowsTitle(chrome: chrome, tab: key)) }
                    }
                    .background(GeometryReader { list in
                        Color.clear.onChange(of: FeedChrome.height - list.frame(in: .named(key)).minY) { _, offset in
                            chrome.scrolled(key, to: offset, end: list.size.height - screen.size.height, current: tabs.selected == key)
                        }
                    })
                }
                .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: FeedChrome.height) }
                .coordinateSpace(name: key)
                .refreshable { await refresh() }
                // Keep the bar under the finger: don't bring stories back on a tab switch.
                .onChange(of: tabs.selected) { old, new in
                    guard new == key else { return }
                    if let anchor = chrome.switched(from: old, to: new, viewport: screen.size.height) {
                        proxy.scrollTo("filters", anchor: anchor)
                    }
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
                ActivityRow(post: post, challengeID: challengeID, account: context.account) { mentionID = $0 } open: { opened = $0 }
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
                AccountSettings(feed: feed, health: health, onChange: {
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
                            .font(.footnote).foregroundStyle(Color.marchMuted)
                    }
                    if enabled {
                        if !paused {
                            Button("Sync now") { Task { await health.allowHeartRate(); await refresh() } }.disabled(busy)
                        }
                        Button("Stop Apple Health sync", role: .destructive) { health.disable() }.disabled(busy)
                    }
                    if !health.message.isEmpty {
                        Text(health.message).font(.footnote).foregroundStyle(Color.marchMuted)
                    }
                }
                PushSettingsSection(account: feed.account)
                Section("Display") {
                    Picker("Appearance", selection: $appearance) {
                        ForEach(["System", "Light", "Dark"], id: \.self) { Text($0) }
                    }
                }
                Section("About") {
                    if let challenge = feed.challenge {
                        NavigationLink("Send feedback") { FeedbackView(api: SocialAPI(challenge: challenge.id)) }
                    }
                    NavigationLink("Blocked people") { BlockedPeople() }
                    PrivacyButton()
                    Link("Support", destination: API.site.appending(path: "support"))
                    LabeledContent("Version", value: "\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "") (\(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? ""))")
                }
                Section {
                    Button("Sign out", role: .destructive) { Task { await logout() } }.disabled(busy)
                    NavigationLink { DeleteAccount(username: feed.identity?.username, onDeleted: logout) } label: {
                        Text("Delete account").foregroundStyle(.red)
                    }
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
                    Text("@\(person.username)").foregroundStyle(Color.marchMuted)
                    Text("\(feed.history?.count ?? 0) completed challenge\(feed.history?.count == 1 ? "" : "s")").font(.subheadline)
                }.frame(maxWidth: .infinity).padding(.vertical).listRowBackground(Color.clear)
            }
            if !personal, let current = feed.challenge, feed.archive == nil {
                Section("Active challenge") {
                    Button { tab = 0 } label: {
                        HStack {
                            challengeRow(current, active: true)
                            Spacer()
                            Image(systemName: "arrow.right").font(.caption.bold()).foregroundStyle(Color.marchMuted)
                        }.contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityHint("Open challenge feed")
                }.listRowBackground(Color.marchSurface)
            }
            if !personal, feed.challenge != nil, feed.archive == nil {
                community(feed)
            }
            if !personal, let upcoming = feed.upcoming, !upcoming.isEmpty {
                Section("Upcoming") {
                    ForEach(upcoming, id: \.id) { challenge in
                        NavigationLink { UpcomingChallenge(challenge: challenge) } label: {
                            HStack(spacing: 14) {
                                Image(systemName: "calendar").font(.title2)
                                    .foregroundStyle(Color.marchMuted).frame(width: 24).accessibilityHidden(true)
                                VStack(alignment: .leading, spacing: 5) {
                                    Text(challenge.name).font(.headline)
                                    Text(challenge.countdown).font(.caption).foregroundStyle(Color.marchMuted)
                                }
                            }.padding(.vertical, 8)
                        }
                    }
                }.listRowBackground(Color.marchSurface)
            }
            Section(personal ? "My results and activities" : feed.challenge == nil && feed.next == nil && feed.history?.isEmpty == true ? "" : "Past challenges") {
                if feed.history == nil {
                    Text("History is unavailable. Pull down to refresh.").foregroundStyle(Color.marchMuted)
                } else if feed.history?.isEmpty == true {
                    Text(!personal && feed.challenge == nil && feed.next == nil
                        ? "You’re not in a challenge yet. To join, open your invite link and sign in there with the email address shown in Settings. If you signed up with Apple, choose Forgot password there first."
                        : "No completed challenges yet.").foregroundStyle(Color.marchMuted)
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
            outdated = false
            tabs.seed(page, for: requested)
            signedOut = false
            if page.next != nil {
                if feed?.next == nil || tab == 1 { tab = 0 }
            } else if page.challenge == nil && (tab == 0 || tab == 1) { tab = 3 }
            if page.challenge != nil && feed?.challenge == nil { tab = 0 }
            feed = page
            if let challenge = page.challenge {
                social.reactions = [:]; social.reposts = [:]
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
        } catch API.Failure.outdated(let link) {
            updateLink = link
            outdated = true
        } catch API.Failure.expired {
            outdated = false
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

    @MainActor private func signInWithApple(_ token: String?, _ nonce: String?, _ name: String?) async {
        guard !busy else { return }
        guard let token, let nonce else {
            error = "Apple sign-in failed. Try again."
            return
        }
        await signIn(path: "social", body: [
            "provider": "apple", "idToken": ["token": token, "nonce": nonce]
        ], name: name)
    }

    @MainActor private func signIn(path: String, body: [String: Any], name: String? = nil) async {
        guard !busy else { return }
        busy = true
        error = ""
        defer { busy = false }
        do {
            try await API.request("api/auth/sign-in/" + path, body: body)
            password = ""
            if let name = name?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty {
                // Only names a new account. If it fails, the name can be set in Settings.
                _ = try? await API.request("api/v1/account", body: ["action": "start", "name": String(name.prefix(100))])
            }
            signedOut = false
            busy = false
            await refresh(afterLogin: true)
        } catch API.Failure.unconfirmed {
            unconfirmed = true
        } catch API.Failure.server(let status, _) {
            error = "Sign-in is unavailable (HTTP \(status)). Try again."
        } catch is URLError {
            error = "Couldn’t connect to March Fit. Check your connection."
        } catch {
            self.error = path == "email" ? "Check your email and password." : "Sign-in failed. Try the method linked to your March Fit account."
        }
    }

    @MainActor private func resendConfirmation() async {
        do {
            try await API.request("api/auth/send-verification-email", body: ["email": email, "callbackURL": "/"])
            error = "Email sent."
        } catch {
            self.error = "The email couldn’t be sent. Please try again."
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
        social.poked = []; social.follows = []; social.reactions = [:]; social.reposts = [:]; social.counts = [:]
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
