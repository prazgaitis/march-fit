import AVFoundation
import AVKit
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

extension Notification.Name {
    static let marchFitWorkoutChanged = Notification.Name("fit.march.workoutChanged")
}

struct WorkoutAPI {
    let challenge: String

    func call<T: Decodable>(_ action: String, _ args: [String: Any] = [:]) async throws -> T {
        var body = args
        body["action"] = action
        body["today"] = API.day()
        body["challengeId"] = challenge
        let data = try await API.request("api/v1/workouts", body: body)
        return try JSONDecoder().decode(T.self, from: data)
    }

    struct Success: Decodable {}

    func send(_ action: String, _ args: [String: Any] = [:]) async throws {
        let _: Success = try await call(action, args)
    }
}

private enum WorkoutDate {
    static func date(from day: String, zone: TimeZone = .current) -> Date? {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = zone
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.date(from: day)
    }
}

private struct PickedMovie: Transferable {
    let url: URL

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(contentType: .movie) { movie in
            SentTransferredFile(movie.url)
        } importing: { received in
            let ext = received.file.pathExtension.isEmpty ? "mov" : received.file.pathExtension
            let copy = FileManager.default.temporaryDirectory
                .appendingPathComponent("marchfit-video-\(UUID().uuidString).\(ext)")
            try FileManager.default.copyItem(at: received.file, to: copy)
            return Self(url: copy)
        }
    }
}

private struct DraftMedia: Identifiable {
    enum Kind: String { case image, video }
    let id = UUID()
    let kind: Kind
    let preview: UIImage?
    let imageData: Data?
    let videoURL: URL?

    func cleanup() {
        if let videoURL {
            try? FileManager.default.removeItem(at: videoURL)
        }
    }
}

private enum WorkoutMediaLimit {
    static let maxItems = 10
    static let maxImageBytes = 10_000_000
    static let maxVideoBytes = 50_000_000
}

private enum WorkoutUploader {
    struct Ticket: Decodable {
        let uploadUrl: URL
        let id: String
    }

    static func loadDraft(from item: PhotosPickerItem) async throws -> DraftMedia {
        let isVideo = item.supportedContentTypes.contains { $0.conforms(to: .movie) }
        if isVideo {
            guard let movie = try await item.loadTransferable(type: PickedMovie.self) else {
                throw API.Failure.rejected
            }
            let values = try movie.url.resourceValues(forKeys: [.fileSizeKey])
            if let size = values.fileSize, size > WorkoutMediaLimit.maxVideoBytes {
                try? FileManager.default.removeItem(at: movie.url)
                throw API.Failure.rejected
            }
            let preview = await videoThumbnail(url: movie.url)
            return DraftMedia(kind: .video, preview: preview, imageData: nil, videoURL: movie.url)
        }

        guard let data = try await item.loadTransferable(type: Data.self),
              let image = UIImage(data: data)?.fitting(2048),
              let jpeg = image.jpegData(compressionQuality: 0.85),
              jpeg.count <= WorkoutMediaLimit.maxImageBytes else {
            throw API.Failure.rejected
        }
        return DraftMedia(kind: .image, preview: image, imageData: jpeg, videoURL: nil)
    }

    static func upload(_ item: DraftMedia, via api: WorkoutAPI) async throws -> String {
        let ticket: Ticket = try await api.call("upload", ["kind": item.kind.rawValue])
        let boundary = UUID().uuidString
        var request = URLRequest(url: ticket.uploadUrl)
        request.httpMethod = "POST"
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")

        switch item.kind {
        case .image:
            guard let jpeg = item.imageData else { throw API.Failure.rejected }
            var body = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"workout.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".utf8)
            body.append(jpeg)
            body.append(Data("\r\n--\(boundary)--\r\n".utf8))
            let (_, response) = try await URLSession.shared.upload(for: request, from: body)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                throw API.Failure.rejected
            }
            return ticket.id

        case .video:
            guard let videoURL = item.videoURL else { throw API.Failure.rejected }
            let ext = videoURL.pathExtension.lowercased()
            let contentType = ext == "mov" ? "video/quicktime" : ext == "webm" ? "video/webm" : "video/mp4"
            let filename = "workout.\(ext.isEmpty ? "mp4" : ext)"
            let multipartURL = FileManager.default.temporaryDirectory
                .appendingPathComponent("marchfit-upload-\(UUID().uuidString).multipart")
            defer { try? FileManager.default.removeItem(at: multipartURL) }

