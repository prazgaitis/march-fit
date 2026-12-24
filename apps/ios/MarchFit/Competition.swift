import SwiftUI

struct CompetitionAPI {
    let challenge: String

    func call<T: Decodable>(_ action: String, _ args: [String: Any] = [:]) async throws -> T {
        var body = args
        body["action"] = action
        body["today"] = API.day()
        body["challengeId"] = challenge
        let data = try await API.request("api/v1/competition", body: body)
        return try JSONDecoder().decode(T.self, from: data)
    }
}

enum CompetitionFormat {
    private static let dayParser: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = TimeZone(secondsFromGMT: 0)
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    private static let dayDisplay: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = TimeZone(secondsFromGMT: 0)
        f.dateStyle = .medium
        f.timeStyle = .none
        return f
    }()

    static func dayLabel(_ isoDay: String) -> String {
        guard let date = dayParser.date(from: isoDay) else { return isoDay }
        return dayDisplay.string(from: date)
    }

    static func metricDisplay(metricValue: Double, unit: String?, points: Double) -> String {
        if metricValue > 0, let unit, !unit.isEmpty {
            let rounded = (metricValue * 100).rounded() / 100
            let formatted = rounded.formatted(.number.precision(.fractionLength(0...2)))
            return "\(formatted) \(unit)"
        }
        return "\(Int(points.rounded())) pts"
    }

    static func points(_ value: Double, signed: Bool = false) -> String {
        let rounded = (value * 100).rounded() / 100
        let formatted = abs(rounded).formatted(.number.precision(.fractionLength(0...2)))
        if rounded < 0 { return "−\(formatted)" }
        if signed && rounded > 0 { return "+\(formatted)" }
        return formatted
    }

    static func unitSingular(_ unit: String) -> String {
        switch unit {
        case "miles": "mile"
        case "kilometers": "km"
        case "minutes": "minute"
        case "hours": "hour"
        case "drinks": "drink"
        case "completion": "completion"
        case "circuits": "circuit"
        case "burpees": "burpee"
        case "horses": "horse"
        case "half_days": "half day"
        case "full_days": "full day"
        default: unit
        }
    }

    static func unitShort(_ unit: String) -> String {
        switch unit {
        case "miles": "mi"
        case "kilometers": "km"
        case "minutes": "min"
        case "hours": "hr"
        case "drinks": "drink"
        case "circuits": "circuits"
        case "horses": "horses"
        case "burpees": "burpees"
        case "full_days": "days"
        case "half_days": "half days"
        case "count": ""
        default: unit
        }
    }

    static func unitPlural(_ unit: String, count: Double) -> String {
        let singular = unitSingular(unit)
        if count == 1 { return singular }
        if singular == "horse" { return "horses" }
        if singular == "half day" { return "half days" }
        if singular == "full day" { return "full days" }
        if singular.hasSuffix("s") { return singular }
        return singular + "s"
    }

    static func rankColor(_ rank: Int) -> Color {
        switch rank {
        case 1: .marchBonus
        case 2: .secondary
        case 3: Color.orange.opacity(0.85)
        default: .marchMuted
        }
    }
}

// MARK: - Models

struct CumulativeLeaderboard: Decodable {
    struct CategoryInfo: Decodable {
        let id, name: String
        let unit: String?
    }
    struct EntryUser: Decodable {
        let id, username: String
        let name, avatarUrl, gender: String?
        var displayName: String { name?.isEmpty == false ? name! : username }
        var avatar: URL? { avatarUrl.flatMap { $0.isEmpty ? nil : URL(string: $0) } }
    }
    struct Entry: Decodable, Identifiable {
        let rank: Int
        let user: EntryUser
        let totalPoints, totalMetricValue: Double
        var id: String { user.id }
    }
    struct CategoryGroup: Decodable, Identifiable {
        let category: CategoryInfo
        let women, men: [Entry]
        var id: String { category.id }
    }
    let isArchived: Bool
    let categories: [CategoryGroup]
}

struct WeeklyLeaderboard: Decodable {
    struct EntryUser: Decodable {
        let id, username: String
        let name, avatarUrl: String?
        var displayName: String { name?.isEmpty == false ? name! : username }
        var avatar: URL? { avatarUrl.flatMap { $0.isEmpty ? nil : URL(string: $0) } }
    }
    struct Entry: Decodable, Identifiable {
        let rank: Int
        let user: EntryUser
        let weeklyPoints, totalMetricValue: Double
        var id: String { user.id }
    }
    struct CategoryGroup: Decodable, Identifiable {
        let category: CumulativeLeaderboard.CategoryInfo
        let entries: [Entry]
        var id: String { category.id }
    }
    let weekNumber, totalWeeks, currentWeek: Int
    let isArchived: Bool
    let categories: [CategoryGroup]
}

