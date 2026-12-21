import SwiftUI
import PhotosUI

struct WorkoutDetail: View {
    struct Detail: Decodable {
        struct Metric: Decodable { let key: String; let value: Double }
        struct Bonus: Decodable { let description: String; let bonusPoints: Double }
        let author: Person
        let sport, day: String
        let notes, source: String?
        let points: Double
        let photos: [URL]
        let metrics: [Metric]
        let bonuses: [Bonus]
        let owner: Bool
    }
    let api: SocialAPI
    let id: String
    @State private var detail: Detail?
    @State private var failed = false
    @State private var reason = ""
    @State private var sent = false
    @State private var busy = false

    var body: some View {
        List {
            if let detail {
                Section {
                    Label(detail.author.title, systemImage: "person")
                    Text(detail.sport).font(.title2.bold())
                    Text(detail.day + " · " + (detail.source ?? "manual").replacingOccurrences(of: "_", with: " ").capitalized)
                        .foregroundStyle(.secondary)
                    if let notes = detail.notes { Text(notes) }
                    ForEach(detail.photos.indices, id: \.self) { index in
                        AsyncImage(url: detail.photos[index]) { phase in
                            if let image = phase.image { image.resizable().scaledToFit() }
                            else if phase.error != nil { Text("Photo unavailable") }
                            else { ProgressView() }
                        }
                    }
                }
                Section("Score") {
                    ForEach(detail.metrics, id: \.key) { metric in
                        LabeledContent(metric.key.replacingOccurrences(of: "_", with: " ").capitalized,
                                       value: metric.value.formatted(.number.precision(.fractionLength(0...2))))
                    }
                    if !detail.bonuses.isEmpty {
                        LabeledContent("Before bonuses", value: (detail.points - detail.bonuses.reduce(0) { $0 + $1.bonusPoints }).formatted())
                    }
                    ForEach(detail.bonuses.indices, id: \.self) { index in
                        let bonus = detail.bonuses[index]
                        LabeledContent(bonus.description, value: bonus.bonusPoints.formatted())
                    }
                    LabeledContent("Total points", value: detail.points.formatted()).bold()
                }
                if !detail.owner {
                    Section("Flag for review") {
                        if sent { Label("Sent for review", systemImage: "checkmark.circle") }
                        else {
                            TextField("What looks incorrect?", text: $reason, axis: .vertical)
                            Button("Submit flag", role: .destructive) { Task { await submit() } }
                                .disabled(busy || reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        }
                    }
                }
            } else if !failed { ProgressView() }
            if failed {
                if detail == nil { Button("Activity unavailable. Retry") { Task { await load() } } }
                else { Text("Couldn’t flag this activity. Please try again.") }
            }
        }.navigationTitle("Activity").navigationBarTitleDisplayMode(.inline).task { await load() }
    }
    func load() async {
        failed = false
        do { detail = try await api.call("detail", ["activityId": id]) } catch { failed = true }
    }
    func submit() async {
        busy = true
        failed = false
        defer { busy = false }
        do {
            try await api.send("flag", ["activityId": id, "text": reason])
            sent = true
        } catch { failed = true }
    }
}

struct WorkoutComposer: View {
    struct Sport: Decodable, Identifiable { let id, name: String; let unit: String? }
    struct Options: Decodable { let options: [Sport] }
    struct Upload: Decodable { let uploadUrl: URL; let id: String }
    let challenge: Feed.Challenge
    let account: String
    let story: Bool
    let saved: () -> Void
    @Environment(\.dismiss) var dismiss
    @State private var day = Date()
    @State private var options = [Sport]()
    @State private var sportID = ""
    @State private var amount: Double?
    @State private var notes = ""
    @State private var photo: PhotosPickerItem?
    @State private var tagging = false
    @State private var people = [Person]()
    @State private var busy = false
    @State private var error = ""
    var api: SocialAPI { SocialAPI(challenge: challenge.id) }
    var sport: Sport? { options.first { $0.id == sportID } }

    var body: some View {
        NavigationStack {
            Form {
                Section("Workout") {
                    DatePicker("Day", selection: $day, in: ...Date(), displayedComponents: .date)
                    Picker("Activity", selection: $sportID) {
                        Text("Choose").tag("")
                        ForEach(options) { Text($0.name).tag($0.id) }
                    }.onChange(of: sportID) { amount = nil }
                    if let unit = sport?.unit {
                        TextField(unit.capitalized, value: $amount, format: .number)
                            .keyboardType(.decimalPad)
                            .accessibilityLabel(unit)
                        Text(unit.replacingOccurrences(of: "_", with: " ")).foregroundStyle(.secondary)
                    }
                    TextField("How did it go?", text: $notes, axis: .vertical).lineLimit(2...5)
                }
                Section {
                    PhotosPicker(selection: $photo, matching: .images) {
                        Label(photo == nil ? "Add photo" : "Change photo", systemImage: "photo")
                    }
                    if photo != nil { Button("Remove photo", role: .destructive) { photo = nil } }
                    Button("Tag a member", systemImage: "person.badge.plus") { tagging = true }.disabled(people.count >= 10)
                    ForEach(people) { person in
                        Button("@\(person.username)  ×") { people.removeAll { $0.id == person.id } }
                    }
                } footer: { Text("This workout earns points and appears in the challenge feed. A photo also creates a story.") }
                if !error.isEmpty { Text(error).foregroundStyle(.red) }
                if busy { ProgressView("Posting…") }
            }.navigationTitle(story ? "New story" : "Log workout")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Post") { Task { await post() } }
                            .disabled(sport == nil || (sport?.unit != nil && (amount ?? 0) <= 0) || (story && photo == nil) || notes.count > 2000)
                    }
                }.disabled(busy).interactiveDismissDisabled(busy)
                .sheet(isPresented: $tagging) {
                    PeopleSheet(api: api, pick: { person in
                        if person.id != account && !people.contains(where: { $0.id == person.id }) { people.append(person) }
                    })
                }
                .task(id: API.day(day)) {
                    options = []; sportID = ""; error = ""
                    guard API.day(day) >= challenge.start else { error = "Choose a date during this challenge."; return }
                    do {
                        let result: Options = try await api.call("types", ["day": API.day(day)])
                        if !Task.isCancelled { options = result.options }
                    } catch { if !Task.isCancelled { self.error = "Couldn’t load activities. Try another day." } }
                }
        }
    }

    func post() async {
        guard !busy, let sport else { return }
        busy = true
        defer { busy = false }
        do {
            var body: [String: Any] = ["typeId": sport.id, "day": API.day(day), "tags": people.map(\.id)]
            body["value"] = amount
            if !notes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { body["notes"] = notes }
            if let photo { body["photo"] = try await upload(photo) }
            try await api.send("log", body)
            dismiss()
            saved()
        } catch { self.error = "Couldn’t confirm the post. Check the feed before trying again." }
    }

    func upload(_ item: PhotosPickerItem) async throws -> String {
        guard let data = try await item.loadTransferable(type: Data.self),
              let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: 0.8),
              jpeg.count < 10_000_000 else { throw API.Failure.rejected }
        let ticket: Upload = try await api.call("upload")
        let boundary = UUID().uuidString
        var request = URLRequest(url: ticket.uploadUrl)
        request.httpMethod = "POST"
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        var body = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"workout.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".utf8)
        body.append(jpeg)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        let (_, response) = try await URLSession.shared.upload(for: request, from: body)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { throw API.Failure.rejected }
        return ticket.id
    }
}
