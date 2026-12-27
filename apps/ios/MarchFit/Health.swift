import HealthKit
import SwiftUI

@MainActor
final class Health: ObservableObject {
    private let store = HKHealthStore()
    private let type = HKObjectType.workoutType()
    private let heartRate = HKQuantityType(.heartRate)
    private var syncing = false
    private var pending: Feed?
    private var check = HealthCheck()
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
            try await store.requestAuthorization(toShare: [], read: [type, heartRate])
            UserDefaults.standard.set(API.day(), forKey: "healthEnabledDay")
            dualImport = alongsideStrava
            UserDefaults.standard.set(dualImport, forKey: "dualImport")
            account = user
            check.needsReading()
            UserDefaults.standard.set(user, forKey: "syncAccount")
            observe()
            try await store.enableBackgroundDelivery(for: type, frequency: .immediate)
        } catch {
            message = "Couldn’t connect Apple Health: \(error.localizedDescription)"
        }
    }

    /// Members who connected before heart rate was used are asked once. Later calls show nothing.
    func allowHeartRate() async {
        guard account != nil, HKHealthStore.isHealthDataAvailable() else { return }
        try? await store.requestAuthorization(toShare: [], read: [type, heartRate])
    }

    /// The whole workout's average, in beats per minute.
    private func averageHeartRate(_ workout: HKWorkout) async -> Double? {
        let bpm = HKUnit.count().unitDivided(by: .minute())
        if let average = workout.statistics(for: heartRate)?.averageQuantity() { return average.doubleValue(for: bpm) }
        // Some apps save workouts without attaching the heart rate recorded during them.
        let during = HKQuery.predicateForSamples(withStart: workout.startDate, end: workout.endDate)
        let result = try? await HKStatisticsQueryDescriptor(
            predicate: .quantitySample(type: heartRate, predicate: during), options: .discreteAverage
        ).result(for: store)
        return result?.averageQuantity()?.doubleValue(for: bpm)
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
                guard error == nil, let self else { return }
                self.check.needsReading()
                guard let feed = try? await API.feed(context: true) else { return }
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
        case .highIntensityIntervalTraining: return "HighIntensityIntervalTraining"
        case .crossTraining, .mixedCardio: return "Workout"
        case .stairClimbing, .stairs, .stepTraining: return "StairStepper"
        case .coreTraining: return "CoreTraining"
        case .pilates: return "Pilates"
        default: return nil
        }
    }

    /// Reads Apple Health only when something could have changed, unless the member asks with `force`.
    @discardableResult
    func sync(_ feed: Feed, force: Bool = false) async -> Bool {
        guard feed.account == account, !feed.strava || dualImport else { return false }
        if force { check.needsReading() }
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
        var ended = feed.recentChallenge
        if let end = ended?.end {
            let enabledDay = UserDefaults.standard.string(forKey: "healthEnabledDay")
            if enabledDay == nil || enabledDay! > end { ended = nil }
        }
        let challenges = [ended, feed.challenge].compactMap { $0 }
        guard !challenges.isEmpty else {
            message = "No active challenge to sync with."
            return false
        }
        let target = ([feed.account] + challenges.map { "\($0.id) \($0.start) \($0.end)" }).joined(separator: "|")
        guard check.isDue(for: target) else { return false }
        check.start(for: target)
        message = "Checking Apple Health…"

        // One read covers both challenges.
        let workouts: [HKWorkout]
        do {
            workouts = try await readWorkouts(since: challenges.map(\.start).min() ?? API.day())
        } catch {
            check.needsReading()
            guard feed.account == account else { return false }
            if let error = error as? HKError, error.code == .errorDatabaseInaccessible {
                message = "Apple Health can’t be read while your phone is locked. Unlock it and sync again."
            } else {
                message = "Couldn’t read Apple Health: \(error.localizedDescription)"
            }
            return false
        }
        var imported = false
        for challenge in challenges {
            guard let result = await send(workouts, feed: feed, challenge: challenge) else {
                check.needsReading()
                return imported
            }
            imported = result.imported || imported
            if result.tally.failed > 0 { check.needsReading() }
            // The current challenge comes last, and its result matters more.
            message = result.tally.summary
        }
        return imported
    }

    private func readWorkouts(since day: String) async throws -> [HKWorkout] {
        // Look back a month as well: Health never says whether reading is allowed, but seeing older workouts proves it is.
        let month = Date().addingTimeInterval(-30 * 86400)
        let start = ISO8601DateFormatter().date(from: day + "T00:00:00Z")?.addingTimeInterval(-86400)
        return try await HKSampleQueryDescriptor(
            predicates: [.workout(HKQuery.predicateForSamples(withStart: min(start ?? month, month), end: nil))],
            sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)]
        ).result(for: store)
    }

    /// Returns nothing if the member signed out or switched accounts.
    private func send(_ workouts: [HKWorkout], feed: Feed, challenge: Feed.Challenge) async -> (imported: Bool, tally: HealthTally)? {
        guard feed.account == account else { return nil }
        // Workouts the server has already accepted. It also checks IDs, so losing this list is harmless.
        let key = "healthSent.\(feed.account).\(challenge.id)"
        var sent = Set(UserDefaults.standard.stringArray(forKey: key) ?? [])
        var imported = false
        var tally = HealthTally(since: challenge.start)
        for workout in workouts {
            guard feed.account == account else { return nil }
            let zone = (workout.metadata?[HKMetadataKeyTimeZone] as? String).flatMap(TimeZone.init(identifier:)) ?? .current
            let day = API.day(workout.startDate, zone: zone)
            guard day >= challenge.start, day <= challenge.end, day <= API.day() else {
                if day < challenge.start && tally.older == nil { tally.older = (name(workout), day) }
                continue
            }
            let id = workout.uuid.uuidString
            if sent.contains(id) { tally.synced += 1; continue }
            if workout.sourceRevision.source.bundleIdentifier.lowercased().contains("strava") { tally.strava += 1; continue }
            guard let sport = sport(workout), workout.duration > 0 else { tally.unsupported.append(name(workout)); continue }
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = zone
            let time = calendar.dateComponents([.hour, .minute], from: workout.startDate)
            var body: [String: Any] = ["localTime": String(format: "%02d:%02d", time.hour ?? 0, time.minute ?? 0),
                "account": feed.account, "challengeId": challenge.id,
                "today": API.day(), "uuid": id, "day": day, "sport": sport, "seconds": workout.duration]
            if feed.strava && dualImport { body["dualImport"] = true }
            body["meters"] = workout.totalDistance?.doubleValue(for: .meter())
            body["averageHeartRate"] = await averageHeartRate(workout)
            do {
                let data = try await API.request("api/ios", body: body)
                switch try JSONDecoder().decode([String: String].self, from: data)["result"] {
                case "imported":
                    imported = true
                    fallthrough
                case "duplicate":
                    tally.synced += 1
                    sent.insert(id)
                    UserDefaults.standard.set(Array(sent), forKey: key)
                case "unsupported": tally.unsupported.append(name(workout))
                default: tally.failed += 1
                }
            } catch { tally.failed += 1 }
        }
        guard feed.account == account else { return nil }
        return (imported, tally)
    }

    private func name(_ workout: HKWorkout) -> String {
        switch workout.workoutActivityType {
        case .running: "Running"
        case .walking: "Walking"
        case .cycling: "Cycling"
        case .swimming: "Swimming"
        case .hiking: "Hiking"
        case .traditionalStrengthTraining, .functionalStrengthTraining: "Strength training"
        case .yoga: "Yoga"
        case .rowing: "Rowing"
        case .elliptical: "Elliptical"
        case .highIntensityIntervalTraining: "HIIT"
        case .coreTraining: "Core training"
        case .crossTraining: "Cross training"
        case .mixedCardio: "Mixed cardio"
        case .stairClimbing, .stairs, .stepTraining: "Stairs"
        case .pilates: "Pilates"
        case .cardioDance, .socialDance: "Dance"
        case .tennis: "Tennis"
        case .pickleball: "Pickleball"
        case .basketball: "Basketball"
        case .soccer: "Soccer"
        case .golf: "Golf"
        case .climbing: "Climbing"
        case .cooldown: "Cooldown"
        default: "Other"
        }
    }
}

/// What one sync found, in words the member can act on.
struct HealthTally {
    let since: String
    var synced = 0
    var strava = 0
    var failed = 0
    var unsupported: [String] = []
    var older: (name: String, day: String)?

    var summary: String {
        let total = synced + strava + failed + unsupported.count
        let start = ChallengeEventsFormat.day(since)
        guard total > 0 else {
            if let older { return "No workouts since \(start). The last one was \(older.name.lowercased()) on \(ChallengeEventsFormat.day(older.day))." }
            return "March Fit can’t see any workouts from the last month. In the Health app, tap your picture, then Apps, then March Fit, and turn on Workouts."
        }
        var parts: [String] = []
        if synced > 0 { parts.append("\(synced) synced") }
        if strava > 0 { parts.append("\(strava) left to Strava") }
        if !unsupported.isEmpty {
            parts.append("\(unsupported.count) not supported (\(Set(unsupported).sorted().joined(separator: ", ")))")
        }
        if failed > 0 { parts.append("\(failed) couldn’t be sent. Try Sync now") }
        return "\(total) workout\(total == 1 ? "" : "s") since \(start): \(parts.joined(separator: ", "))."
    }
}