struct PointsLedger: Decodable {
    struct User: Decodable {
        let id, username: String
        let name: String?
        var displayName: String { name?.isEmpty == false ? name! : username }
    }
    struct Challenge: Decodable { let id, name: String }
    struct Bonus: Decodable { let description: String; let bonusPoints: Double }
    struct Activity: Decodable, Identifiable {
        let id, activityTypeName: String
        let isNegative: Bool
        let pointsEarned, basePoints, bonusPoints: Double
        let triggeredBonuses: [Bonus]
        let notes: String?
    }
    struct Day: Decodable, Identifiable {
        let date: String
        let streakBonus, activityBasePoints, activityBonusPoints, activityPoints, dayTotal, runningTotal: Double
        let activities: [Activity]
        var id: String { date }
    }
    let user: User
    let challenge: Challenge
    let isArchived: Bool
    let totalPoints, totalActivityPoints, totalActivityBasePoints, totalActivityBonusPoints, totalStreakBonus, streakMinPoints: Double
    let days: [Day]
}

struct ScoringCatalog: Decodable {
    struct Category: Decodable, Identifiable {
        let id, name: String
        let sortOrder: Int?
    }
    struct BonusThreshold: Decodable {
        let metric, description: String
        let threshold, bonusPoints: Double
    }
    struct Tier: Decodable { let maxValue: Double?; let points: Double }
    struct OptionalBonus: Decodable { let name: String; let bonusPoints: Double; let description: String? }
    struct Variant: Decodable { let name: String; let points, pointsPerUnit: Double?; let unit: String? }
    struct Scoring: Decodable {
        let type, unit, metric: String?
        let pointsPerUnit, fixedPoints, dailyFreeUnits, maxUnits: Double?
        let tiers: [Tier]
        let optionalBonuses: [OptionalBonus]
        let variants: [Variant]
    }
    struct ActivityType: Decodable, Identifiable {
        let id, name: String
        let description, categoryId: String?
        let contributesToStreak, isNegative, availableInFinalDays, availableThisWeek, isSpecial, isMaxedOut: Bool
        let sortOrder, maxPerChallenge, challengeUsed, weekUsed, effectiveMaxPerChallenge: Int?
        let validWeeks: [Int]
        let bonusThresholds: [BonusThreshold]
        let scoring: Scoring
    }
    struct Achievement: Decodable, Identifiable {
        let achievementId, name, description, criteriaType: String
        let bonusPoints, currentCount, requiredCount: Double
        let isEarned: Bool
        var id: String { achievementId }
    }
    let isArchived: Bool
    let currentWeek, totalWeeks, specialsUsedThisWeek, specialsPerWeekLimit: Int
    let todayStreakPoints, streakMinPoints: Double
    let categories: [Category]
    let activityTypes: [ActivityType]
    let achievements: [Achievement]
}

// MARK: - Category Leaderboard Row

private struct CategoryLeaderRow: View {
    let rank: Int
    let userID: String
    let displayName: String
    let avatar: URL?
    let metricText: String
    let isCurrentUser: Bool

    var body: some View {
        NavigationLink(value: userID) {
            HStack(spacing: 10) {
                Group {
                    if rank <= 3 {
                        Image(systemName: "trophy.fill")
                            .font(.footnote)
                            .foregroundStyle(CompetitionFormat.rankColor(rank))
                    } else {
                        Text("#\(rank)")
                            .font(.footnote.bold().monospacedDigit())
                            .foregroundStyle(Color.marchMuted)
                    }
                }
                .frame(minWidth: 28, alignment: .leading)
                MemberAvatar(name: displayName, url: avatar, size: 34)
                HStack(spacing: 6) {
                    Text(displayName).font(.subheadline.bold()).lineLimit(1)
                    if isCurrentUser {
                        Text("You")
                            .font(.caption2.bold())
                            .foregroundStyle(Color.marchLink)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color.marchLink.opacity(0.14), in: Capsule())
                    }
                }
                Spacer(minLength: 4)
                Text(metricText)
                    .font(.subheadline.bold().monospacedDigit())
                    .accessibilityLabel(metricText)
            }
            .padding(.vertical, 4)
        }
        .listRowBackground(isCurrentUser ? Color.marchLink.opacity(0.12) : nil)
    }
}

// MARK: - Cumulative Category Leaderboard

struct CumulativeCategoryLeaderboardView: View {
    let feed: Feed
    let search: String
    @State private var data: CumulativeLeaderboard?
    @State private var failure = false

    private func filter(_ entries: [CumulativeLeaderboard.Entry]) -> [CumulativeLeaderboard.Entry] {
        guard !search.isEmpty else { return entries }
        return entries.filter {
            $0.user.displayName.localizedCaseInsensitiveContains(search) ||
            $0.user.username.localizedCaseInsensitiveContains(search)
        }
    }

