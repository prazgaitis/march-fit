import MapKit
import SwiftUI

/// A workout opened from a feed. Its own type, so it can't be mistaken for a member's ID.
struct ActivityLink: Hashable { let id: String }

/// "Today at 9:12 AM · Strava". The day is the workout's own calendar date.
func activityWhen(day: String, time: String?, source: String?, today: Date = Date()) -> String {
    let label: String
    if day == API.day(today) {
        label = "Today"
    } else if let before = Calendar.current.date(byAdding: .day, value: -1, to: today), day == API.day(before) {
        label = "Yesterday"
    } else if let date = try? Date(day, strategy: .iso8601.year().month().day()) {
        // Read the date back in the zone it was parsed in.
        var style = Date.FormatStyle.dateTime.month(.abbreviated).day().year()
        style.timeZone = .gmt
        label = date.formatted(style)
    } else {
        label = day
    }
    var text = label
    let clock = (time ?? "").split(separator: ":").compactMap { Int($0) }
    if clock.count == 2, let date = Calendar.current.date(bySettingHour: clock[0], minute: clock[1], second: 0, of: today) {
        text += " at " + date.formatted(date: .omitted, time: .shortened)
    }
    switch source {
    case "strava": return text + " · Strava"
    case "apple_health": return text + " · Apple Health"
    default: return text
    }
}

struct ActivityAuthor: View {
    let name: String
    let avatar: URL?
    let when: String

    var body: some View {
        HStack(spacing: 11) {
            MemberAvatar(name: name, url: avatar, size: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.subheadline.weight(.semibold))
                Text(when).font(.caption).foregroundStyle(Color.marchMuted)
            }.lineLimit(1)
        }
    }
}

struct ActivityHeading: View {
    let title: String
    let subtitle: String?
    var page = false

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(page ? .title2.bold() : .title3.bold())
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            if let subtitle { Text(subtitle).font(.subheadline).foregroundStyle(Color.marchMuted) }
        }
    }
}

/// Points sit after the first two numbers, so a feed post and its page line up.
struct ActivityStatGrid: View {
    let stats: [ActivityStat]
    let points: Double

    private var cells: [(label: String, value: String, color: Color)] {
        var cells = stats.map { (label: $0.label, value: $0.value, color: Color.marchInk) }
        cells.insert(("Points", points.formatted(.number.precision(.fractionLength(0...2))), points < 0 ? .red : .marchBonus),
                     at: min(2, cells.count))
        return cells
    }

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10, alignment: .topLeading), count: 3),
                  alignment: .leading, spacing: 14) {
            ForEach(cells, id: \.label) { cell in
                VStack(alignment: .leading, spacing: 1) {
                    Text(cell.label).font(.caption).foregroundStyle(Color.marchMuted)
                    Text(cell.value).font(.system(size: 19, weight: .semibold)).monospacedDigit().foregroundStyle(cell.color)
                }.lineLimit(1).minimumScaleFactor(0.7).accessibilityElement(children: .combine)
            }
        }
    }
}

struct PointsLine: Decodable { let label: String; let points: Double }

struct PointsBreakdown: View {
    let lines: [PointsLine]
    let total: Double

    private func amount(_ value: Double) -> String { value.formatted(.number.precision(.fractionLength(0...2))) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Points").font(.headline)
            ForEach(lines.indices, id: \.self) { index in
                LabeledContent(lines[index].label, value: amount(lines[index].points)).foregroundStyle(Color.marchMuted)
            }
            Divider()
            LabeledContent("Total") { Text(amount(total)).foregroundStyle(Color.marchBonus) }.bold()
        }.font(.subheadline).monospacedDigit()
    }
}

/// The server sends a route only to the person who recorded it.
struct RouteMap: View {
    let route: [[Double]]

    private var line: [CLLocationCoordinate2D] {
        route.compactMap { $0.count == 2 ? CLLocationCoordinate2D(latitude: $0[0], longitude: $0[1]) : nil }
    }

    var body: some View {
        let line = line
        if line.count > 1 {
            VStack(alignment: .leading, spacing: 8) {
                Map(interactionModes: []) {
                    MapPolyline(coordinates: line)
                        .stroke(Color.marchLink, style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round))
                    Annotation("Start", coordinate: line[0]) { dot(.white) }.annotationTitles(.hidden)
                    Annotation("Finish", coordinate: line[line.count - 1]) { dot(.marchLink) }.annotationTitles(.hidden)
                }
                .frame(height: 240)
                .accessibilityElement().accessibilityLabel("Map of your route")
                Text("Only you can see your route").font(.caption).foregroundStyle(Color.marchMuted).padding(.horizontal, 16)
            }
        }
    }

    private func dot(_ color: Color) -> some View {
        Circle().fill(color).frame(width: 12, height: 12).overlay(Circle().stroke(Color(red: 0.08, green: 0.1, blue: 0.16), lineWidth: 2))
    }
}