            FileManager.default.createFile(atPath: multipartURL.path, contents: nil)
            let writer = try FileHandle(forWritingTo: multipartURL)
            do {
                try writer.write(contentsOf: Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"\(filename)\"\r\nContent-Type: \(contentType)\r\n\r\n".utf8))
                let reader = try FileHandle(forReadingFrom: videoURL)
                defer { try? reader.close() }
                while true {
                    let chunk = try reader.read(upToCount: 1_048_576) ?? Data()
                    if chunk.isEmpty { break }
                    try writer.write(contentsOf: chunk)
                }
                try writer.write(contentsOf: Data("\r\n--\(boundary)--\r\n".utf8))
                try writer.close()
            } catch {
                try? writer.close()
                throw error
            }

            let (_, response) = try await URLSession.shared.upload(for: request, fromFile: multipartURL)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                throw API.Failure.rejected
            }
            return ticket.id
        }
    }

    private static func videoThumbnail(url: URL) async -> UIImage? {
        let asset = AVURLAsset(url: url)
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 400, height: 400)
        do {
            let cgImage = try await generator.image(at: .zero).image
            return UIImage(cgImage: cgImage)
        } catch {
            return nil
        }
    }
}

struct WorkoutVideoCard: View {
    let url: URL
    let posterURL: URL?
    @State private var playing = false
    @State private var player: AVPlayer?

    var body: some View {
        ZStack {
            if playing, let player {
                VideoPlayer(player: player)
                    .frame(height: 280)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
            } else {
                ZStack {
                    Color.black.opacity(0.85)
                    if let posterURL {
                        AsyncImage(url: posterURL) { phase in
                            if let image = phase.image {
                                image.resizable().scaledToFit()
                            } else if phase.error != nil {
                                Image(systemName: "video.slash").font(.largeTitle).foregroundStyle(.white.opacity(0.6))
                            } else {
                                ProgressView().tint(.white)
                            }
                        }
                    } else {
                        Image(systemName: "video.fill").font(.largeTitle).foregroundStyle(.white.opacity(0.6))
                    }
                    Image(systemName: "play.circle.fill")
                        .font(.system(size: 54))
                        .symbolRenderingMode(.palette)
                        .foregroundStyle(.white, .black.opacity(0.6))
                }
                .frame(height: 280)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .contentShape(Rectangle())
                .onTapGesture {
                    let avPlayer = AVPlayer(url: url)
                    player = avPlayer
                    playing = true
                    avPlayer.play()
                }
                .accessibilityAddTraits(.isButton)
                .accessibilityLabel("Play workout video")
            }
        }
        .onDisappear {
            player?.pause()
            player = nil
            playing = false
        }
    }
}

private struct WorkoutMediaGallery: View {
    let items: [WorkoutDetail.Detail.MediaItem]

    var body: some View {
        if items.count == 1, let first = items.first {
            mediaView(first)
        } else if items.count > 1 {
            MediaCarousel(items: items.map { item in
                item.kind == "video"
                    ? .init(url: item.posterUrl ?? item.url, video: item.url)
                    : .init(url: item.url, video: nil)
            })
        }
    }

    @ViewBuilder
    private func mediaView(_ item: WorkoutDetail.Detail.MediaItem) -> some View {
        if item.kind == "video" {
            WorkoutVideoCard(url: item.url, posterURL: item.posterUrl)
        } else {
            AsyncImage(url: item.url) { phase in
                if let image = phase.image {
                    image.resizable().scaledToFit()
                } else if phase.error != nil {
                    Text("Photo unavailable").foregroundStyle(Color.marchMuted)
                } else {
                    ProgressView().frame(maxWidth: .infinity, minHeight: 160)
                }
            }
        }
    }
}

/// A number with its unit at the end of the same row.
private struct AmountField: View {
    let unit: String
    @Binding var amount: Double?
    @FocusState private var focused: Bool

    var body: some View {
        let label = unit.replacingOccurrences(of: "_", with: " ")
        HStack {
            TextField("0", value: $amount, format: .number)
                .keyboardType(.decimalPad).focused($focused)
                .accessibilityLabel(label)
            Text(label).foregroundStyle(Color.marchMuted).accessibilityHidden(true)
        }
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
        .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
    }
}

