import SwiftUI

struct ChallengeEvents: View {
    let feed: Feed

    @State private var response: EventsResponse?
    @State private var loading = true
    @State private var failed = false
    @State private var dismissedLocally = false
    @State private var dismissing = false
    @State private var dismissError: String?
    @State private var pokedPartners: Set<String> = []

    private var challengeID: String? { feed.challenge?.id }
    private var isArchived: Bool { response?.isArchived ?? (feed.archive != nil) }

    var body: some View {
        Group {
            if let announcement = response?.announcement, !dismissedLocally {
                Section(isArchived ? "Challenge announcement" : "Announcement") {
                    AnnouncementRow(
                        announcement: announcement,
                        dismissing: dismissing,
                        error: dismissError,
                        onDismiss: { Task { await dismissAnnouncement() } }
                    )
                }
            }

            if loading && response == nil && !failed {
                Section("Mini-Games") {
                    HStack(spacing: 10) {
                        ProgressView()
                        Text("Loading events…")
                            .font(.subheadline)
                            .foregroundStyle(Color.marchMuted)
                    }
                    .padding(.vertical, 4)
                }
            } else if failed && response == nil {
                Section("Mini-Games") {
                    Button("Couldn’t load events. Retry") {
                        Task { await load() }
                    }
                }
            } else if let games = response?.games, !games.isEmpty {
                Section("Mini-Games") {
                    ForEach(games) { game in
                        NavigationLink {
                            ChallengeEventDetail(
                                feed: feed,
                                initialGame: game,
                                isArchived: isArchived,
                                pokedPartners: $pokedPartners,
                                onUpdated: { updated in
                                    response = updated
                                }
                            )
                        } label: {
                            EventGameRow(game: game)
                        }
                    }
                }
            }
        }
        .listRowBackground(Color.marchSurface)
        .task(id: challengeID) {
            await load()
        }
    }

    @MainActor
    private func load() async {
        guard let challengeID else {
            loading = false
            response = nil
            return
        }
        loading = true
        failed = false
        defer { loading = false }
        do {
            let result = try await EventsAPI(challenge: challengeID).list()
            guard !Task.isCancelled else { return }
            guard result.challengeId == challengeID else { return }
            response = result
            dismissedLocally = false
            dismissError = nil
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }

    @MainActor
    private func dismissAnnouncement() async {
        guard let challengeID, !dismissing, !isArchived else { return }
        dismissing = true
        dismissError = nil
        dismissedLocally = true
        defer { dismissing = false }
        do {
            try await EventsAPI(challenge: challengeID).dismissAnnouncement()
        } catch {
            dismissedLocally = false
            dismissError = "Couldn’t dismiss announcement. Please try again."
        }
    }
}

private struct AnnouncementRow: View {
    let announcement: ChallengeAnnouncement
    let dismissing: Bool
    let error: String?
    let onDismiss: () -> Void

    private var formattedText: AttributedString? {
        try? AttributedString(
            markdown: announcement.text,
            options: AttributedString.MarkdownParsingOptions(
                interpretedSyntax: .inlineOnlyPreservingWhitespace
            )
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: "megaphone.fill")
                    .font(.body)
                    .foregroundStyle(Color.marchBonus)
                    .frame(width: 24, height: 24)
                    .accessibilityHidden(true)

                Group {
                    if let attributed = formattedText {
                        Text(attributed)
                    } else {
                        Text(announcement.text)
                    }
                }
                .font(.subheadline)
                .foregroundStyle(.primary)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)

                if announcement.dismissible {
                    Button(action: onDismiss) {
                        Image(systemName: "xmark")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color.marchMuted)
                            .frame(width: 28, height: 28)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(dismissing)
                    .accessibilityLabel("Dismiss announcement")
                }
            }

            if let error {
                Text(error)
                    .font(.caption)
                    .foregroundStyle(.red)
            }
        }
        .padding(.vertical, 4)
    }
}

private struct EventGameRow: View {
    let game: EventGame

    private var accent: Color {
        switch game.type {
        case .partnerWeek: .marchLink
        case .huntWeek: .red
        case .prWeek: .marchBonus
        case .other: .marchLink
        }
    }

    private var bonusColor: Color {
        if game.bonus > 0 { return .green }
        if game.bonus < 0 { return .red }
        return .marchMuted
    }

    private var metadata: String {
        if game.isActive, let days = game.daysLeft {
            return "Active · \(ChallengeEventsFormat.daysLeft(days))"
        }
        return "\(game.status.label) · \(ChallengeEventsFormat.dateRange(start: game.start, end: game.end))"
    }