/// Counts, then like, comment, repost and share in equal columns.
struct ActivityActions: View {
    @EnvironmentObject private var social: Social
    let id, challenge: String
    let likes, comments: Int
    let liked: Bool
    let reposts: Int
    let reposted: Bool
    @Binding var thread: Bool
    @State private var likers = false

    private var link: URL { API.site.appending(path: "challenges/\(challenge)/activities/\(id)") }

    private func column(_ icon: String, _ label: String, on: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) { symbol(icon, on: on) }.accessibilityLabel(label)
    }

    private func symbol(_ icon: String, on: Bool = false) -> some View {
        Image(systemName: icon).font(.system(size: 20))
            .foregroundStyle(on ? Color.marchLink : .marchMuted)
            .frame(maxWidth: .infinity, minHeight: 48).contentShape(Rectangle())
    }

    var body: some View {
        let reaction = social.reactions[id] ?? .init(liked: liked, count: likes)
        let repost = social.reposts[id] ?? .init(liked: reposted, count: reposts)
        let count = social.counts[id] ?? comments
        VStack(spacing: 0) {
            if reaction.count > 0 || count > 0 {
                HStack {
                    if reaction.count > 0 {
                        Button("\(reaction.count) \(reaction.count == 1 ? "like" : "likes")") { likers = true }
                    }
                    Spacer()
                    if count > 0 {
                        Button("\(count) \(count == 1 ? "comment" : "comments")") { thread = true }
                    }
                }.font(.footnote).foregroundStyle(Color.marchMuted).padding(.horizontal, 16).frame(minHeight: 40)
            }
            Divider()
            HStack(spacing: 0) {
                column(reaction.liked ? "heart.fill" : "heart", reaction.liked ? "Unlike" : "Like", on: reaction.liked) {
                    social.like(id, challenge: challenge, current: reaction)
                }
                .symbolEffect(.bounce, value: reaction.liked)
                .sensoryFeedback(.impact(weight: .light), trigger: reaction.liked)
                column("bubble.right", "Comments") { thread = true }
                column("arrow.2.squarepath", repost.liked ? "Undo repost" : "Repost", on: repost.liked) {
                    social.repost(id, challenge: challenge, current: repost)
                }
                ShareLink(item: link) { symbol("square.and.arrow.up") }.accessibilityLabel("Share")
            }
        }
        .buttonStyle(.plain)
        // Sheets inherit the row's colour.
        .sheet(isPresented: $likers) { PeopleSheet(api: SocialAPI(challenge: challenge), activity: id).foregroundStyle(Color.marchInk) }
        .sheet(isPresented: $thread) { Comments(api: SocialAPI(challenge: challenge), activity: id, count: count).foregroundStyle(Color.marchInk) }
    }
}

#if DEBUG
private struct ActivityPreview: View {
    let title: String
    var subtitle: String?
    var stats: [ActivityStat] = []
    var points = 37.58
    var lines: [PointsLine] = []
    var route: [[Double]] = []

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ActivityAuthor(name: "Maya Chen", avatar: nil, when: "Today at 9:12 AM · Strava")
                ActivityHeading(title: title, subtitle: subtitle, page: true)
                ActivityStatGrid(stats: stats, points: points)
                RouteMap(route: route)
                if !lines.isEmpty { PointsBreakdown(lines: lines, total: points) }
            }.padding(16)
        }.marchCanvas()
    }
}

private let run: [ActivityStat] = [
    .init(label: "Distance", value: "5.01 mi"), .init(label: "Time", value: "50 min"), .init(label: "Pace", value: "10:04 /mi"),
    .init(label: "Avg heart rate", value: "148 bpm"), .init(label: "Elevation", value: "85 ft"),
]

#Preview("Run with a route") {
    ActivityPreview(title: "Morning Run", subtitle: "Run", stats: run,
                    lines: [.init(label: "5.01 mi × 7.5", points: 37.58)],
                    route: [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]])
}
#Preview("Bonuses") {
    ActivityPreview(title: "Run", stats: Array(run.prefix(2)), points: 42.58,
                    lines: [.init(label: "5.01 mi × 7.5", points: 37.58), .init(label: "5 mile bonus", points: 5)])
}
#Preview("Long title") {
    ActivityPreview(title: "Easy miles with the Thursday crew before the big one on Sunday morning", subtitle: "Run", stats: run)
}
#Preview("Points only") { ActivityPreview(title: "Cold plunge", points: 10) }
#endif