struct WorkoutDetail: View {
    struct Detail: Decodable {
        struct Metric: Decodable { let key: String; let value: Double }
        struct Bonus: Decodable { let description: String; let bonusPoints: Double }
        struct MediaItem: Decodable, Identifiable, Equatable {
            let id, source, ref, kind: String
            let url: URL
            let posterUrl: URL?
        }
        let author: Person
        let sport, day: String
        let activityTypeId: String
        let unit: String?
        let challengeStart, challengeEnd: String
        let archived: Bool?
        let notes, source: String?
        let points: Double
        let media: [MediaItem]
        let metrics: [Metric]
        let bonuses: [Bonus]
        let taggedUsers: [Person]
        let owner: Bool
        let reposts: Int
        let repostedByUser: Bool
        /// Older servers leave these out.
        let likes, comments: Int?
        let likedByUser: Bool?
    }

    private struct RepostResult: Decodable {
        let reposted: Bool
        let reposts: Int
    }

    let api: SocialAPI
    let id: String
    var openThread = false
    var onChange: (() -> Void)? = nil

    @Environment(\.dismiss) private var dismiss
    @State private var detail: Detail?
    @State private var failed = false
    @State private var actionError = ""
    @State private var reason = ""
    @State private var sent = false
    @State private var busy = false
    @State private var reposting = false
    @State private var reposted = false
    @State private var repostCount = 0
    @State private var editing = false
    @State private var confirmingDelete = false
    @State private var deleting = false

    private var workoutAPI: WorkoutAPI { WorkoutAPI(challenge: api.challenge) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let detail {
                    post(detail)
                    score(detail)
                    if detail.owner { manage } else { flag }
                } else if !failed {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 40)
                }

                if !actionError.isEmpty {
                    Text(actionError).foregroundStyle(.red)
                }

