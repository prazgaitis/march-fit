// swiftc MarchFit/API.swift MarchFit/ChallengeEventsModel.swift Tests/ChallengeEventsTest.swift -o /tmp/challenge-events-test && /tmp/challenge-events-test
import Foundation

@main struct ChallengeEventsTest {
    static func main() throws {
        let json = """
        {
          "challengeId": "live",
          "isArchived": false,
          "announcement": {
            "text": "**Bonus weekend** starts Friday!",
            "updatedAt": 2000,
            "dismissible": true
          },
          "games": [
            {
              "id": "g_partner",
              "type": "partner_week",
              "name": "Partner Week",
              "status": "active",
              "start": "2027-03-08",
              "end": "2027-03-15",
              "daysLeft": 3,
              "bonus": 18,
              "bonusIsPreview": true,
              "ruleSummary": "Earn 15% of your partner's points during the week.",
              "partner": {
                "person": { "id": "u_partner", "username": "alex", "name": "Alex", "avatarUrl": null },
                "partnerRank": 4,
                "partnerPoints": 120,
                "bonusPercentage": 15,
                "canPoke": true
              }
            },
            {
              "id": "g_hunt",
              "type": "hunt_week",
              "name": "Hunt Week",
              "status": "active",
              "start": "2027-03-10",
              "end": "2027-03-17",
              "daysLeft": 1,
              "bonus": 75,
              "bonusIsPreview": true,
              "ruleSummary": "Catch prey +75. Get caught -25.",
              "hunt": {
                "prey": { "id": "u_prey", "username": "sam", "name": "Sam", "avatarUrl": null },
                "hunter": { "id": "u_hunter", "username": "pat", "name": null, "avatarUrl": null },
                "caughtPrey": true,
                "wasCaught": false,
                "preyGap": -20,
                "hunterGap": 40,
                "catchBonus": 75,
                "caughtPenalty": 25,
                "userPoints": 300,
                "preyPoints": 280,
                "hunterPoints": 260
              }
            },
            {
              "id": "g_pr",
              "type": "pr_week",
              "name": "PR Week",
              "status": "completed",
              "start": "2027-03-01",
              "end": "2027-03-07",
              "daysLeft": null,
              "bonus": 100,
              "bonusIsPreview": false,
              "ruleSummary": "Beat your best day to earn +100.",
              "pr": {
                "startingPr": 50,
                "weekMax": 72.5,
                "hitPr": true,
                "progress": 100,
                "pointsToGo": 0,
                "prBonus": 100
              }
            }
          ]
        }
        """

        let response = try JSONDecoder().decode(EventsResponse.self, from: Data(json.utf8))
        precondition(response.challengeId == "live")
        precondition(!response.isArchived)
        precondition(response.announcement?.dismissible == true)
        precondition(response.games.count == 3)

        let partner = response.games[0]
        precondition(partner.type == .partnerWeek)
        precondition(partner.partner?.canPoke == true)
        precondition(ChallengeEventsFormat.summary(for: partner) == "Partner: Alex · 120 pts")
        precondition(ChallengeEventsFormat.dateRange(start: partner.start, end: partner.end) == "Mar 8 – Mar 15")
        precondition(ChallengeEventsFormat.dateRange(start: partner.start, end: partner.end, includeYear: true) == "Mar 8 – Mar 15, 2027")

        let hunt = response.games[1]
        precondition(hunt.hunt?.hunter?.title == "pat")
        precondition(ChallengeEventsFormat.summary(for: hunt) == "Caught prey")
        precondition(ChallengeEventsFormat.daysLeft(1) == "1 day left")
        precondition(ChallengeEventsFormat.daysLeft(0) == "Ends today")
        precondition(ChallengeEventsFormat.daysLeft(3) == "3 days left")

        let pr = response.games[2]
        precondition(!pr.isActive)
        precondition(ChallengeEventsFormat.signedPoints(pr.bonus) == "+100")
        precondition(ChallengeEventsFormat.signedPoints(-25) == "-25")
        precondition(ChallengeEventsFormat.signedPoints(0) == "0")
        precondition(ChallengeEventsFormat.summary(for: pr) == "New PR! 72.5 pts (beat 50)")

        // A game type added later must not break the list for people on this version.
        let newer = json.replacingOccurrences(of: "\"pr_week\"", with: "\"relay_week\"")
        let later = try JSONDecoder().decode(EventsResponse.self, from: Data(newer.utf8))
        precondition(later.games.count == 3 && later.games[2].type == .other)
        precondition(ChallengeEventsFormat.summary(for: later.games[2]) == "Beat your best day to earn +100.")

        print("ChallengeEvents model checks passed")
    }
}
