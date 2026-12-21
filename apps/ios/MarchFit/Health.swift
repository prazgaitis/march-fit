import HealthKit
import SwiftUI

@MainActor
final class Health: ObservableObject {
    private let store = HKHealthStore()
    private let type = HKObjectType.workoutType()
    private var syncing = false
    private var pending: Feed?
    private var observer: HKObserverQuery?
    @Published private(set) var account = UserDefaults.standard.string(forKey: "syncAccount")
    @Published private(set) var dualImport = UserDefaults.standard.bool(forKey: "dualImport")
    @Published var message = ""

    init() {
        if account != nil && HKHealthStore.isHealthDataAvailable() { observe() }
    }

    func enable(for user: String, alongsideStrava: Bool) async {
        guard HKHealthStore.isHealthDataAvailable() else {
            message = "Apple Health is unavailable on this device."
            return
        }
        do {
            try await store.requestAuthorization(toShare: [], read: [type])
            UserDefaults.standard.set(API.day(), forKey: "healthEnabledDay")
            dualImport = alongsideStrava
            UserDefaults.standard.set(dualImport, forKey: "dualImport")
            account = user
            UserDefaults.standard.set(user, forKey: "syncAccount")
            observe()
            try await store.enableBackgroundDelivery(for: type, frequency: .immediate)
        } catch {
            message = "Check Health permissions. Background sync could not be enabled."
        }
    }

    func disable() {
        dualImport = false
        UserDefaults.standard.removeObject(forKey: "dualImport")
        account = nil
        message = ""
        UserDefaults.standard.removeObject(forKey: "syncAccount")
        if let observer { store.stop(observer) }
        observer = nil
        store.disableBackgroundDelivery(for: type) { _, _ in }
    }

    private func observe() {
        guard observer == nil else { return }
        let query = HKObserverQuery(sampleType: type, predicate: nil) { [weak self] _, done, error in
            Task { @MainActor in
                defer { done() }
                guard error == nil, let self, let feed = try? await API.feed(context: true) else { return }
                await self.sync(feed)
            }
        }
        observer = query
        store.execute(query)
    }

    private func sport(_ workout: HKWorkout) -> String? {
        switch workout.workoutActivityType {
        case .running: return "Run"
        case .walking: return "Walk"
        case .cycling: return "Ride"
        case .swimming: return "Swim"
        case .hiking: return "Hike"
        case .traditionalStrengthTraining, .functionalStrengthTraining: return "WeightTraining"
        case .yoga: return "Yoga"
        case .rowing: return "Rowing"
        case .elliptical: return "Elliptical"
        default: return nil
        }
    }

    @discardableResult
    func sync(_ feed: Feed) async -> Bool {
        guard feed.account == account, !feed.strava || dualImport else { return false }
        if syncing {
            pending = feed
            return false
        }
        syncing = true
        defer { syncing = false }
        var imported = await syncChallenges(feed)
        while let next = pending {
            pending = nil
            imported = await syncChallenges(next) || imported
        }
        return imported
    }

    private func syncChallenges(_ feed: Feed) async -> Bool {
        message = "Checking Apple Health…"
        var imported = false
        if let ended = feed.recentChallenge,
           let enabledDay = UserDefaults.standard.string(forKey: "healthEnabledDay"), enabledDay <= ended.end {
            imported = await sync(feed, challenge: ended)
        }
        if let current = feed.challenge {
            imported = await sync(feed, challenge: current) || imported
        }
        if message == "Checking Apple Health…" { message = "Health sync complete." }
        return imported
    }

    private func sync(_ feed: Feed, challenge: Feed.Challenge) async -> Bool {
        guard feed.account == account,
              let start = ISO8601DateFormatter().date(from: challenge.start + "T00:00:00Z") else { return false }
        let range = HKQuery.predicateForSamples(withStart: start.addingTimeInterval(-86400), end: nil)
        let key = "anchor.\(feed.account).\(challenge.id).\(challenge.start).\(challenge.end)"
        var imported = false
        var failed = false
        do {
            let anchor = UserDefaults.standard.data(forKey: key).flatMap {
                try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: $0)
            }
            let query = HKAnchoredObjectQueryDescriptor(predicates: [.workout(range)], anchor: anchor)
            let changes = try await query.result(for: store)
            let workouts = changes.addedSamples
            for workout in workouts {
                guard feed.account == account else { return imported }
                let id = workout.uuid.uuidString
                guard let sport = sport(workout), workout.duration > 0,
                      !workout.sourceRevision.source.bundleIdentifier.lowercased().contains("strava") else { continue }
                let zone = (workout.metadata?[HKMetadataKeyTimeZone] as? String).flatMap(TimeZone.init(identifier:))
                let day = API.day(workout.startDate, zone: zone ?? .current)
                guard day >= challenge.start, day <= challenge.end else { continue }
                guard day <= API.day() else { failed = true; continue }
                var calendar = Calendar(identifier: .gregorian)
                calendar.timeZone = zone ?? .current
                let time = calendar.dateComponents([.hour, .minute], from: workout.startDate)
                guard let hour = time.hour, let minute = time.minute else { continue }
                var body: [String: Any] = ["localTime": String(format: "%02d:%02d", hour, minute),
                    "account": feed.account, "challengeId": challenge.id,
                    "today": API.day(), "uuid": id, "day": day, "sport": sport, "seconds": workout.duration]
                if feed.strava && dualImport { body["dualImport"] = true }
                body["meters"] = workout.totalDistance?.doubleValue(for: .meter())
                do {
                    let data = try await API.request("api/ios", body: body)
                    let result = try JSONDecoder().decode([String:String].self, from: data)["result"]
                    switch result {
                    case "imported": imported = true
                    case "duplicate", "unsupported": break
                    default: failed = true
                    }
                } catch { failed = true }
            }
            guard feed.account == account else { return imported }
            // Replay partial batches safely using the server's workout UUID check.
            if failed {
                message = "Some workouts failed. Pull to retry."
            } else if anchor == nil && workouts.isEmpty {
                message = "No workouts visible. Check Apple Health permissions."
            } else {
                let data = try NSKeyedArchiver.archivedData(withRootObject: changes.newAnchor, requiringSecureCoding: true)
                UserDefaults.standard.set(data, forKey: key)
            }
        } catch { message = "Unlock your phone and pull to retry Health sync." }
        return imported
    }
}
