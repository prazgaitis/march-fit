import HealthKit
import SwiftUI

@MainActor
final class Health: ObservableObject {
    private let store = HKHealthStore()
    private let type = HKObjectType.workoutType()
    private var observer: HKObserverQuery?
    @Published private(set) var account = UserDefaults.standard.string(forKey: "syncAccount")
    @Published var message = ""

    init() {
        if account != nil && HKHealthStore.isHealthDataAvailable() { observe() }
    }

    func enable(for user: String) async {
        guard HKHealthStore.isHealthDataAvailable() else {
            message = "Apple Health is unavailable on this device."
            return
        }
        do {
            try await store.requestAuthorization(toShare: [], read: [type])
            UserDefaults.standard.set(API.day(), forKey: "healthEnabledDay")
            account = user
            UserDefaults.standard.set(user, forKey: "syncAccount")
            observe()
            try await store.enableBackgroundDelivery(for: type, frequency: .immediate)
        } catch {
            message = "Check Health permissions. Background sync could not be enabled."
        }
    }

    func disable() {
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
        guard feed.account == account, !feed.strava else { return false }
        var imported = false
        if let ended = feed.recentChallenge,
           let enabledDay = UserDefaults.standard.string(forKey: "healthEnabledDay"), enabledDay <= ended.end {
            imported = await sync(feed, challenge: ended)
        }
        if let current = feed.challenge {
            imported = await sync(feed, challenge: current) || imported
        }
        return imported
    }

    private func sync(_ feed: Feed, challenge: Feed.Challenge) async -> Bool {
        guard feed.account == account,
              let start = ISO8601DateFormatter().date(from: challenge.start + "T00:00:00Z") else { return false }
        let range = HKQuery.predicateForSamples(withStart: start.addingTimeInterval(-86400), end: Date())
        let query = HKSampleQueryDescriptor(predicates: [.workout(range)],
                                            sortDescriptors: [SortDescriptor(\.startDate)])
        let key = "synced.\(feed.account).\(challenge.id)"
        var imported = false
        var failed = false
        do {
            let workouts = try await query.result(for: store)
            for workout in workouts {
                guard feed.account == account else { return imported }
                let id = workout.uuid.uuidString
                guard !(UserDefaults.standard.stringArray(forKey: key) ?? []).contains(id),
                      let sport = sport(workout), workout.duration > 0,
                      !workout.sourceRevision.source.bundleIdentifier.lowercased().contains("strava") else { continue }
                let zone = (workout.metadata?[HKMetadataKeyTimeZone] as? String).flatMap(TimeZone.init(identifier:))
                let day = API.day(workout.startDate, zone: zone ?? .current)
                guard day >= challenge.start, day <= challenge.end, day <= API.day() else { continue }
                var calendar = Calendar(identifier: .gregorian)
                calendar.timeZone = zone ?? .current
                let time = calendar.dateComponents([.hour, .minute], from: workout.startDate)
                guard let hour = time.hour, let minute = time.minute else { continue }
                var body: [String: Any] = ["localTime": String(format: "%02d:%02d", hour, minute),
                    "account": feed.account, "challengeId": challenge.id,
                    "today": API.day(), "uuid": id, "day": day, "sport": sport, "seconds": workout.duration]
                body["meters"] = workout.totalDistance?.doubleValue(for: .meter())
                do {
                    let data = try await API.request("api/ios", body: body)
                    let result = try JSONDecoder().decode([String:String].self, from: data)["result"]
                    if result == "imported" || result == "duplicate" {
                        var ids = UserDefaults.standard.stringArray(forKey: key) ?? []
                        ids.append(id)
                        UserDefaults.standard.set(ids, forKey: key)
                        imported = true
                    }
                } catch { failed = true }
            }
            message = failed ? "Some workouts failed. Pull to retry." :
                (workouts.isEmpty ? "No workouts visible. Check Apple Health permissions." : "")
        } catch { message = "Unlock your phone and pull to retry Health sync." }
        return imported
    }
}