                if failed {
                    if detail == nil {
                        Button("Activity unavailable. Retry") { Task { await load() } }
                            .frame(maxWidth: .infinity).padding(.top, 40)
                    } else {
                        Text("Couldn’t flag this activity. Please try again.")
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 32)
        }
        .scrollDismissesKeyboard(.immediately)
        .marchCanvas()
        .navigationTitle("Activity")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let detail, detail.owner {
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        Button("Edit workout", systemImage: "pencil") { editing = true }
                        Button("Delete workout", systemImage: "trash", role: .destructive) { confirmingDelete = true }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                    .accessibilityLabel("Workout options")
                }
            }
        }
        .alert(
            "Delete workout?",
            isPresented: $confirmingDelete
        ) {
            Button("Delete workout", role: .destructive) {
                Task { await deleteWorkout() }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This removes the workout and updates your challenge points.")
        }
        .sheet(isPresented: $editing) {
            if let detail {
                WorkoutEditor(
                    api: workoutAPI,
                    socialAPI: api,
                    activityID: id,
                    detail: detail
                ) {
                    Task {
                        await load()
                        notifyChanged()
                    }
                }
            }
        }
        .refreshable { await load() }
        .task { await load() }
    }

    /// Laid out like a feed post, with the photo running edge to edge.
    @ViewBuilder private func post(_ detail: Detail) -> some View {
        HStack(spacing: 10) {
            MemberAvatar(name: detail.author.title, url: detail.author.avatarUrl)
            VStack(alignment: .leading, spacing: 2) {
                Text(detail.author.title).fontWeight(.semibold)
                Text("@\(detail.author.username)").foregroundStyle(Color.marchMuted)
            }.font(.subheadline)
        }
        if !detail.media.isEmpty {
            WorkoutMediaGallery(items: detail.media).padding(.horizontal, -16)
        }
        VStack(alignment: .leading, spacing: 4) {
            Text(detail.sport).font(.title2.bold())
            Text(dateLabel(detail.day) + " · " + (detail.source ?? "manual").replacingOccurrences(of: "_", with: " ").capitalized)
                .font(.subheadline).foregroundStyle(Color.marchMuted)
        }
        if let notes = detail.notes, !notes.isEmpty {
            Text(notes)
        }
        if !detail.taggedUsers.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(detail.taggedUsers) { person in
                        Text("@\(person.username)")
                            .font(.caption.weight(.medium))
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Color.marchLink.opacity(0.12), in: Capsule())
                            .foregroundStyle(Color.marchLink)
                    }
                }
            }
        }
        HStack(spacing: 18) {
            if let likes = detail.likes, let comments = detail.comments {
                Reactions(id: id, challenge: api.challenge, likes: likes, comments: comments, liked: detail.likedByUser == true, openThread: openThread)
            }
            Button {
                Task { await toggleRepost() }
            } label: {
                Label(
                    repostCount > 0 ? "\(reposted ? "Reposted" : "Repost") · \(repostCount)" : (reposted ? "Reposted" : "Repost"),
                    systemImage: "arrow.2.squarepath"
                )
                .font(.subheadline)
                .foregroundStyle(reposted ? Color.marchLink : .marchMuted)
                .frame(minHeight: 44)
            }
            .disabled(reposting)
            .buttonStyle(.plain)
        }.font(.subheadline).foregroundStyle(Color.marchMuted)
    }

    @ViewBuilder private func score(_ detail: Detail) -> some View {
        Divider()
        ForEach(detail.metrics, id: \.key) { metric in
            LabeledContent(
                metric.key.replacingOccurrences(of: "_", with: " ").capitalized,
                value: metric.value.formatted(.number.precision(.fractionLength(0...2)))
            )
        }
        if !detail.bonuses.isEmpty {
            LabeledContent(
                "Before bonuses",
                value: (detail.points - detail.bonuses.reduce(0) { $0 + $1.bonusPoints }).formatted()
            )
        }
        ForEach(detail.bonuses.indices, id: \.self) { index in
            let bonus = detail.bonuses[index]
            LabeledContent(bonus.description, value: bonus.bonusPoints.formatted())
        }
        LabeledContent("Total points") {
            Text(detail.points.formatted()).foregroundStyle(Color.marchBonus)
        }.bold()
        Divider()
    }

    @ViewBuilder private var manage: some View {
        Button {
            editing = true
        } label: {
            Label("Edit workout", systemImage: "pencil").frame(minHeight: 44)
        }
        .disabled(deleting)
        Button(role: .destructive) {
            confirmingDelete = true
        } label: {
            Label(deleting ? "Deleting…" : "Delete workout", systemImage: "trash").frame(minHeight: 44)
        }
        .disabled(deleting)
    }

    @ViewBuilder private var flag: some View {
        if sent {
            Label("Sent for review", systemImage: "checkmark.circle")
        } else {
            Text("Flag for review").font(.subheadline.weight(.semibold)).foregroundStyle(Color.marchMuted)
            TextField("What looks incorrect?", text: $reason, axis: .vertical)
                .padding(12)
                .background(Color.marchSurface, in: RoundedRectangle(cornerRadius: 11))
            Button("Submit flag", role: .destructive) { Task { await submitFlag() } }
                .disabled(busy || reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
    }

    private func dateLabel(_ day: String) -> String {
        guard let date = try? Date(day, strategy: .iso8601.year().month().day()) else { return day }
        // The day is a calendar date, so read it back in the zone it was parsed in.
        var style = Date.FormatStyle.dateTime.weekday(.abbreviated).month(.abbreviated).day().year()
        style.timeZone = .gmt
        return date.formatted(style)
    }

    private func notifyChanged() {
        NotificationCenter.default.post(name: .marchFitWorkoutChanged, object: nil)
        onChange?()
    }

    func load() async {
        failed = false
        actionError = ""
        do {
            let loaded: Detail = try await workoutAPI.call("detail", ["activityId": id])
            detail = loaded
            reposted = loaded.repostedByUser
            repostCount = loaded.reposts
        } catch {
            failed = true
        }
    }

    private func toggleRepost() async {
        guard !reposting else { return }
        reposting = true
        actionError = ""
        let previousReposted = reposted
        let previousCount = repostCount
        reposted.toggle()
        repostCount = max(0, repostCount + (reposted ? 1 : -1))
        defer { reposting = false }
        do {
            let result: RepostResult = try await workoutAPI.call("repost", ["activityId": id])
            reposted = result.reposted
            repostCount = result.reposts
            notifyChanged()
        } catch {
            reposted = previousReposted
            repostCount = previousCount
            actionError = "Couldn’t update repost. Please try again."
        }
    }

    private func deleteWorkout() async {
        guard !deleting else { return }
        deleting = true
        actionError = ""
        defer { deleting = false }
        do {
            try await workoutAPI.send("delete", ["activityId": id])
            notifyChanged()
            dismiss()
        } catch {
            actionError = "Couldn’t delete this workout. Please try again."
        }
    }

    func submitFlag() async {
        busy = true
        failed = false
        defer { busy = false }
        do {
            try await workoutAPI.send("flag", ["activityId": id, "text": reason])
            sent = true
        } catch {
            failed = true
        }
    }
}

private struct WorkoutEditor: View {
    struct Sport: Decodable, Identifiable { let id, name: String; let unit: String? }
    struct Options: Decodable { let options: [Sport] }

    let api: WorkoutAPI
    let socialAPI: SocialAPI
    let activityID: String
    let detail: WorkoutDetail.Detail
    let saved: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var day: Date
    @State private var options: [Sport] = []
    @State private var sportID: String
    @State private var amount: Double?
    @State private var notes: String
    @State private var keptMedia: [WorkoutDetail.Detail.MediaItem]
    @State private var pickedItems: [PhotosPickerItem] = []
    @State private var addedMedia: [DraftMedia] = []
    @State private var people: [Person]
    @State private var tagging = false
    @State private var busy = false
    @State private var progress = ""
    @State private var error = ""

    init(
        api: WorkoutAPI,
        socialAPI: SocialAPI,
        activityID: String,
        detail: WorkoutDetail.Detail,
        saved: @escaping () -> Void
    ) {
        self.api = api
        self.socialAPI = socialAPI
        self.activityID = activityID
        self.detail = detail
        self.saved = saved
        _day = State(initialValue: WorkoutDate.date(from: detail.day) ?? Date())
        _sportID = State(initialValue: detail.activityTypeId)
        let existingMetric = detail.unit.flatMap { unit in
            detail.metrics.first(where: { $0.key == unit })?.value
        }
        _amount = State(initialValue: existingMetric)
        _notes = State(initialValue: detail.notes ?? "")
        _keptMedia = State(initialValue: detail.media)
        _people = State(initialValue: detail.taggedUsers)
    }

    private var availableSports: [Sport] {
        if options.contains(where: { $0.id == detail.activityTypeId }) {
            return options
        }
        return [Sport(id: detail.activityTypeId, name: detail.sport, unit: detail.unit)] + options
    }

    private var sport: Sport? {
        availableSports.first { $0.id == sportID }
    }

    private var remainingMediaSlots: Int {
        max(0, WorkoutMediaLimit.maxItems - keptMedia.count - addedMedia.count)
    }

    private var maxPickerDate: Date {
        if let end = WorkoutDate.date(from: detail.challengeEnd) {
            return min(Date(), end)
        }
        return Date()
    }

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    Section("Workout") {
                        DatePicker("Day", selection: $day, in: ...maxPickerDate, displayedComponents: .date)
                        Picker("Activity", selection: $sportID) {
                            ForEach(availableSports) { Text($0.name).tag($0.id) }
                        }
                        .onChange(of: sportID) { oldValue, newValue in
                            if oldValue != newValue {
                                let oldUnit = availableSports.first(where: { $0.id == oldValue })?.unit
                                let newUnit = availableSports.first(where: { $0.id == newValue })?.unit
                                if oldUnit != newUnit { amount = nil }
                            }
                        }
                        if let unit = sport?.unit {
                            AmountField(unit: unit, amount: $amount)
                        }
                        TextField("How did it go?", text: $notes, axis: .vertical).lineLimit(2...5)
                    }

                    Section("Photos & Videos") {
                        if !keptMedia.isEmpty || !addedMedia.isEmpty {
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 10) {
                                    ForEach(keptMedia) { item in
                                        ZStack(alignment: .topTrailing) {
                                            AsyncImage(url: item.posterUrl ?? item.url) { phase in
                                                if let image = phase.image {
                                                    image.resizable().scaledToFill()
                                                } else {
                                                    Color.marchMuted.opacity(0.15)
                                                }
                                            }
                                            .frame(width: 78, height: 78)
                                            .clipShape(RoundedRectangle(cornerRadius: 8))
                                            .overlay(alignment: .bottomLeading) {
                                                if item.kind == "video" {
                                                    Image(systemName: "play.fill")
                                                        .font(.caption2)
                                                        .foregroundStyle(.white)
                                                        .padding(4)
                                                        .background(.black.opacity(0.6), in: Circle())
                                                        .padding(4)
                                                }
                                            }
                                            Button {
                                                keptMedia.removeAll { $0.id == item.id }
                                            } label: {
                                                Image(systemName: "xmark.circle.fill")
                                                    .symbolRenderingMode(.palette)
                                                    .foregroundStyle(.white, .black.opacity(0.75))
                                            }
                                            .offset(x: 4, y: -4)
                                            .accessibilityLabel("Remove media")
                                        }
                                    }
                                    ForEach(addedMedia) { item in
                                        ZStack(alignment: .topTrailing) {
                                            Group {
                                                if let preview = item.preview {
                                                    Image(uiImage: preview).resizable().scaledToFill()
                                                } else {
                                                    Color.marchMuted.opacity(0.15)
                                                }
                                            }
                                            .frame(width: 78, height: 78)
                                            .clipShape(RoundedRectangle(cornerRadius: 8))
                                            .overlay(alignment: .bottomLeading) {
                                                if item.kind == .video {
                                                    Image(systemName: "play.fill")
                                                        .font(.caption2)
                                                        .foregroundStyle(.white)
                                                        .padding(4)
                                                        .background(.black.opacity(0.6), in: Circle())
                                                        .padding(4)
                                                }
                                            }
                                            Button {
                                                item.cleanup()
                                                addedMedia.removeAll { $0.id == item.id }
                                            } label: {
                                                Image(systemName: "xmark.circle.fill")
                                                    .symbolRenderingMode(.palette)
                                                    .foregroundStyle(.white, .black.opacity(0.75))
                                            }
                                            .offset(x: 4, y: -4)
                                            .accessibilityLabel("Remove new media")
                                        }
                                    }
                                }
                                .padding(.vertical, 4)
                            }
                        }

                        if remainingMediaSlots > 0 {
                            PhotosPicker(
                                selection: $pickedItems,
                                maxSelectionCount: remainingMediaSlots,
                                matching: .any(of: [.images, .videos])
                            ) {
                                Label("Add photos or videos", systemImage: "photo.on.rectangle.angled")
                            }
                            .onChange(of: pickedItems) { _, newItems in
                                guard !newItems.isEmpty else { return }
                                Task { await ingestPicked(newItems) }
                            }
                        }
                    }

                    Section("Tagged members") {
                        Button("Tag a member", systemImage: "person.badge.plus") { tagging = true }
                            .disabled(people.count >= 10)
                        ForEach(people) { person in
                            Button("@\(person.username)  ×") {
                                people.removeAll { $0.id == person.id }
                            }
                        }
                    }

                    if !error.isEmpty { Text(error).foregroundStyle(.red) }
                    if busy { ProgressView(progress.isEmpty ? "Saving…" : progress) }
                }.listRowBackground(Color.marchSurface)
            }
            .marchCanvas()
            .navigationTitle("Edit workout")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        cleanupAdded()
                        dismiss()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { Task { await save() } }
                        .disabled(
                            sport == nil ||
                            (sport?.unit != nil && (amount ?? 0) <= 0) ||
                            notes.count > 2000
                        )
                }
            }
            .disabled(busy)
            .interactiveDismissDisabled(busy)
            .sheet(isPresented: $tagging) {
                PeopleSheet(api: socialAPI, pick: { person in
                    if person.id != detail.author.id && !people.contains(where: { $0.id == person.id }) {
                        people.append(person)
                    }
                })
            }
            .task(id: API.day(day)) {
                error = ""
                let selectedDay = API.day(day)
                guard selectedDay >= detail.challengeStart && selectedDay <= detail.challengeEnd else {
                    error = "Choose a date during this challenge."
                    return
                }
                do {
                    let result: Options = try await api.call("types", ["day": selectedDay])
                    if !Task.isCancelled { options = result.options }
                } catch {
                    if !Task.isCancelled { self.error = "Couldn’t load activities for that day." }
                }
            }
            .onDisappear { cleanupAdded() }
        }
    }

    private func cleanupAdded() {
        for item in addedMedia { item.cleanup() }
    }

    private func ingestPicked(_ items: [PhotosPickerItem]) async {
        pickedItems = []
        error = ""
        for item in items {
            guard remainingMediaSlots > 0 else { break }
            do {
                let draft = try await WorkoutUploader.loadDraft(from: item)
                addedMedia.append(draft)
            } catch {
                self.error = "One or more files couldn’t be added (max 10MB photo / 50MB video)."
            }
        }
    }

    private func save() async {
        guard !busy, let sport else { return }
        let selectedDay = API.day(day)
        guard selectedDay >= detail.challengeStart && selectedDay <= detail.challengeEnd else {
            error = "Choose a date during this challenge."
            return
        }
        busy = true
        error = ""
        progress = ""
        defer {
            busy = false
            progress = ""
        }
        do {
            var uploadedIDs: [String] = []
            for (idx, item) in addedMedia.enumerated() {
                progress = "Uploading \(idx + 1) of \(addedMedia.count)…"
                let uploadedID = try await WorkoutUploader.upload(item, via: api)
                uploadedIDs.append(uploadedID)
            }

            progress = "Saving changes…"
            var body: [String: Any] = [
                "activityId": activityID,
                "day": selectedDay,
                "typeId": sport.id,
                "notes": notes,
                "tags": people.map(\.id),
                "keptMedia": keptMedia.map { ["source": $0.source, "ref": $0.ref] },
                "addedMediaIds": uploadedIDs,
            ]
            if let amount, sport.unit != nil {
                body["value"] = amount
            }

            try await api.send("edit", body)
            cleanupAdded()
            dismiss()
            saved()
        } catch {
            self.error = "Couldn’t save your changes. Please try again."
        }
    }
}

