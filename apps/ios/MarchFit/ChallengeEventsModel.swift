import Foundation

struct EventPerson: Decodable, Identifiable, Equatable {
    let id: String
    let username: String
    let name: String?
    let avatarUrl: URL?

    var title: String {
        if let name, !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return name
        }
        return username
    }
}

struct ChallengeAnnouncement: Decodable, Equatable {
    let text: String
    let updatedAt: Double?
    let dismissible: Bool
}

struct EventGame: Decodable, Identifiable, Equatable {
    enum GameType: String, Decodable {
        case partnerWeek = "partner_week"
        case huntWeek = "hunt_week"
        case prWeek = "pr_week"
        /// A type added after this version of the app. It shows the name and rules the server sends.
        case other

        init(from decoder: Decoder) throws {
            self = GameType(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .other
        }

        var label: String {
            switch self {
            case .partnerWeek: "Partner Week"
            case .huntWeek: "Hunt Week"
            case .prWeek: "PR Week"
            case .other: "Mini-game"
            }
        }

        var symbolName: String {
            switch self {
            case .partnerWeek: "person.2.fill"
            case .huntWeek: "scope"
            case .prWeek: "bolt.fill"
            case .other: "flag.fill"
            }
        }
    }

    enum Status: String, Decodable {
        case active
        case completed

        var label: String {
            switch self {
            case .active: "Active"
            case .completed: "Completed"
            }
        }
    }

    struct PartnerDetail: Decodable, Equatable {
        let person: EventPerson?
        let partnerRank: Int?
        let partnerPoints: Double?
        let bonusPercentage: Double
        let canPoke: Bool
    }

    struct HuntDetail: Decodable, Equatable {
        let prey: EventPerson?
        let hunter: EventPerson?
        let caughtPrey: Bool
        let wasCaught: Bool
        let preyGap: Double?
        let hunterGap: Double?
        let catchBonus: Double
        let caughtPenalty: Double
        let userPoints: Double?
        let preyPoints: Double?
        let hunterPoints: Double?
    }

    struct PrDetail: Decodable, Equatable {
        let startingPr: Double
        let weekMax: Double
        let hitPr: Bool
        let progress: Double
        let pointsToGo: Double
        let prBonus: Double
    }

    let id: String
    let type: GameType
    let name: String
    let status: Status
    let start: String
    let end: String
    let daysLeft: Int?
    let bonus: Double
    let bonusIsPreview: Bool
    let ruleSummary: String
    let partner: PartnerDetail?
    let hunt: HuntDetail?
    let pr: PrDetail?

    var isActive: Bool { status == .active }
}

struct EventsResponse: Decodable, Equatable {
    let challengeId: String
    let isArchived: Bool
    let announcement: ChallengeAnnouncement?
    let games: [EventGame]
}

struct EventsAPI {
    let challenge: String

    func list() async throws -> EventsResponse {
        try await call("list")
    }

    func dismissAnnouncement() async throws {
        let _: Ack = try await call("dismissAnnouncement")
    }

    func pokePartner(userId: String) async throws {
        let _: Ack = try await call("pokePartner", ["userId": userId])
    }

    private struct Ack: Decodable { let ok: Bool? }

    private func call<T: Decodable>(_ action: String, _ args: [String: Any] = [:]) async throws -> T {
        var body = args
        body["action"] = action
        body["today"] = API.day()
        body["challengeId"] = challenge
        let data = try await API.request("api/v1/events", body: body)
        return try JSONDecoder().decode(T.self, from: data)
    }
}

enum ChallengeEventsFormat {
    private static let utc = TimeZone(secondsFromGMT: 0)!

    private static func parseDateOnly(_ value: String) -> Date? {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = utc
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.date(from: value)
    }

    static func day(_ value: String) -> String {
        guard let date = parseDateOnly(value) else { return value }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.timeZone = utc
        formatter.dateFormat = "MMM d"
        return formatter.string(from: date)
    }

    static func dateRange(start: String, end: String, includeYear: Bool = false) -> String {
        guard let startDate = parseDateOnly(start), let endDate = parseDateOnly(end) else {
            return "\(start) – \(end)"
        }
        let startFormatter = DateFormatter()
        startFormatter.locale = Locale(identifier: "en_US")
        startFormatter.calendar = Calendar(identifier: .gregorian)
        startFormatter.timeZone = utc
        startFormatter.dateFormat = "MMM d"

        let endFormatter = DateFormatter()
        endFormatter.locale = Locale(identifier: "en_US")
        endFormatter.calendar = Calendar(identifier: .gregorian)
        endFormatter.timeZone = utc
        endFormatter.dateFormat = includeYear ? "MMM d, yyyy" : "MMM d"

        return "\(startFormatter.string(from: startDate)) – \(endFormatter.string(from: endDate))"
    }

    static func daysLeft(_ days: Int) -> String {
        if days <= 0 { return "Ends today" }
        if days == 1 { return "1 day left" }
        return "\(days) days left"
    }

    static func points(_ value: Double) -> String {
        if value.rounded() == value {
            return String(Int(value))
        }
        return value.formatted(.number.precision(.fractionLength(0...2)))
    }

    static func signedPoints(_ value: Double) -> String {
        if value > 0 { return "+\(points(value))" }
        if value < 0 { return "-\(points(abs(value)))" }
        return "0"
    }

    static func summary(for game: EventGame) -> String {
        switch game.type {
        case .partnerWeek:
            guard let partner = game.partner, let person = partner.person else {
                return "No partner assigned"
            }
            if let pts = partner.partnerPoints {
                return "Partner: \(person.title) · \(points(pts)) pts"
            }
            return "Partner: \(person.title)"
        case .huntWeek:
            guard let hunt = game.hunt else { return game.ruleSummary }
            if hunt.caughtPrey && hunt.wasCaught {
                return "Caught prey · Caught by hunter"
            }
            if hunt.caughtPrey {
                return "Caught prey"
            }
            if hunt.wasCaught {
                return "Caught by hunter"
            }
            if let prey = hunt.prey {
                if let gap = hunt.preyGap, gap > 0 {
                    return "Chasing \(prey.title) · \(points(gap.rounded())) pts ahead"
                }
                return "Chasing \(prey.title)"
            }
            return "Holding 1st place"
        case .prWeek:
            guard let pr = game.pr else { return game.ruleSummary }
            if pr.hitPr {
                return "New PR! \(points(pr.weekMax)) pts (beat \(points(pr.startingPr)))"
            }
            if game.isActive {
                return "\(points(pr.pointsToGo)) pts to beat \(points(pr.startingPr))"
            }
            return "Best day: \(points(pr.weekMax)) / \(points(pr.startingPr)) pts"
        case .other:
            return game.ruleSummary
        }
    }
}