    var body: some View {
        List {
            Group {
                if let data {
                    let groups = data.categories.compactMap { group -> (CumulativeLeaderboard.CategoryInfo, [CumulativeLeaderboard.Entry], [CumulativeLeaderboard.Entry])? in
                    let women = filter(group.women)
                    let men = filter(group.men)
                    if !search.isEmpty && women.isEmpty && men.isEmpty { return nil }
                    return (group.category, women, men)
                }
                if data.categories.isEmpty {
                    ContentUnavailableView("No activities yet", systemImage: "trophy", description: Text("No one has logged category activities yet."))
                        .listRowSeparator(.hidden)
                } else if groups.isEmpty {
                    Text("No matching participants").foregroundStyle(Color.marchMuted)
                } else {
                    ForEach(groups, id: \.0.id) { category, women, men in
                        Section {
                            genderHeader("Women’s", symbol: "♀", tint: .pink)
                            if women.isEmpty {
                                Text("No entries in Women’s").font(.footnote).foregroundStyle(Color.marchMuted)
                            } else {
                                ForEach(women) { entry in
                                    CategoryLeaderRow(
                                        rank: entry.rank,
                                        userID: entry.user.id,
                                        displayName: entry.user.displayName,
                                        avatar: entry.user.avatar,
                                        metricText: CompetitionFormat.metricDisplay(
                                            metricValue: entry.totalMetricValue,
                                            unit: category.unit,
                                            points: entry.totalPoints
                                        ),
                                        isCurrentUser: entry.user.id == feed.account
                                    )
                                }
                            }
                            genderHeader("Men’s / Open", symbol: "♂", tint: .blue)
                            if men.isEmpty {
                                Text("No entries in Men’s / Open").font(.footnote).foregroundStyle(Color.marchMuted)
                            } else {
                                ForEach(men) { entry in
                                    CategoryLeaderRow(
                                        rank: entry.rank,
                                        userID: entry.user.id,
                                        displayName: entry.user.displayName,
                                        avatar: entry.user.avatar,
                                        metricText: CompetitionFormat.metricDisplay(
                                            metricValue: entry.totalMetricValue,
                                            unit: category.unit,
                                            points: entry.totalPoints
                                        ),
                                        isCurrentUser: entry.user.id == feed.account
                                    )
                                }
                            }
                        } header: {
                            Text(category.name)
                        }
                    }
                }
            } else if !failure {
                ProgressView().frame(maxWidth: .infinity).listRowSeparator(.hidden)
            }
            if failure {
                Button("Couldn’t load category rankings. Retry") { Task { await load() } }
            }
            }.listRowBackground(Color.clear)
        }
        .listStyle(.plain)
        .marchCanvas()
        .task(id: feed.challenge?.id) { await load() }
        .refreshable { await load() }
    }

    private func genderHeader(_ label: String, symbol: String, tint: Color) -> some View {
        HStack(spacing: 6) {
            Text(symbol).font(.caption.bold()).foregroundStyle(tint)
            Text(label).font(.caption.weight(.semibold)).foregroundStyle(Color.marchMuted)
        }
        .padding(.top, 4)
        .listRowSeparator(.hidden)
    }

    private func load() async {
        guard let challengeID = feed.challenge?.id else { return }
        do {
            data = try await CompetitionAPI(challenge: challengeID).call("cumulative")
            failure = false
        } catch {
            if !Task.isCancelled { failure = true }
        }
    }
}

// MARK: - Weekly Category Leaderboard

struct WeeklyCategoryLeaderboardView: View {
    let feed: Feed
    let search: String
    @State private var data: WeeklyLeaderboard?
    @State private var selectedWeek: Int?
    @State private var loading = false
    @State private var failure = false

    private func filter(_ entries: [WeeklyLeaderboard.Entry]) -> [WeeklyLeaderboard.Entry] {
        guard !search.isEmpty else { return entries }
        return entries.filter {
            $0.user.displayName.localizedCaseInsensitiveContains(search) ||
            $0.user.username.localizedCaseInsensitiveContains(search)
        }
    }