struct WorkoutComposer: View {
    struct Logged: Decodable {
        struct Streak: Decodable { let currentStreak, days: Int }
        let pointsEarned: Double?
        let streakUpdate: Streak?

        var penalty: Bool { (pointsEarned ?? 0) < 0 }

        /// The streak length, when this workout just completed another full week of it.
        var milestone: Int? {
            guard !penalty, let streak = streakUpdate, streak.days > 0, streak.currentStreak > 0, streak.currentStreak % 7 == 0 else { return nil }
            return streak.currentStreak
        }
    }

    struct Sport: Decodable, Identifiable { let id, name: String; let unit: String? }
    struct Options: Decodable { let options: [Sport] }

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
    @State private var pickedItems: [PhotosPickerItem] = []
    @State private var draftMedia: [DraftMedia] = []
    @State private var tagging = false
    @State private var people = [Person]()
    @State private var busy = false
    @State private var progress = ""
    @State private var error = ""
    @State private var logged: Logged?

    private var workoutAPI: WorkoutAPI { WorkoutAPI(challenge: challenge.id) }
    private var socialAPI: SocialAPI { SocialAPI(challenge: challenge.id) }
    private var sport: Sport? { options.first { $0.id == sportID } }
    private var remainingMediaSlots: Int { max(0, WorkoutMediaLimit.maxItems - draftMedia.count) }

