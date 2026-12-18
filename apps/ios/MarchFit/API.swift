import OSLog
import Foundation

enum FeedFilter: String, CaseIterable {
    case forYou = "for_you", all, following
    var title: String {
        switch self {
        case .forYou: "For You"
        case .all: "All"
        case .following: "Following"
        }
    }
}

struct Feed: Decodable {
    struct Member: Decodable, Identifiable {
        let id, username, name: String
        let avatar: URL?
        let rank, streak: Int
        let points: Double
    }
    struct Award: Decodable { let name: String; let bonus: Double? }
    let standings: [Member]?
    let participant: Member?
    let achievements: [Award]?
    struct Challenge: Decodable { let id, name, start, end: String }
    struct Post: Decodable, Identifiable {
        let id, author, sport, day: String
        let points: Double
        let notes: String?
        let photo, avatar: URL?
        let username, metric, userId: String?
        let createdAt: Double?
        let likes, comments: Int?
        let likedByUser, bonus: Bool?
    }
    let account: String
    struct Story: Decodable, Identifiable {
        struct Author: Decodable { let id, username: String; let name: String?; let avatarUrl: URL? }
        struct Slide: Decodable { let mediaUrl: URL; let activityType: String?; let pointsEarned: Double }
        let user: Author
        let slides: [Slide]
        var id: String { user.id }
    }
    let stories: [Story]?
    struct Identity: Decodable { let name, username: String; let avatar: URL? }
    let identity: Identity?
    let history: [Challenge]?
    var challenge: Challenge?
    let recentChallenge: Challenge?
    var archive: String? { history?.first { $0.id == challenge?.id }?.id }
    let strava: Bool
    var posts: [Post]?
    let cursor: String?
}

enum API {
    #if DEBUG && targetEnvironment(simulator)
    static let site = URL(string: ProcessInfo.processInfo.environment["MARCH_API_URL"] ?? "https://www.march.fit")!
    #else
    static let site = URL(string: "https://www.march.fit")!
    #endif
    enum Failure: Error { case expired, rejected, server(Int, String) }
    private static let log = Logger(subsystem: "fit.march.ios", category: "API")

    static func day(_ date: Date = Date(), zone: TimeZone = .current) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = zone
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }

    @discardableResult
    static func request(_ path: String, query: [URLQueryItem] = [], body: [String: Any]? = nil) async throws -> Data {
        var url = site.appending(path: path)
        if !query.isEmpty { url.append(queryItems: query) }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        let reference = String(UUID().uuidString.prefix(8))
        if path == "api/ios" || path == "api/v1/home" {
            request.setValue(reference, forHTTPHeaderField: "X-March-Request")
        }
        if let body {
            request.httpMethod = "POST"
            request.setValue(site.absoluteString, forHTTPHeaderField: "Origin")
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode
        if let status, status >= 400 {
            log.error("Request \(reference, privacy: .public) failed: \(path, privacy: .public) HTTP \(status) request \((response as? HTTPURLResponse)?.value(forHTTPHeaderField: "x-vercel-id") ?? "-", privacy: .public)")
            if status >= 500 { throw Failure.server(status, reference) }
        }
        if status == 401 { throw Failure.expired }
        guard let status, (200..<300).contains(status) else { throw Failure.rejected }
        return data
    }

    static func feed(filter: FeedFilter = .forYou, cursor: String? = nil, context: Bool = false, leaderboard: Bool = false, profile: String? = nil, archive: String? = nil, home: Bool = false, stories: Bool = false) async throws -> Feed {
        var query = [URLQueryItem(name: "today", value: day())]
        query.append(.init(name: "filter", value: filter.rawValue))
        if let cursor { query.append(.init(name: "cursor", value: cursor)) }
        if leaderboard { query.append(.init(name: "leaderboard", value: "1")) }
        if home { query.append(.init(name: "home", value: "1")) }
        if stories { query.append(.init(name: "stories", value: "1")) }
        if let archive { query.append(.init(name: "archive", value: archive)) }
        if let profile { query.append(.init(name: "profile", value: profile)) }
        if context { query.append(.init(name: "context", value: "1")) }
        let data = try await request("api/v1/home", query: query)
        do {
            return try JSONDecoder().decode(Feed.self, from: data)
        } catch {
            log.error("Invalid account or feed response")
            throw error
        }
    }
}
