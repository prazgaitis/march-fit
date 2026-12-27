import Foundation

/// Decides when Apple Health needs reading, because iOS counts every read and shows members the total.
struct HealthCheck {
    /// Health reports new workouts itself, so this only covers a missed report.
    static let interval: TimeInterval = 6 * 3600

    private var due = true
    private var target: String?
    private var last: Date?

    /// Health reported a change, or the last check didn't finish.
    mutating func needsReading() { due = true }

    func isDue(for target: String, now: Date = Date()) -> Bool {
        guard !due, target == self.target, let last else { return true }
        return now.timeIntervalSince(last) >= Self.interval
    }

    /// Call before reading, so a change reported during the read still leads to another one.
    mutating func start(for target: String, now: Date = Date()) {
        due = false
        self.target = target
        last = now
    }
}