    var body: some View {
        if let logged {
            RibbonCelebration(
                motion: logged.penalty ? nil : logged.milestone == nil ? .bump : .handshake,
                title: logged.penalty ? "Penalty logged" : logged.milestone.map { "\($0)-day streak" } ?? (story ? "Story posted" : "Workout logged"),
                detail: logged.pointsEarned.map { "\(CompetitionFormat.points($0, signed: true)) pts" }
            )
            .task {
                try? await Task.sleep(for: .seconds(logged.milestone == nil ? 2.4 : 4))
                if !Task.isCancelled { dismiss() }
            }
        } else {
            composer
        }
    }

    private var composer: some View {
        NavigationStack {
            Form {
                Group {
                    Section("Workout") {
                        DatePicker("Day", selection: $day, in: ...Date(), displayedComponents: .date)
                        Picker("Activity", selection: $sportID) {
                            Text("Choose").tag("")
                            ForEach(options) { Text($0.name).tag($0.id) }
                        }.onChange(of: sportID) { amount = nil }
                        if let unit = sport?.unit {
                            AmountField(unit: unit, amount: $amount)
                        }
                        TextField("How did it go?", text: $notes, axis: .vertical).lineLimit(2...5)
                    }

                    Section {
                        if !draftMedia.isEmpty {
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 10) {
                                    ForEach(draftMedia) { item in
                                        ZStack(alignment: .topTrailing) {
                                            Group {
                                                if let preview = item.preview {
                                                    Image(uiImage: preview).resizable().scaledToFill()
                                                } else {
                                                    Color.marchMuted.opacity(0.15)
                                                }
                                            }
                                            .frame(width: 78, height: 78)
                                            .clipShape(RoundedRectangle(cornerRadius: 8))
                                            .overlay(alignment: .bottomLeading) {
                                                if item.kind == .video {
                                                    Image(systemName: "play.fill")
                                                        .font(.caption2)
                                                        .foregroundStyle(.white)
                                                        .padding(4)
                                                        .background(.black.opacity(0.6), in: Circle())
                                                        .padding(4)
                                                }
                                            }
                                            Button {
                                                item.cleanup()
                                                draftMedia.removeAll { $0.id == item.id }
                                            } label: {
                                                Image(systemName: "xmark.circle.fill")
                                                    .symbolRenderingMode(.palette)
                                                    .foregroundStyle(.white, .black.opacity(0.75))
                                            }
                                            .offset(x: 4, y: -4)
                                            .accessibilityLabel("Remove media")
                                        }
                                    }
                                }
                                .padding(.vertical, 4)
                            }
                        }

                        if remainingMediaSlots > 0 {
                            PhotosPicker(
                                selection: $pickedItems,
                                maxSelectionCount: remainingMediaSlots,
                                matching: .any(of: [.images, .videos])
                            ) {
                                Label(
                                    draftMedia.isEmpty ? "Add photos or videos" : "Add more media (\(draftMedia.count)/\(WorkoutMediaLimit.maxItems))",
                                    systemImage: "photo.on.rectangle.angled"
                                )
                            }
                            .onChange(of: pickedItems) { _, newItems in
                                guard !newItems.isEmpty else { return }
                                Task { await ingestPicked(newItems) }
                            }
                        }

                        if !draftMedia.isEmpty {
                            Button("Remove all media", role: .destructive) {
                                cleanupDrafts()
                                draftMedia = []
                            }
                        }

                        Button("Tag a member", systemImage: "person.badge.plus") { tagging = true }
                            .disabled(people.count >= 10)
                        ForEach(people) { person in
                            Button("@\(person.username)  ×") { people.removeAll { $0.id == person.id } }
                        }
                    } footer: {
                        Text("This workout earns points and appears in the challenge feed. Adding media also creates a story.")
                    }

                    if !error.isEmpty { Text(error).foregroundStyle(.red) }
                    if busy { ProgressView(progress.isEmpty ? "Posting…" : progress) }
                }.listRowBackground(Color.marchSurface)
            }
            .marchCanvas()
            .navigationTitle(story ? "New story" : "Log workout")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        cleanupDrafts()
                        dismiss()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Post") { Task { await post() } }
                        .disabled(
                            sport == nil ||
                            (sport?.unit != nil && (amount ?? 0) <= 0) ||
                            (story && draftMedia.isEmpty) ||
                            notes.count > 2000
                        )
                }
            }
            .disabled(busy)
            .interactiveDismissDisabled(busy)
            .sheet(isPresented: $tagging) {
                PeopleSheet(api: socialAPI, pick: { person in
                    if person.id != account && !people.contains(where: { $0.id == person.id }) {
                        people.append(person)
                    }
                })
            }
            .task(id: API.day(day)) {
                options = []
                sportID = ""
                error = ""
                guard API.day(day) >= challenge.start else {
                    error = "Choose a date during this challenge."
                    return
                }
                do {
                    let result: Options = try await workoutAPI.call("types", ["day": API.day(day)])
                    if !Task.isCancelled { options = result.options }
                } catch {
                    if !Task.isCancelled { self.error = "Couldn’t load activities. Try another day." }
                }
            }
            .onDisappear { cleanupDrafts() }
        }
    }

    private func cleanupDrafts() {
        for item in draftMedia { item.cleanup() }
    }

    private func ingestPicked(_ items: [PhotosPickerItem]) async {
        pickedItems = []
        error = ""
        for item in items {
            guard remainingMediaSlots > 0 else { break }
            do {
                let draft = try await WorkoutUploader.loadDraft(from: item)
                draftMedia.append(draft)
            } catch {
                self.error = "One or more files couldn’t be added (max 10MB photo / 50MB video)."
            }
        }
    }

    func post() async {
        guard !busy, let sport else { return }
        busy = true
        error = ""
        progress = ""
        defer {
            busy = false
            progress = ""
        }
        do {
            var uploadedIDs: [String] = []
            for (idx, item) in draftMedia.enumerated() {
                progress = "Uploading \(idx + 1) of \(draftMedia.count)…"
                let id = try await WorkoutUploader.upload(item, via: workoutAPI)
                uploadedIDs.append(id)
            }

            progress = "Posting…"
            var body: [String: Any] = [
                "typeId": sport.id,
                "day": API.day(day),
                "tags": people.map(\.id),
            ]
            if let amount, sport.unit != nil { body["value"] = amount }
            if !notes.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { body["notes"] = notes }
            if !uploadedIDs.isEmpty { body["mediaIds"] = uploadedIDs }

            let result: Logged = try await workoutAPI.call("log", body)
            cleanupDrafts()
            logged = result
            NotificationCenter.default.post(name: .marchFitWorkoutChanged, object: nil)
            saved()
        } catch {
            self.error = "Couldn’t confirm the post. Check the feed before trying again."
        }
    }
}