    var body: some View {
        List {
            Group {
                if let data {
                    Section {
                        HStack {
                        Button {
                            selectedWeek = max(1, data.weekNumber - 1)
                        } label: {
                            Image(systemName: "chevron.left")
                                .frame(width: 36, height: 36)
                        }
                        .buttonStyle(.bordered)
                        .disabled(data.weekNumber <= 1 || loading)
                        .accessibilityLabel("Previous week")

                        Spacer()
                        VStack(spacing: 2) {
                            Text("Week \(data.weekNumber)")
                                .font(.headline.monospacedDigit())
                            if !data.isArchived && data.weekNumber == data.currentWeek {
                                Text("Current week")
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(Color.marchLink)
                            } else {
                                Text("of \(data.totalWeeks)")
                                    .font(.caption)
                                    .foregroundStyle(Color.marchMuted)
                            }
                        }
                        Spacer()

                        Button {
                            selectedWeek = min(data.totalWeeks, data.weekNumber + 1)
                        } label: {
                            Image(systemName: "chevron.right")
                                .frame(width: 36, height: 36)
                        }
                        .buttonStyle(.bordered)
                        .disabled(data.weekNumber >= data.totalWeeks || loading)
                        .accessibilityLabel("Next week")
                    }
                    .padding(.vertical, 4)
                    .listRowSeparator(.hidden)
                }

                let groups = data.categories.compactMap { group -> (CumulativeLeaderboard.CategoryInfo, [WeeklyLeaderboard.Entry])? in
                    let filtered = filter(group.entries)
                    if !search.isEmpty && filtered.isEmpty { return nil }
                    return (group.category, filtered)
                }

                if data.categories.isEmpty {
                    ContentUnavailableView(
                        "No activities this week",
                        systemImage: "trophy",
                        description: Text("No one has logged activities for week \(data.weekNumber) yet.")
                    )
                    .listRowSeparator(.hidden)
                } else if groups.isEmpty {
                    Text("No matching participants").foregroundStyle(Color.marchMuted)
                } else {
                    ForEach(groups, id: \.0.id) { category, entries in
                        Section(category.name) {
                            ForEach(entries) { entry in
                                CategoryLeaderRow(
                                    rank: entry.rank,
                                    userID: entry.user.id,
                                    displayName: entry.user.displayName,
                                    avatar: entry.user.avatar,
                                    metricText: CompetitionFormat.metricDisplay(
                                        metricValue: entry.totalMetricValue,
                                        unit: category.unit,
                                        points: entry.weeklyPoints
                                    ),
                                    isCurrentUser: entry.user.id == feed.account
                                )
                            }
                        }
                    }
                }
            } else if !failure {
                ProgressView().frame(maxWidth: .infinity).listRowSeparator(.hidden)
            }
            if failure {
                Button("Couldn’t load weekly rankings. Retry") { Task { await load() } }
            }
            }.listRowBackground(Color.clear)
        }
        .listStyle(.plain)
        .marchCanvas()
        .task(id: "\(feed.challenge?.id ?? "")-\(selectedWeek ?? 0)") { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard let challengeID = feed.challenge?.id else { return }
        loading = true
        defer { loading = false }
        do {
            var args: [String: Any] = [:]
            if let selectedWeek { args["weekNumber"] = selectedWeek }
            let result: WeeklyLeaderboard = try await CompetitionAPI(challenge: challengeID).call("weekly", args)
            data = result
            failure = false
        } catch {
            if !Task.isCancelled { failure = true }
        }
    }
}

// MARK: - Points Ledger

struct PointsLedgerView: View {
    let feed: Feed
    let userID: String
    let memberName: String
    @State private var ledger: PointsLedger?
    @State private var failure = false

    var body: some View {
        List {
            Group {
                if let ledger {
                Section {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("\(ledger.user.displayName) · \(ledger.challenge.name)")
                            .font(.subheadline)
                            .foregroundStyle(Color.marchMuted)
                        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                            summaryCard("Grand Total", value: CompetitionFormat.points(ledger.totalPoints), icon: "trophy.fill", tint: .marchBonus)
                            summaryCard("Streak Bonus", value: CompetitionFormat.points(ledger.totalStreakBonus, signed: true), icon: "flame.fill", tint: .marchBonus)
                            summaryCard("Base Points", value: CompetitionFormat.points(ledger.totalActivityBasePoints), icon: nil, tint: .primary)
                            summaryCard("Activity Bonus", value: CompetitionFormat.points(ledger.totalActivityBonusPoints, signed: true), icon: "bolt.fill", tint: ledger.totalActivityBonusPoints < 0 ? .red : .marchBonus)
                        }
                    }
                    .padding(.vertical, 4)
                    .listRowSeparator(.hidden)
                }

                if ledger.days.isEmpty {
                    ContentUnavailableView("No activities yet", systemImage: "list.bullet.clipboard", description: Text("Logged workouts and streak bonuses will appear here."))
                        .listRowSeparator(.hidden)
                } else {
                    ForEach(ledger.days) { day in
                        Section {
                            ForEach(day.activities) { activity in
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack(alignment: .firstTextBaseline) {
                                        Text(activity.activityTypeName)
                                            .font(.subheadline.weight(.medium))
                                        if activity.isNegative {
                                            Text("Penalty")
                                                .font(.caption2.bold())
                                                .foregroundStyle(.red)
                                                .padding(.horizontal, 6)
                                                .padding(.vertical, 2)
                                                .background(Color.red.opacity(0.12), in: Capsule())
                                        }
                                        Spacer(minLength: 8)
                                        Text("\(CompetitionFormat.points(activity.pointsEarned, signed: true)) pts")
                                            .font(.subheadline.bold().monospacedDigit())
                                            .foregroundStyle(activity.pointsEarned < 0 ? .red : .primary)
                                    }
                                    if activity.bonusPoints != 0 {
                                        HStack(spacing: 8) {
                                            Text("Base \(CompetitionFormat.points(activity.basePoints))")
                                            Text("Bonus \(CompetitionFormat.points(activity.bonusPoints, signed: true))")
                                                .foregroundStyle(activity.bonusPoints < 0 ? .red : Color.marchBonus)
                                        }
                                        .font(.caption.monospacedDigit())
                                        .foregroundStyle(Color.marchMuted)
                                    }
                                    ForEach(activity.triggeredBonuses.indices, id: \.self) { index in
                                        let bonus = activity.triggeredBonuses[index]
                                        Label("\(bonus.description) (+\(CompetitionFormat.points(bonus.bonusPoints)) pts)", systemImage: "sparkles")
                                            .font(.caption)
                                            .foregroundStyle(Color.marchBonus)
                                    }
                                    if let notes = activity.notes, !notes.isEmpty {
                                        Text(notes)
                                            .font(.caption)
                                            .foregroundStyle(Color.marchMuted)
                                            .lineLimit(2)
                                    }
                                }
                                .padding(.vertical, 2)
                            }
                            if day.streakBonus > 0 {
                                HStack {
                                    Label("Streak bonus", systemImage: "flame.fill")
                                        .font(.subheadline)
                                        .foregroundStyle(Color.marchBonus)
                                    Spacer()
                                    Text("+\(CompetitionFormat.points(day.streakBonus)) pts")
                                        .font(.subheadline.bold().monospacedDigit())
                                        .foregroundStyle(Color.marchBonus)
                                }
                            }
                            HStack {
                                Text("Day total")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(Color.marchMuted)
                                Text("\(CompetitionFormat.points(day.dayTotal, signed: true)) pts")
                                    .font(.caption.bold().monospacedDigit())
                                Spacer()
                                Text("Total: \(CompetitionFormat.points(day.runningTotal)) pts")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(Color.marchMuted)
                            }
                        } header: {
                            Text(CompetitionFormat.dayLabel(day.date))
                        }
                    }
                }
            } else if !failure {
                ProgressView().frame(maxWidth: .infinity).listRowSeparator(.hidden)
            }
            if failure {
                Button("Couldn’t load points ledger. Retry") { Task { await load() } }
            }
            }.listRowBackground(Color.marchSurface)
        }
        .listStyle(.insetGrouped)
        .marchCanvas()
        .navigationTitle("Points Ledger")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: "\(feed.challenge?.id ?? "")-\(userID)") { await load() }
        .refreshable { await load() }
    }

    private func summaryCard(_ title: String, value: String, icon: String?, tint: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 4) {
                if let icon {
                    Image(systemName: icon).font(.caption).foregroundStyle(tint)
                }
                Text(title).font(.caption).foregroundStyle(Color.marchMuted)
            }
            Text("\(value) pts")
                .font(.headline.monospacedDigit())
                .foregroundStyle(tint == .primary ? .primary : tint)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(Color.marchGround.opacity(0.65), in: RoundedRectangle(cornerRadius: 10))
    }

    private func load() async {
        guard let challengeID = feed.challenge?.id else { return }
        do {
            ledger = try await CompetitionAPI(challenge: challengeID).call("ledger", ["userId": userID])
            failure = false
        } catch {
            if !Task.isCancelled { failure = true }
        }
    }
}