    var body: some View {
        HStack(spacing: 12) {
            ZStack {
                Circle()
                    .fill(accent.opacity(0.15))
                Image(systemName: game.type.symbolName)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(accent)
            }
            .frame(width: 34, height: 34)
            .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 3) {
                Text(game.name)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                Text(metadata)
                    .font(.caption)
                    .foregroundStyle(game.isActive ? accent : .marchMuted)
                    .lineLimit(1)
                Text(ChallengeEventsFormat.summary(for: game))
                    .font(.caption)
                    .foregroundStyle(Color.marchMuted)
                    .lineLimit(2)
            }

            Spacer(minLength: 4)

            VStack(alignment: .trailing, spacing: 2) {
                Text(ChallengeEventsFormat.signedPoints(game.bonus))
                    .font(.subheadline.bold().monospacedDigit())
                    .foregroundStyle(bonusColor)
                Text(game.bonusIsPreview ? "preview" : "bonus")
                    .font(.caption2)
                    .foregroundStyle(Color.marchMuted)
            }
        }
        .padding(.vertical, 4)
    }
}

private struct ChallengeEventDetail: View {
    let feed: Feed
    let initialGame: EventGame
    let isArchived: Bool
    @Binding var pokedPartners: Set<String>
    let onUpdated: (EventsResponse) -> Void

    @State private var game: EventGame
    @State private var poking = false
    @State private var pokeError: String?

    init(
        feed: Feed,
        initialGame: EventGame,
        isArchived: Bool,
        pokedPartners: Binding<Set<String>>,
        onUpdated: @escaping (EventsResponse) -> Void
    ) {
        self.feed = feed
        self.initialGame = initialGame
        self.isArchived = isArchived
        self._pokedPartners = pokedPartners
        self.onUpdated = onUpdated
        self._game = State(initialValue: initialGame)
    }

    private var accent: Color {
        switch game.type {
        case .partnerWeek: .marchLink
        case .huntWeek: .red
        case .prWeek: .marchBonus
        case .other: .marchLink
        }
    }

    private var bonusColor: Color {
        if game.bonus > 0 { return .green }
        if game.bonus < 0 { return .red }
        return .marchMuted
    }

    var body: some View {
        MarchList {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(alignment: .center, spacing: 10) {
                        ZStack {
                            Circle()
                                .fill(accent.opacity(0.15))
                            Image(systemName: game.type.symbolName)
                                .font(.headline)
                                .foregroundStyle(accent)
                        }
                        .frame(width: 40, height: 40)
                        .accessibilityHidden(true)

                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 6) {
                                statusBadge
                                Text(game.type.label)
                                    .font(.caption)
                                    .foregroundStyle(Color.marchMuted)
                            }
                            Text(ChallengeEventsFormat.dateRange(start: game.start, end: game.end, includeYear: true))
                                .font(.caption)
                                .foregroundStyle(Color.marchMuted)
                        }

                        Spacer()

                        VStack(alignment: .trailing, spacing: 2) {
                            Text(ChallengeEventsFormat.signedPoints(game.bonus))
                                .font(.title2.bold().monospacedDigit())
                                .foregroundStyle(bonusColor)
                            Text(game.bonusIsPreview ? "current preview" : "final bonus")
                                .font(.caption2)
                                .foregroundStyle(Color.marchMuted)
                        }
                    }

