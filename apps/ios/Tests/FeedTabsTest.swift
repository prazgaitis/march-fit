// swiftc MarchFit/API.swift Tests/FeedTabsTest.swift -o /tmp/feed-tabs && /tmp/feed-tabs
import Foundation

@main struct FeedTabsTest {
    static func page(_ id: String, account: String = "me") -> Feed {
        let json = """
        {"account":"\(account)","cursor":"next","strava":false,"challenge":{"id":"march","name":"March","start":"2026-03-01","end":"2026-03-31"},
         "posts":[{"id":"\(id)","author":"Test","sport":"Run","day":"2026-03-01","points":1}]}
        """
        return try! JSONDecoder().decode(Feed.self, from: Data(json.utf8))
    }

    @MainActor static func main() async {
        var calls = 0
        var now = Date()
        let tabs = FeedTabs(now: { now }) { filter, cursor in
            calls += 1
            try? await Task.sleep(for: .milliseconds(filter == .all ? 50 : 5))
            return page(cursor ?? filter.rawValue)
        }
        let first = page("ranked")
        tabs.seed(first, for: .forYou)
        for key in [FeedFilter.all, .following, .all, .following] {
            tabs.select(key, context: first)
            precondition(tabs.selected == key)
        }
        for task in tabs.requests.values { await task.value }
        precondition(calls == 2 && tabs.selected == .following)
        precondition(tabs.pages[.all]?.posts?.first?.id == "all")
        tabs.select(.all, context: first)
        precondition(tabs.requests.isEmpty)
        tabs.request(.all, context: first, cursor: "older")
        await tabs.requests[.all]?.value
        precondition(tabs.pages[.all]?.posts?.count == 2)
        now.addTimeInterval(61)
        tabs.select(.all, context: first)
        precondition(tabs.requests[.all] != nil && tabs.pages[.all]?.posts?.count == 2)
        await tabs.requests[.all]?.value
        precondition(tabs.pages[.all]?.posts?.last?.id == "older")
        tabs.request(.all, context: first, cursor: "late")
        let late = tabs.requests[.all]
        tabs.reset()
        await late?.value
        precondition(tabs.pages.isEmpty && tabs.requests.isEmpty)
        print("Feed tab checks passed")
    }
}