// MARK: - Activity Catalog & Scoring Rules

struct ScoringCatalogView: View {
    enum Mode: String, CaseIterable {
        case forMe = "For Me"
        case reference = "Reference"
        case achievements = "Achievements"
    }

    let feed: Feed
    @State private var mode: Mode
    @State private var catalog: ScoringCatalog?
    @State private var failure = false

    init(feed: Feed) {
        self.feed = feed
        _mode = State(initialValue: feed.archive == nil ? .forMe : .reference)
    }

    private var availableModes: [Mode] {
        var modes: [Mode] = feed.archive == nil ? [.forMe, .reference] : [.reference]
        if let catalog, !catalog.achievements.isEmpty {
            modes.append(.achievements)
        }
        return modes
    }

    var body: some View {
        VStack(spacing: 0) {
            if availableModes.count > 1 {
                Picker("View", selection: $mode) {
                    ForEach(availableModes, id: \.self) { item in
                        Text(item.rawValue).tag(item)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)
                .padding(.vertical, 8)
            }

            List {
                Group {
                    if let catalog {
                        switch mode {
                        case .forMe:
                            forMeSections(catalog)
                        case .reference:
                            referenceSections(catalog)
                        case .achievements:
                            achievementsSections(catalog)
                        }
                    } else if !failure {
                        ProgressView().frame(maxWidth: .infinity).listRowSeparator(.hidden)
                    }
                    if failure {
                        Button("Couldn’t load scoring rules. Retry") { Task { await load() } }
                    }
                }.listRowBackground(Color.marchSurface)
            }
            .listStyle(.insetGrouped)
            .marchCanvas()
        }
        .marchCanvas()
        .navigationTitle("Earning Points")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: feed.challenge?.id) { await load() }
        .refreshable { await load() }
    }

