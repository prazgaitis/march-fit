// swiftc -parse-as-library MarchFit/HealthCheck.swift Tests/HealthCheckTest.swift -o /tmp/health-check-test && /tmp/health-check-test
import Foundation

@main
struct HealthCheckTest {
    static func main() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        var check = HealthCheck()
        precondition(check.isDue(for: "a", now: now), "The first check reads")
        check.start(for: "a", now: now)
        precondition(!check.isDue(for: "a", now: now.addingTimeInterval(60)), "Reopening the app doesn't read again")
        precondition(check.isDue(for: "b", now: now.addingTimeInterval(60)), "A different account or challenge reads")
        precondition(check.isDue(for: "a", now: now.addingTimeInterval(HealthCheck.interval)), "A missed report is caught later")
        check.needsReading()
        precondition(check.isDue(for: "a", now: now.addingTimeInterval(60)), "A new workout or failed check reads")
        check.start(for: "a", now: now)
        precondition(!check.isDue(for: "a", now: now), "One read answers the report")
        print("HealthCheckTest ok")
    }
}
