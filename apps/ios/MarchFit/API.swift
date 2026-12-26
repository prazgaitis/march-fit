import Observation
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

struct ActivityStat: Decodable, Hashable { let label, value: String }

struct Feed: Decodable {
    struct Member: Decodable, Identifiable {
        let id, username, name: String
        let avatar: URL?
        let rank, streak: Int
        let points: Double
        /// You blocked them. Only sent with a single member's profile.
        let blocked: Bool?
    }
    struct Award: Decodable { let name: String; let bonus: Double? }
    let standings: [Member]?
    let participant: Member?
    let achievements: [Award]?
    struct Challenge: Decodable { let id, name, start, end: String }
    struct Post: Decodable, Identifiable {
        let id, author, sport, day: String
        let points: Double
        struct NotePart: Decodable { let text: String; let userId: String? }
        let noteParts: [NotePart]?
        let notes: String?
        let photo, avatar, videoUrl: URL?
        struct Media: Decodable { let url: URL; let videoUrl: URL? }
        /// Everything attached to the workout. Older servers send only the first item, as `photo`.
        let media: [Media]?
        let username, metric, userId: String?
        let createdAt: Double?
        let likes, comments: Int?
        let likedByUser, bonus: Bool?
        /// Older servers leave these out.
        let title, subtitle, source, localTime: String?
        let notesAreTitle, repostedByUser: Bool?
        let stats: [ActivityStat]?
        let reposts: Int?
    }
    let account: String
    struct Story: Decodable, Identifiable {
        struct Author: Decodable { let id, username: String; let name: String?; let avatarUrl: URL? }
        struct Slide: Decodable { let activityId: String; let likes, comments: Int; let likedByUser: Bool; let mediaUrl: URL; let videoUrl: URL?; let activityType: String?; let pointsEarned: Double }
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
    /// Joined challenges that haven't started, soonest first.
    let upcoming: [Challenge]?
    /// What Home shows when nothing is running yet.
    var next: Challenge? { challenge == nil ? upcoming?.first : nil }
    var archive: String? { history?.first { $0.id == challenge?.id }?.id }
    let strava: Bool
    var posts: [Post]?
    var cursor: String?
}

enum API {
    #if DEBUG && targetEnvironment(simulator)
    static let site = URL(string: ProcessInfo.processInfo.environment["MARCH_API_URL"] ?? "https://www.march.fit")!
    #else
    static let site = URL(string: "https://www.march.fit")!
    #endif
    enum Failure: Error { case expired, rejected, unconfirmed, outdated(URL?), server(Int, String) }
    private static let build = Bundle.main.infoDictionary?["CFBundleVersion"] as? String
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
        request.setValue(build, forHTTPHeaderField: "X-March-Build")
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
        struct Refusal: Decodable { let code, url: String? }
        if status == 426 {
            let refusal = try? JSONDecoder().decode(Refusal.self, from: data)
            throw Failure.outdated(refusal?.url.flatMap(URL.init(string:)))
        }
        if status == 403, (try? JSONDecoder().decode(Refusal.self, from: data))?.code == "EMAIL_NOT_VERIFIED" {
            throw Failure.unconfirmed
        }
        guard let status, (200..<300).contains(status) else { throw Failure.rejected }
        return data
    }

    static func feed(filter: FeedFilter = .forYou, cursor: String? = nil, context: Bool = false, leaderboard: Bool = false, profile: String? = nil, archive: String? = nil, home: Bool = false, stories: Bool = false) async throws -> Feed {
        var query = [URLQueryItem(name: "today", value: day())]
        query.append(.init(name: "filter", value: filter.rawValue))
        if let cursor { query.append(.init(name: "cursor", value: cursor)) }
        if leaderboard { query.append(.init(name: "leaderboard", value: "1")) }
        if home { query += [.init(name: "home", value: "1"), .init(name: "upcoming", value: "1")] }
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

@MainActor @Observable
final class FeedTabs {
    typealias Loader = (FeedFilter, String?) async throws -> Feed
    private let load: Loader
    private(set) var selected = FeedFilter.forYou
    private(set) var pages: [FeedFilter: Feed] = [:]
    private(set) var failures: Set<FeedFilter> = []
    private(set) var requests: [FeedFilter: Task<Void, Never>] = [:]
    private var firstPageIDs: [FeedFilter: Set<String>] = [:]
    private let now: () -> Date
    private var updated: [FeedFilter: Date] = [:]

    init(now: @escaping () -> Date = Date.init, load: @escaping Loader = { try await API.feed(filter: $0, cursor: $1, home: true) }) {
        self.now = now
        self.load = load
    }

    func reset() {
        for task in requests.values { task.cancel() }
        requests = [:]
        pages = [:]
        updated = [:]
        firstPageIDs = [:]
        failures = []
        selected = .forYou
    }

    func seed(_ page: Feed, for key: FeedFilter) {
        if let previous = pages.values.first,
           previous.account != page.account || previous.challenge?.id != page.challenge?.id {
            reset()
            selected = key
        }
        requests.removeValue(forKey: key)?.cancel()
        storeFirstPage(page, for: key)
        failures.remove(key)
        guard page.challenge != nil else { return }
        for other in FeedFilter.allCases where other != key {
            request(other, context: page)
        }
    }

    private func storeFirstPage(_ page: Feed, for key: FeedFilter) {
        var refreshed = page
        let ids = Set((page.posts ?? []).map(\.id))
        // Keep the paginated tail when the refreshed first page still overlaps it.
        if let prior = pages[key], let oldIDs = firstPageIDs[key],
           let posts = prior.posts, posts.count > oldIDs.count,
           page.cursor != nil, !ids.isDisjoint(with: oldIDs),
           let boundary = posts.lastIndex(where: { ids.contains($0.id) }) {
            refreshed.posts = (page.posts ?? []) + posts.dropFirst(boundary + 1)
            refreshed.cursor = prior.cursor
        }
        pages[key] = refreshed
        firstPageIDs[key] = ids
        updated[key] = now()
    }

    func reloadFollowing(context: Feed) {
        guard context.challenge != nil else { return }
        requests.removeValue(forKey: .following)?.cancel()
        updated[.following] = nil
        pages[.following] = nil
        request(.following, context: context)
    }

    func select(_ key: FeedFilter, context: Feed) {
        selected = key
        request(key, context: context)
    }

    func request(_ key: FeedFilter, context: Feed, cursor: String? = nil) {
        guard requests[key] == nil else { return }
        if cursor == nil, let date = updated[key], now().timeIntervalSince(date) < 60,
           !failures.contains(key) { return }
        failures.remove(key)
        requests[key] = Task {
            defer { if !Task.isCancelled { requests[key] = nil } }
            do {
                var result = try await load(key, cursor)
                guard !Task.isCancelled else { return }
                guard result.account == context.account, result.challenge?.id == context.challenge?.id else {
                    failures.insert(key)
                    return
                }
                if cursor != nil {
                    result.posts = (pages[key]?.posts ?? []) + (result.posts ?? [])
                } else {
                    storeFirstPage(result, for: key)
                    return
                }
                pages[key] = result
            } catch {
                if !Task.isCancelled { failures.insert(key) }
            }
        }
    }
}