    @ViewBuilder
    private func forMeSections(_ catalog: ScoringCatalog) -> some View {
        let streakMet = catalog.todayStreakPoints >= catalog.streakMinPoints
        let pointsRemaining = max(0, catalog.streakMinPoints - catalog.todayStreakPoints)

        Section("Today’s Streak") {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Label(
                        streakMet ? "Daily streak secured" : "\(CompetitionFormat.points(pointsRemaining)) pts needed today",
                        systemImage: streakMet ? "checkmark.circle.fill" : "flame.fill"
                    )
                    .font(.subheadline.bold())
                    .foregroundStyle(streakMet ? .green : Color.marchBonus)
                    Spacer()
                    Text("\(CompetitionFormat.points(catalog.todayStreakPoints)) / \(CompetitionFormat.points(catalog.streakMinPoints)) pts")
                        .font(.caption.bold().monospacedDigit())
                        .foregroundStyle(Color.marchMuted)
                }
                ProgressView(value: min(catalog.todayStreakPoints, catalog.streakMinPoints), total: max(1, catalog.streakMinPoints))
                    .tint(streakMet ? .green : Color.marchBonus)
                if !streakMet {
                    let options = quickStreakOptions(catalog, pointsNeeded: pointsRemaining)
                    if !options.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Quick ways to hit \(CompetitionFormat.points(catalog.streakMinPoints)) pts:")
                                .font(.caption)
                                .foregroundStyle(Color.marchMuted)
                            ForEach(options, id: \.0) { name, requirement in
                                HStack {
                                    Text(name).font(.caption.weight(.medium))
                                    Spacer()
                                    Text(requirement).font(.caption.monospacedDigit()).foregroundStyle(Color.marchLink)
                                }
                            }
                        }
                        .padding(.top, 2)
                    }
                }
            }
            .padding(.vertical, 4)
        }

        let specialsAndLimited = catalog.activityTypes.filter { type in
            let isLimited = type.isSpecial || type.effectiveMaxPerChallenge != nil || !type.validWeeks.isEmpty
            guard isLimited else { return false }
            let unavailableDueToWeek = !type.availableThisWeek && !type.validWeeks.isEmpty
            return !(unavailableDueToWeek && (type.challengeUsed ?? 0) == 0)
        }

        if !specialsAndLimited.isEmpty {
            Section {
                if catalog.specialsPerWeekLimit > 0 {
                    HStack {
                        Label("Weekly specials used", systemImage: "sparkles")
                            .font(.subheadline)
                        Spacer()
                        Text("\(catalog.specialsUsedThisWeek) / \(catalog.specialsPerWeekLimit)")
                            .font(.subheadline.bold().monospacedDigit())
                            .foregroundStyle(catalog.specialsUsedThisWeek >= catalog.specialsPerWeekLimit ? Color.marchBonus : Color.marchLink)
                    }
                }
                ForEach(specialsAndLimited) { type in
                    availabilityRow(type)
                }
            } header: {
                Text("Specials & Limited · Week \(catalog.currentWeek) of \(catalog.totalWeeks)")
            }
        }

        let regular = catalog.activityTypes.filter { type in
            !(type.isSpecial || type.effectiveMaxPerChallenge != nil || !type.validWeeks.isEmpty)
        }
        if !regular.isEmpty {
            Section("Regular Activities") {
                ForEach(regular) { type in
                    availabilityRow(type)
                }
            }
        }
    }

    private func availabilityRow(_ type: ScoringCatalog.ActivityType) -> some View {
        let used = type.challengeUsed ?? 0
        let unavailable = type.isMaxedOut || !type.availableThisWeek
        return HStack(spacing: 10) {
            Image(systemName: type.isNegative ? "arrow.down.right.circle.fill" : type.isMaxedOut ? "checkmark.circle.fill" : type.availableThisWeek ? "circle" : "lock.fill")
                .foregroundStyle(type.isNegative ? .red : type.isMaxedOut ? .green : type.availableThisWeek ? Color.marchLink : Color.marchMuted)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    Text(type.name)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(unavailable ? Color.marchMuted : .primary)
                    if type.contributesToStreak {
                        Image(systemName: "flame.fill").font(.caption2).foregroundStyle(Color.marchBonus)
                    }
                }
                if let maxCount = type.effectiveMaxPerChallenge {
                    Text("Used \(used) / \(maxCount)")
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(Color.marchMuted)
                } else if !type.validWeeks.isEmpty {
                    Text("Week \(type.validWeeks.map(String.init).joined(separator: ", ")) only")
                        .font(.caption)
                        .foregroundStyle(Color.marchMuted)
                }
            }
            Spacer(minLength: 4)
            Text(briefScoring(type.scoring, isNegative: type.isNegative))
                .font(.caption.bold().monospacedDigit())
                .foregroundStyle(type.isNegative ? .red : Color.marchMuted)
        }
        .padding(.vertical, 2)
    }

    @ViewBuilder
    private func referenceSections(_ catalog: ScoringCatalog) -> some View {
        Section {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "flame.fill").foregroundStyle(Color.marchBonus).padding(.top, 2)
                VStack(alignment: .leading, spacing: 3) {
                    Text("Daily Streak").font(.subheadline.bold())
                    Text("Log \(CompetitionFormat.points(catalog.streakMinPoints))+ pts each day to keep your streak. Flame icon indicates streak-eligible activities.")
                        .font(.caption)
                        .foregroundStyle(Color.marchMuted)
                }
            }
            .padding(.vertical, 2)
        }

        let categoryById = Dictionary(uniqueKeysWithValues: catalog.categories.map { ($0.id, $0) })
        let grouped = Dictionary(grouping: catalog.activityTypes) { $0.categoryId ?? "__uncategorized__" }
        let orderedKeys = grouped.keys.sorted { lhs, rhs in
            if lhs == "__uncategorized__" { return false }
            if rhs == "__uncategorized__" { return true }
            let a = categoryById[lhs]?.sortOrder ?? 9999
            let b = categoryById[rhs]?.sortOrder ?? 9999
            if a != b { return a < b }
            return (categoryById[lhs]?.name ?? "").localizedCompare(categoryById[rhs]?.name ?? "") == .orderedAscending
        }

        if catalog.activityTypes.isEmpty {
            ContentUnavailableView("No activity types", systemImage: "list.bullet", description: Text("No activity types configured yet."))
        } else {
            ForEach(orderedKeys, id: \.self) { key in
                let title = categoryById[key]?.name ?? "Other"
                let types = (grouped[key] ?? []).sorted { ($0.sortOrder ?? 9999) < ($1.sortOrder ?? 9999) }
                Section(title) {
                    ForEach(types) { type in
                        referenceRow(type)
                    }
                }
            }
        }
    }

    private func referenceRow(_ type: ScoringCatalog.ActivityType) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text(type.name).font(.subheadline.bold())
                if type.contributesToStreak {
                    Image(systemName: "flame.fill").font(.caption).foregroundStyle(Color.marchBonus)
                }
                if type.isNegative {
                    Text("Penalty")
                        .font(.caption2.bold())
                        .foregroundStyle(.red)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color.red.opacity(0.12), in: Capsule())
                }
            }

            if let description = type.description, !description.isEmpty {
                Text(description).font(.caption).foregroundStyle(Color.marchMuted)
            }

            if type.maxPerChallenge != nil || !type.validWeeks.isEmpty {
                HStack(spacing: 6) {
                    if let maxPer = type.maxPerChallenge {
                        Label(maxPer == 1 ? "One-time only" : "Max \(maxPer)x", systemImage: "lock.fill")
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(Color.marchLink)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(Color.marchLink.opacity(0.14), in: Capsule())
                    }
                    if !type.validWeeks.isEmpty {
                        Label("Week \(type.validWeeks.map(String.init).joined(separator: ", "))", systemImage: "calendar")
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(Color.marchBonus)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(Color.marchBonus.opacity(0.14), in: Capsule())
                    }
                }
            }

            scoringFormulaView(type)

            if !type.bonusThresholds.isEmpty {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(type.bonusThresholds.indices, id: \.self) { index in
                        let bonus = type.bonusThresholds[index]
                        Label("\(bonus.description): +\(CompetitionFormat.points(bonus.bonusPoints)) pts", systemImage: "trophy.fill")
                            .font(.caption)
                            .foregroundStyle(Color.marchBonus)
                    }
                }
            }

            if let free = type.scoring.dailyFreeUnits, type.scoring.unit == "drinks" {
                Text("First \(CompetitionFormat.points(free)) \(CompetitionFormat.unitPlural("drinks", count: free)) free each day")
                    .font(.caption)
                    .foregroundStyle(Color.marchMuted)
            }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder
    private func scoringFormulaView(_ type: ScoringCatalog.ActivityType) -> some View {
        let scoring = type.scoring
        if scoring.type == "tiered", !scoring.tiers.isEmpty {
            VStack(alignment: .leading, spacing: 2) {
                Text("Tiered scoring\(scoring.metric.map { " (\($0.replacingOccurrences(of: "_", with: " ")))" } ?? ""):")
                    .font(.caption)
                    .foregroundStyle(Color.marchMuted)
                ForEach(scoring.tiers.indices, id: \.self) { index in
                    let tier = scoring.tiers[index]
                    HStack {
                        Text(tier.maxValue.map { "≤ \(CompetitionFormat.points($0))" } ?? "Default")
                            .font(.caption)
                            .foregroundStyle(Color.marchMuted)
                        Spacer()
                        Text("\(CompetitionFormat.points(tier.points)) pts")
                            .font(.caption.bold().monospacedDigit())
                            .foregroundStyle(Color.marchBonus)
                    }
                }
            }
        } else if scoring.type == "variable" {
            Text("Points awarded by admin")
                .font(.caption.italic())
                .foregroundStyle(Color.marchMuted)
        } else if let ppu = scoring.pointsPerUnit, let unit = scoring.unit {
            HStack(spacing: 4) {
                Text("\(type.isNegative ? "−" : "")\(CompetitionFormat.points(ppu))")
                    .font(.subheadline.bold().monospacedDigit())
                    .foregroundStyle(type.isNegative ? .red : Color.marchBonus)
                Text("points per \(CompetitionFormat.unitSingular(unit))\(scoring.maxUnits.map { " (max \(CompetitionFormat.points($0)))" } ?? "")")
                    .font(.caption)
                    .foregroundStyle(Color.marchMuted)
            }
        } else if let fixed = scoring.fixedPoints {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 4) {
                    Text("\(type.isNegative ? "−" : "+")\(CompetitionFormat.points(fixed))")
                        .font(.subheadline.bold().monospacedDigit())
                        .foregroundStyle(type.isNegative ? .red : Color.marchBonus)
                    Text("points per completion")
                        .font(.caption)
                        .foregroundStyle(Color.marchMuted)
                }
                ForEach(scoring.optionalBonuses.indices, id: \.self) { index in
                    let bonus = scoring.optionalBonuses[index]
                    Label("\(bonus.name): +\(CompetitionFormat.points(bonus.bonusPoints)) pts", systemImage: "bolt.fill")
                        .font(.caption)
                        .foregroundStyle(Color.marchBonus)
                }
            }
        } else if !scoring.variants.isEmpty {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(scoring.variants.prefix(5).indices, id: \.self) { index in
                    let variant = scoring.variants[index]
                    HStack {
                        Text(variant.name).font(.caption).foregroundStyle(Color.marchMuted)
                        Spacer()
                        if let pts = variant.points {
                            Text("\(CompetitionFormat.points(pts)) pts").font(.caption.bold().monospacedDigit())
                        } else if let ppu = variant.pointsPerUnit {
                            Text("\(CompetitionFormat.points(ppu))/\(CompetitionFormat.unitSingular(variant.unit ?? scoring.unit ?? "unit"))")
                                .font(.caption.bold().monospacedDigit())
                        }
                    }
                }
                if scoring.variants.count > 5 {
                    Text("+\(scoring.variants.count - 5) more options")
                        .font(.caption2)
                        .foregroundStyle(Color.marchMuted)
                }
            }
        }
    }

    @ViewBuilder
    private func achievementsSections(_ catalog: ScoringCatalog) -> some View {
        let earned = catalog.achievements.filter(\.isEarned)
        let pending = catalog.achievements.filter { !$0.isEarned }

        if !earned.isEmpty {
            let bonusSum = earned.reduce(0) { $0 + $1.bonusPoints }
            Section("Earned · +\(CompetitionFormat.points(bonusSum)) pts") {
                ForEach(earned) { item in
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: "medal.fill").foregroundStyle(Color.marchBonus).padding(.top, 2)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.name).font(.subheadline.weight(.medium))
                            Text(item.description).font(.caption).foregroundStyle(Color.marchMuted)
                        }
                        Spacer(minLength: 4)
                        Text("+\(CompetitionFormat.points(item.bonusPoints))")
                            .font(.subheadline.bold().monospacedDigit())
                            .foregroundStyle(.green)
                    }
                }
            }
        }

        if !pending.isEmpty {
            Section("In Progress") {
                ForEach(pending) { item in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(alignment: .top) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.name).font(.subheadline.weight(.medium))
                                Text(item.description).font(.caption).foregroundStyle(Color.marchMuted)
                            }
                            Spacer(minLength: 4)
                            Text("+\(CompetitionFormat.points(item.bonusPoints))")
                                .font(.caption.bold().monospacedDigit())
                                .foregroundStyle(Color.marchBonus)
                        }
                        ProgressView(value: min(item.currentCount, item.requiredCount), total: max(1, item.requiredCount))
                            .tint(Color.marchLink)
                        Text(achievementProgressLabel(item))
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(Color.marchMuted)
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }

    private func achievementProgressLabel(_ item: ScoringCatalog.Achievement) -> String {
        let current = CompetitionFormat.points(item.currentCount)
        let required = CompetitionFormat.points(item.requiredCount)
        switch item.criteriaType {
        case "cumulative": return "\(current) / \(required)"
        case "distinct_types", "one_of_each": return "\(current) / \(required) types"
        case "streak": return "\(current) / \(required) days"
        default: return "\(current) / \(required) activities"
        }
    }

    private func briefScoring(_ scoring: ScoringCatalog.Scoring, isNegative: Bool) -> String {
        if scoring.type == "tiered" { return "tiered" }
        if scoring.type == "variable" { return "variable" }
        if let ppu = scoring.pointsPerUnit, let unit = scoring.unit {
            let short = CompetitionFormat.unitShort(unit)
            let prefix = isNegative ? "−" : ""
            return "\(prefix)\(CompetitionFormat.points(ppu))/\(short.isEmpty ? unit : short)"
        }
        if let fixed = scoring.fixedPoints {
            return "\(isNegative ? "−" : "+")\(CompetitionFormat.points(fixed)) pts"
        }
        if !scoring.variants.isEmpty { return "varies" }
        return ""
    }

    private func quickStreakOptions(_ catalog: ScoringCatalog, pointsNeeded: Double) -> [(String, String)] {
        guard pointsNeeded > 0 else { return [] }
        return catalog.activityTypes.compactMap { type -> (String, String)? in
            guard type.contributesToStreak, !type.isNegative, type.availableThisWeek, !type.isMaxedOut else { return nil }
            if let ppu = type.scoring.pointsPerUnit, ppu > 0, let unit = type.scoring.unit {
                let raw = ceil((pointsNeeded / ppu) * 10) / 10
                let capped = type.scoring.maxUnits.map { min(raw, $0) } ?? raw
                let short = CompetitionFormat.unitShort(unit)
                return (type.name, "\(CompetitionFormat.points(capped)) \(short.isEmpty ? unit : short)")
            }
            if type.scoring.type == "completion", let pts = type.scoring.fixedPoints, pts > 0 {
                return (type.name, "1 completion (+\(CompetitionFormat.points(pts)) pts)")
            }
            return nil
        }.prefix(4).map { $0 }
    }

    private func load() async {
        guard let challengeID = feed.challenge?.id else { return }
        do {
            catalog = try await CompetitionAPI(challenge: challengeID).call("catalog")
            failure = false
        } catch {
            if !Task.isCancelled { failure = true }
        }
    }
}