                    if game.isActive, let days = game.daysLeft {
                        Label(ChallengeEventsFormat.daysLeft(days), systemImage: "clock")
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(accent)
                    }
                }
                .padding(.vertical, 4)
            }

            if game.type == .partnerWeek, let partner = game.partner {
                partnerSection(partner)
            }

            if game.type == .huntWeek, let hunt = game.hunt {
                huntSections(hunt)
            }

            if game.type == .prWeek, let pr = game.pr {
                prSection(pr)
            }

            Section("How it works") {
                Text(game.ruleSummary)
                    .font(.subheadline)
                    .foregroundStyle(Color.marchMuted)
            }
        }
        .navigationTitle(game.name)
        .navigationBarTitleDisplayMode(.inline)
        .refreshable {
            await reload()
        }
    }

    private var statusBadge: some View {
        Text(game.status.label.uppercased())
            .font(.caption2.weight(.semibold))
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(
                Capsule().fill(game.isActive ? Color.green.opacity(0.16) : Color.marchMuted.opacity(0.16))
            )
            .foregroundStyle(game.isActive ? Color.green : Color.marchMuted)
    }

    @ViewBuilder
    private func partnerSection(_ partner: EventGame.PartnerDetail) -> some View {
        Section("Your Partner") {
            if let person = partner.person {
                NavigationLink {
                    MemberProfile(feed: feed, userID: person.id)
                } label: {
                    HStack(spacing: 12) {
                        MemberAvatar(name: person.title, url: person.avatarUrl, size: 44)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(person.title)
                                .font(.subheadline.weight(.semibold))
                            Text("@\(person.username)")
                                .font(.caption)
                                .foregroundStyle(Color.marchMuted)
                            Text(partnerSubtitle(partner))
                                .font(.caption)
                                .foregroundStyle(Color.marchMuted)
                        }
                    }
                    .padding(.vertical, 4)
                }

                if partner.canPoke && !isArchived {
                    let alreadyPoked = pokedPartners.contains(person.id)
                    Button {
                        Task { await poke(partnerId: person.id) }
                    } label: {
                        HStack {
                            Label(
                                alreadyPoked ? "Poked!" : "Poke partner",
                                systemImage: "hand.point.right"
                            )
                            Spacer()
                            if poking {
                                ProgressView()
                            }
                        }
                    }
                    .disabled(poking || alreadyPoked)
                    .sensoryFeedback(.impact(weight: .light), trigger: alreadyPoked)
                }

                if let pokeError {
                    Text(pokeError)
                        .font(.caption)
                        .foregroundStyle(.red)
                }
            } else {
                Text("No partner assigned.")
                    .font(.subheadline)
                    .foregroundStyle(Color.marchMuted)
            }
        }
    }

    private func partnerSubtitle(_ partner: EventGame.PartnerDetail) -> String {
        let rankPrefix = partner.partnerRank.map { "#\($0) · " } ?? ""
        if let pts = partner.partnerPoints {
            if game.isActive {
                return "\(rankPrefix)\(ChallengeEventsFormat.points(pts)) pts this week"
            }
            return "Partner logged \(ChallengeEventsFormat.points(pts)) pts that week"
        }
        return "Partner pairing locked in."
    }

    @ViewBuilder
    private func huntSections(_ hunt: EventGame.HuntDetail) -> some View {
        Section("Your Prey") {
            if let prey = hunt.prey {
                NavigationLink {
                    MemberProfile(feed: feed, userID: prey.id)
                } label: {
                    huntPersonRow(
                        person: prey,
                        status: preyStatus(hunt),
                        tone: preyTone(hunt),
                        symbol: hunt.caughtPrey ? "checkmark.circle.fill" : (game.isActive ? "minus.circle" : "xmark.circle")
                    )
                }
            } else {
                Text("None (You’re in 1st place!)")
                    .font(.subheadline)
                    .foregroundStyle(Color.marchMuted)
            }
        }

        Section("Your Hunter") {
            if let hunter = hunt.hunter {
                NavigationLink {
                    MemberProfile(feed: feed, userID: hunter.id)
                } label: {
                    huntPersonRow(
                        person: hunter,
                        status: hunterStatus(hunt),
                        tone: hunterTone(hunt),
                        symbol: hunt.wasCaught ? "exclamationmark.triangle.fill" : (game.isActive ? "minus.circle" : "checkmark.circle.fill")
                    )
                }
            } else {
                Text("None (You’re in last place)")
                    .font(.subheadline)
                    .foregroundStyle(Color.marchMuted)
            }
        }

        Section("Scoring") {
            LabeledContent("Catch prey", value: "+\(ChallengeEventsFormat.points(hunt.catchBonus)) pts")
            LabeledContent("Get caught", value: "-\(ChallengeEventsFormat.points(hunt.caughtPenalty)) pts")
        }
    }

    private func huntPersonRow(person: EventPerson, status: String, tone: Color, symbol: String) -> some View {
        HStack(spacing: 12) {
            MemberAvatar(name: person.title, url: person.avatarUrl, size: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text(person.title)
                    .font(.subheadline.weight(.semibold))
                Text("@\(person.username)")
                    .font(.caption)
                    .foregroundStyle(Color.marchMuted)
            }
            Spacer(minLength: 4)
            Label(status, systemImage: symbol)
                .font(.caption.weight(.medium))
                .foregroundStyle(tone)
        }
        .padding(.vertical, 2)
    }

    private func preyStatus(_ hunt: EventGame.HuntDetail) -> String {
        if game.isActive {
            guard let gap = hunt.preyGap else { return "Tracking live" }
            if hunt.caughtPrey { return "Caught!" }
            if gap > 0 { return "\(ChallengeEventsFormat.points(gap.rounded())) pts ahead" }
            return "\(ChallengeEventsFormat.points(abs(gap).rounded())) pts behind"
        }
        return hunt.caughtPrey ? "Caught" : "Escaped"
    }

    private func preyTone(_ hunt: EventGame.HuntDetail) -> Color {
        if hunt.caughtPrey { return .green }
        if game.isActive, let gap = hunt.preyGap, gap > 0 { return .red }
        return .marchMuted
    }

    private func hunterStatus(_ hunt: EventGame.HuntDetail) -> String {
        if game.isActive {
            guard let gap = hunt.hunterGap else { return "Tracking live" }
            if hunt.wasCaught { return "Caught you!" }
            if gap > 0 { return "\(ChallengeEventsFormat.points(gap.rounded())) pts behind" }
            return "\(ChallengeEventsFormat.points(abs(gap).rounded())) pts ahead"
        }
        return hunt.wasCaught ? "Caught you" : "Evaded"
    }

    private func hunterTone(_ hunt: EventGame.HuntDetail) -> Color {
        if hunt.wasCaught { return .red }
        if !game.isActive { return .green }
        if let gap = hunt.hunterGap, gap > 0 { return .green }
        return .marchMuted
    }

    @ViewBuilder
    private func prSection(_ pr: EventGame.PrDetail) -> some View {
        Section("Daily PR Progress") {
            if pr.hitPr {
                HStack(spacing: 10) {
                    Image(systemName: "trophy.fill")
                        .font(.title3)
                        .foregroundStyle(Color.marchBonus)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(game.isActive ? "New PR Achieved!" : "New PR Locked In")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.green)
                        Text("You beat your record of \(ChallengeEventsFormat.points(pr.startingPr)) pts with \(ChallengeEventsFormat.points(pr.weekMax)) pts!")
                            .font(.caption)
                            .foregroundStyle(Color.marchMuted)
                    }
                }
                .padding(.vertical, 4)
            }

            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text("PR TO BEAT")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(Color.marchMuted)
                    Text("\(ChallengeEventsFormat.points(pr.startingPr)) pts")
                        .font(.title3.bold().monospacedDigit())
                        .foregroundStyle(Color.marchBonus)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 4) {
                    Text(game.isActive ? "BEST THIS WEEK" : "BEST DAY")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(Color.marchMuted)
                    Text("\(ChallengeEventsFormat.points(pr.weekMax)) pts")
                        .font(.title3.bold().monospacedDigit())
                        .foregroundStyle(pr.hitPr ? Color.green : Color.primary)
                }
            }
            .padding(.vertical, 4)

            VStack(alignment: .leading, spacing: 6) {
                ProgressView(value: min(max(pr.progress, 0), 100), total: 100)
                    .tint(pr.hitPr ? .green : pr.progress >= 75 ? .marchBonus : .marchLink)
                HStack {
                    if pr.hitPr {
                        Label("New PR locked in", systemImage: "trophy.fill")
                            .foregroundStyle(.green)
                    } else if game.isActive {
                        Text("\(ChallengeEventsFormat.points(pr.pointsToGo)) pts to go")
                            .foregroundStyle(Color.marchMuted)
                    } else {
                        Text("Stopped short of a new best day.")
                            .foregroundStyle(Color.marchMuted)
                    }
                    Spacer()
                    Text("\(Int(pr.progress.rounded()))%")
                        .monospacedDigit()
                        .foregroundStyle(Color.marchMuted)
                }
                .font(.caption)
            }
            .padding(.vertical, 4)
        }
    }

    @MainActor
    private func poke(partnerId: String) async {
        guard let challengeID = feed.challenge?.id, !poking, !isArchived else { return }
        poking = true
        pokeError = nil
        defer { poking = false }
        do {
            try await EventsAPI(challenge: challengeID).pokePartner(userId: partnerId)
            pokedPartners.insert(partnerId)
        } catch {
            pokeError = "Couldn’t send poke. Please try again."
        }
    }

    @MainActor
    private func reload() async {
        guard let challengeID = feed.challenge?.id else { return }
        do {
            let updated = try await EventsAPI(challenge: challengeID).list()
            onUpdated(updated)
            if let refreshed = updated.games.first(where: { $0.id == game.id }) {
                game = refreshed
            }
        } catch {
            // Keep existing detail visible on transient refresh failure
        }
    }
}
