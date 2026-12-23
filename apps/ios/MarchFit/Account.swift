import AuthenticationServices
import PhotosUI
import SwiftUI
import UIKit

/// Optional. Only the member can see their max heart rate.
struct HeartRateSettings: Codable, Equatable {
    static let decades = [10, 20, 30, 40, 50, 60, 70, 80]
    static let limits = 120...230

    var ageDecade: Int?
    var maxHeartRate: Int?

    static func label(_ decade: Int) -> String {
        decade <= 10 ? "Under 20" : decade >= 80 ? "80 or older" : "\(decade)s"
    }

    /// 220 minus age, across the decade.
    static func suggested(_ decade: Int) -> ClosedRange<Int> { (220 - decade - 9)...(220 - decade) }
}

struct AccountState: Decodable {
    struct User: Decodable, Equatable {
        let id, username, email, name, location: String
        let avatarUrl: URL?
        let gender: String?

        var displayName: String {
            let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? username : trimmed
        }
    }

    struct Strava: Decodable, Equatable {
        var connected: Bool
        var athleteId: Int?
        let configured: Bool
    }

    struct ActiveChallenge: Decodable, Equatable {
        let id, name: String
    }

    var user: User
    let allowGenderEdit: Bool
    var strava: Strava
    let avatarUploadEnabled: Bool
    let activeChallenge: ActiveChallenge?
    var heartRate: HeartRateSettings?
}

struct AccountInviteState: Decodable {
    struct InvitedPerson: Decodable, Identifiable {
        let id, username: String
        let name: String?
        let avatarUrl: URL?
        let joinedAt: Double

        var displayName: String {
            let trimmed = name?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return trimmed.isEmpty ? username : trimmed
        }
    }

    let challengeId, challengeName: String
    var code: String?
    var inviteUrl: URL?
    var invited: [InvitedPerson]
}

enum AccountAPI {
    struct UploadTicket: Decodable { let uploadUrl: URL; let id: String }
    struct UserResponse: Decodable { let user: AccountState.User }
    struct HeartRateResponse: Decodable { let heartRate: HeartRateSettings }
    struct InviteLinkResponse: Decodable { let code: String; let inviteUrl: URL? }
    struct SendInvitesResponse: Decodable {
        let sentCount, failedCount: Int
        let code: String?
        let inviteUrl: URL?
    }
    struct StravaStartResponse: Decodable {
        let authorizeUrl: URL
        let state, callbackScheme: String
    }
    struct StravaStatusResponse: Decodable {
        let connected: Bool
        let athleteId: Int?
    }

    static func call<T: Decodable>(_ action: String, _ args: [String: Any] = [:]) async throws -> T {
        var body = args
        body["action"] = action
        let data = try await API.request("api/v1/account", body: body)
        return try JSONDecoder().decode(T.self, from: data)
    }

    static func loadProfile() async throws -> AccountState {
        try await call("profile", ["today": API.day()])
    }

    static func uploadAvatar(_ item: PhotosPickerItem) async throws -> String {
        guard let data = try await item.loadTransferable(type: Data.self),
              let image = UIImage(data: data),
              let jpeg = normalizedAvatarJPEG(image),
              jpeg.count < 10_000_000 else {
            throw API.Failure.rejected
        }
        let ticket: UploadTicket = try await call("uploadAvatar")
        let boundary = UUID().uuidString
        var request = URLRequest(url: ticket.uploadUrl)
        request.httpMethod = "POST"
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        var body = Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"avatar.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".utf8)
        body.append(jpeg)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        let (_, response) = try await URLSession.shared.upload(for: request, from: body)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw API.Failure.rejected
        }
        return ticket.id
    }

    static func validateStravaCallback(
        _ url: URL,
        expectedScheme: String,
        expectedState: String
    ) -> Result<String, StravaCallbackError> {
        guard url.scheme?.lowercased() == expectedScheme.lowercased(),
              url.host?.lowercased() == "strava",
              url.path == "/callback",
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return .failure(.invalidCallback)
        }
        let items = components.queryItems ?? []
        let returnedState = items.first(where: { $0.name == "state" })?.value
        guard returnedState == expectedState else {
            return .failure(.stateMismatch)
        }
        if let error = items.first(where: { $0.name == "error" })?.value, !error.isEmpty {
            return error == "access_denied" ? .failure(.denied) : .failure(.providerError)
        }
        guard let code = items.first(where: { $0.name == "code" })?.value, !code.isEmpty else {
            return .failure(.missingCode)
        }
        return .success(code)
    }

    enum StravaCallbackError: Error {
        case invalidCallback, stateMismatch, denied, providerError, missingCode
    }

    private static func normalizedAvatarJPEG(_ image: UIImage) -> Data? {
        let maxDimension: CGFloat = 1024
        let size = image.size
        let longest = max(size.width, size.height)
        guard longest > maxDimension, longest > 0 else {
            return image.jpegData(compressionQuality: 0.85)
        }
        let scale = maxDimension / longest
        let target = CGSize(width: floor(size.width * scale), height: floor(size.height * scale))
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let rendered = UIGraphicsImageRenderer(size: target, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: target))
        }
        return rendered.jpegData(compressionQuality: 0.85)
    }
}

struct AccountSettings: View {
    let feed: Feed
    let health: Health
    let onChange: () -> Void

    @Environment(\.webAuthenticationSession) private var webAuthenticationSession
    @State private var account: AccountState?
    @State private var loading = false
    @State private var loadError = false
    @State private var stravaBusy = false
    @State private var stravaMessage = ""
    @State private var stravaMessageIsError = false
    @State private var confirmDisconnect = false

    private var stravaConnected: Bool {
        account?.strava.connected ?? feed.strava
    }

    private var stravaConfigured: Bool {
        account?.strava.configured ?? true
    }

    private var activeChallenge: AccountState.ActiveChallenge? {
        if let active = account?.activeChallenge { return active }
        if feed.archive == nil, let current = feed.challenge {
            return AccountState.ActiveChallenge(id: current.id, name: current.name)
        }
        return nil
    }

    var body: some View {
        Section("Account") {
            if let account {
                NavigationLink {
                    AccountProfileEditor(account: account) { updated in
                        self.account?.user = updated
                        onChange()
                    }
                } label: {
                    HStack(spacing: 12) {
                        MemberAvatar(name: account.user.displayName, url: account.user.avatarUrl, size: 44)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(account.user.displayName).font(.headline)
                            Text("@\(account.user.username)").font(.subheadline).foregroundStyle(Color.marchMuted)
                        }
                    }.padding(.vertical, 2)
                }
            } else if let identity = feed.identity {
                HStack(spacing: 12) {
                    MemberAvatar(name: identity.name, url: identity.avatar, size: 44)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(identity.name).font(.headline)
                        Text("@\(identity.username)").font(.subheadline).foregroundStyle(Color.marchMuted)
                    }
                    Spacer()
                    if loading { ProgressView() }
                }.padding(.vertical, 2)
            } else if loading {
                ProgressView("Loading account…")
            }

            if let heartRate = account?.heartRate {
                NavigationLink {
                    HeartRateEditor(saved: heartRate, health: health) { account?.heartRate = $0 }
                } label: {
                    LabeledContent("Max heart rate", value: heartRate.maxHeartRate.map { "\($0) bpm" } ?? "Not set")
                }
            }

            if loadError {
                Button("Couldn’t load account settings. Retry") {
                    Task { await load() }
                }
            }

            if let challenge = activeChallenge {
                NavigationLink {
                    AccountInvitationsView(challengeID: challenge.id, challengeName: challenge.name)
                } label: {
                    Label("Invite friends", systemImage: "person.badge.plus")
                }
            }
        }
        .task(id: feed.account) {
            await load()
        }

        Section {
            LabeledContent("Status") {
                Text(stravaConnected ? "Connected" : "Not connected")
                    .foregroundStyle(stravaConnected ? Color.green : Color.marchMuted)
            }
            if stravaConnected {
                Button("Disconnect Strava", role: .destructive) {
                    confirmDisconnect = true
                }
                .disabled(stravaBusy)
            } else {
                Button {
                    Task { await connectStrava() }
                } label: {
                    HStack {
                        Label("Connect Strava", systemImage: "link")
                        if stravaBusy {
                            Spacer()
                            ProgressView()
                        }
                    }
                }
                .disabled(stravaBusy || !stravaConfigured)
            }
            if !stravaMessage.isEmpty {
                Text(stravaMessage)
                    .font(.footnote)
                    .foregroundStyle(stravaMessageIsError ? Color.red : Color.marchMuted)
            }
        } header: {
            Text("Strava")
        } footer: {
            if !stravaConfigured && !stravaConnected {
                Text("Strava connection is currently unavailable.")
            } else if stravaConnected {
                Text("New Strava workouts sync automatically to your active challenge. Disconnecting keeps previously imported activities.")
            } else {
                Text("Connect your Strava account to automatically import workouts to your active challenge.")
            }
        }
        .confirmationDialog(
            "Disconnect Strava?",
            isPresented: $confirmDisconnect,
            titleVisibility: .visible
        ) {
            Button("Disconnect Strava", role: .destructive) {
                Task { await disconnectStrava() }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Previously synced activities will remain in your challenge history.")
        }
    }

    @MainActor
    private func load() async {
        guard !loading else { return }
        loading = true
        loadError = false
        defer { loading = false }
        do {
            account = try await AccountAPI.loadProfile()
        } catch {
            if !Task.isCancelled { loadError = true }
        }
    }

    @MainActor
    private func connectStrava() async {
        guard !stravaBusy else { return }
        stravaBusy = true
        stravaMessage = ""
        stravaMessageIsError = false
        defer { stravaBusy = false }

        do {
            let start: AccountAPI.StravaStartResponse = try await AccountAPI.call("stravaStart")
            let callbackURL = try await webAuthenticationSession.authenticate(
                using: start.authorizeUrl,
                callbackURLScheme: start.callbackScheme
            )

            switch AccountAPI.validateStravaCallback(
                callbackURL,
                expectedScheme: start.callbackScheme,
                expectedState: start.state
            ) {
            case .failure(.denied):
                return
            case .failure(.stateMismatch), .failure(.invalidCallback):
                stravaMessage = "Strava verification failed. Please try connecting again."
                stravaMessageIsError = true
                return
            case .failure(.providerError), .failure(.missingCode):
                stravaMessage = "Strava didn’t complete authorization. Please try again."
                stravaMessageIsError = true
                return
            case .success(let code):
                let status: AccountAPI.StravaStatusResponse = try await AccountAPI.call(
                    "stravaComplete",
                    ["code": code, "state": start.state]
                )
                account?.strava.connected = status.connected
                account?.strava.athleteId = status.athleteId
                stravaMessage = "Strava connected."
                stravaMessageIsError = false
                onChange()
            }
        } catch let authError as ASWebAuthenticationSessionError where authError.code == .canceledLogin {
            return
        } catch API.Failure.expired {
            stravaMessage = "Your session expired. Sign in again to connect Strava."
            stravaMessageIsError = true
        } catch {
            stravaMessage = "Couldn’t connect Strava right now. Please try again."
            stravaMessageIsError = true
        }
    }

    @MainActor
    private func disconnectStrava() async {
        guard !stravaBusy else { return }
        stravaBusy = true
        stravaMessage = ""
        stravaMessageIsError = false
        defer { stravaBusy = false }

        do {
            let status: AccountAPI.StravaStatusResponse = try await AccountAPI.call("stravaDisconnect")
            account?.strava.connected = status.connected
            account?.strava.athleteId = nil
            stravaMessage = "Strava disconnected."
            stravaMessageIsError = false
            onChange()
        } catch API.Failure.expired {
            stravaMessage = "Your session expired. Sign in again to update Strava."
            stravaMessageIsError = true
        } catch {
            stravaMessage = "Couldn’t disconnect Strava. Please try again."
            stravaMessageIsError = true
        }
    }
}

private struct HeartRateEditor: View {
    let saved: HeartRateSettings
    let health: Health
    let onSaved: (HeartRateSettings) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var decade: Int?
    @State private var maximum: String
    @State private var busy = false
    @State private var error = ""

    init(saved: HeartRateSettings, health: Health, onSaved: @escaping (HeartRateSettings) -> Void) {
        self.saved = saved
        self.health = health
        self.onSaved = onSaved
        _decade = State(initialValue: saved.ageDecade)
        _maximum = State(initialValue: saved.maxHeartRate.map(String.init) ?? "")
    }

    private var edited: HeartRateSettings { HeartRateSettings(ageDecade: decade, maxHeartRate: Int(maximum)) }

    private var valid: Bool {
        maximum.isEmpty || Int(maximum).map(HeartRateSettings.limits.contains) == true
    }

    private var hint: String {
        if !valid { return "Enter a number from \(HeartRateSettings.limits.lowerBound) to \(HeartRateSettings.limits.upperBound)." }
        if let max = Int(maximum) { return "Hi-Intensity is an average above \(max * 3 / 4) bpm." }
        guard let decade else { return "Choose an age range to see a typical max." }
        let range = HeartRateSettings.suggested(decade)
        return "Usually \(range.lowerBound)–\(range.upperBound) at your age. Use a measured number if you have one."
    }

    var body: some View {
        Form {
            Group {
                Section {
                    Picker("Age range", selection: $decade) {
                        Text("Not set").tag(Int?.none)
                        ForEach(HeartRateSettings.decades, id: \.self) { Text(HeartRateSettings.label($0)).tag(Int?.some($0)) }
                    }
                    LabeledContent("Max heart rate") {
                        HStack(spacing: 4) {
                            TextField("Not set", text: $maximum)
                                .keyboardType(.numberPad)
                                .multilineTextAlignment(.trailing)
                                .accessibilityLabel("Max heart rate in beats per minute")
                            if !maximum.isEmpty { Text("bpm").foregroundStyle(Color.marchMuted) }
                        }
                    }
                } footer: {
                    Text(hint).foregroundStyle(valid ? Color.marchMuted : Color.red)
                }

                Section {
                    Text("Imported cardio counts as Hi-Intensity when your average heart rate is above 75% of your max. Without a max, it counts as Lo-Intensity.")
                    Text("Changes apply to workouts imported from now on. Other members can’t see your max heart rate.")
                }
                .font(.footnote)
                .foregroundStyle(Color.marchMuted)

                if !error.isEmpty {
                    Section { Text(error).foregroundStyle(.red).font(.footnote) }
                }
            }.listRowBackground(Color.marchSurface)
        }
        .marchCanvas()
        .navigationTitle("Max Heart Rate")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                if busy {
                    ProgressView()
                } else {
                    Button("Save") { Task { await save() } }.disabled(!valid || edited == saved)
                }
            }
        }
        .disabled(busy)
    }

    @MainActor
    private func save() async {
        guard !busy else { return }
        busy = true
        error = ""
        defer { busy = false }
        do {
            let next = edited
            let result: AccountAPI.HeartRateResponse = try await AccountAPI.call("updateHeartRate", [
                "ageDecade": next.ageDecade as Any? ?? NSNull(),
                "maxHeartRate": next.maxHeartRate as Any? ?? NSNull(),
            ])
            if next.maxHeartRate != nil { await health.allowHeartRate() }
            onSaved(result.heartRate)
            dismiss()
        } catch API.Failure.expired {
            error = "Your session expired. Sign in again to save your heart rate."
        } catch {
            self.error = "Couldn’t save your heart rate. Please try again."
        }
    }
}

private struct AccountProfileEditor: View {
    let account: AccountState
    let onSaved: (AccountState.User) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var location: String
    @State private var gender: String
    @State private var avatarItem: PhotosPickerItem?
    @State private var avatarPreview: UIImage?
    @State private var removeAvatar = false
    @State private var busy = false
    @State private var error = ""

    init(account: AccountState, onSaved: @escaping (AccountState.User) -> Void) {
        self.account = account
        self.onSaved = onSaved
        _name = State(initialValue: account.user.name)
        _location = State(initialValue: account.user.location)
        _gender = State(initialValue: account.user.gender ?? "")
    }

    private var hasAvatar: Bool {
        avatarPreview != nil || (!removeAvatar && account.user.avatarUrl != nil)
    }

    private var trimmedName: String {
        name.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var trimmedLocation: String {
        location.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var hasChanges: Bool {
        trimmedName != account.user.name
            || trimmedLocation != account.user.location
            || avatarItem != nil
            || (removeAvatar && account.user.avatarUrl != nil)
            || (account.allowGenderEdit && gender != (account.user.gender ?? ""))
    }

    var body: some View {
        Form {
            Group {
                Section {
                    VStack(spacing: 12) {
                        if let avatarPreview {
                            Image(uiImage: avatarPreview)
                                .resizable()
                                .scaledToFill()
                                .frame(width: 84, height: 84)
                                .clipShape(Circle())
                        } else {
                            MemberAvatar(
                                name: trimmedName.isEmpty ? account.user.username : trimmedName,
                                url: removeAvatar ? nil : account.user.avatarUrl,
                                size: 84
                            )
                        }
                        if account.avatarUploadEnabled {
                            PhotosPicker(selection: $avatarItem, matching: .images) {
                                Label(hasAvatar ? "Change photo" : "Choose photo", systemImage: "photo")
                            }
                        } else {
                            Text("Photo uploads are currently unavailable.")
                                .font(.footnote)
                                .foregroundStyle(Color.marchMuted)
                        }
                        if hasAvatar {
                            Button("Remove photo", role: .destructive) {
                                avatarItem = nil
                                avatarPreview = nil
                                removeAvatar = true
                            }
                            .font(.footnote)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                }

                Section("Profile") {
                    TextField("Display name", text: $name)
                        .textContentType(.name)
                    TextField("Location (e.g. Chicago, IL)", text: $location)
                        .textContentType(.addressCityAndState)
                    LabeledContent("Username", value: "@\(account.user.username)")
                    LabeledContent("Email", value: account.user.email)
                }

                if account.allowGenderEdit {
                    Section {
                        Picker("Category", selection: $gender) {
                            Text("Prefer not to say").tag("")
                            Text("Female").tag("female")
                            Text("Male").tag("male")
                        }
                    } header: {
                        Text("Prize Category")
                    } footer: {
                        Text("Used for challenge prize categories. If unset, you’re placed in the Open category.")
                    }
                }

                if !error.isEmpty {
                    Section {
                        Text(error).foregroundStyle(.red).font(.footnote)
                    }
                }
            }.listRowBackground(Color.marchSurface)
        }
        .marchCanvas()
        .navigationTitle("Edit Profile")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                if busy {
                    ProgressView()
                } else {
                    Button("Save") {
                        Task { await save() }
                    }
                    .disabled(!hasChanges || trimmedName.isEmpty || trimmedName.count > 100 || trimmedLocation.count > 120)
                }
            }
        }
        .disabled(busy)
        .onChange(of: avatarItem) { _, next in
            guard let next else { return }
            removeAvatar = false
            Task {
                if let data = try? await next.loadTransferable(type: Data.self),
                   let image = UIImage(data: data) {
                    avatarPreview = image
                }
            }
        }
    }

    @MainActor
    private func save() async {
        guard !busy else { return }
        busy = true
        error = ""
        defer { busy = false }

        do {
            var payload: [String: Any] = [
                "today": API.day(),
                "name": trimmedName,
                "location": trimmedLocation,
            ]
            if let avatarItem {
                payload["avatarPhoto"] = try await AccountAPI.uploadAvatar(avatarItem)
            } else if removeAvatar && account.user.avatarUrl != nil {
                payload["removeAvatar"] = true
            }
            if account.allowGenderEdit && (gender == "male" || gender == "female") {
                payload["gender"] = gender
            }

            let result: AccountAPI.UserResponse = try await AccountAPI.call("updateProfile", payload)
            onSaved(result.user)
            dismiss()
        } catch API.Failure.expired {
            error = "Your session expired. Sign in again to save your profile."
        } catch {
            self.error = "Couldn’t save your profile. Please try again."
        }
    }
}

private struct AccountInvitationsView: View {
    let challengeID: String
    let challengeName: String

    @State private var state: AccountInviteState?
    @State private var loading = false
    @State private var failed = false
    @State private var creating = false
    @State private var copied = false
    @State private var emailInput = ""
    @State private var sending = false
    @State private var sendFeedback = ""
    @State private var sendError = ""

    private var parsedEmails: [String] {
        emailInput
            .components(separatedBy: CharacterSet(charactersIn: ",;\n "))
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    var body: some View {
        MarchList {
            if let state {
                Section {
                    if let inviteUrl = state.inviteUrl {
                        Text(inviteUrl.absoluteString)
                            .font(.footnote.monospaced())
                            .foregroundStyle(Color.marchMuted)
                            .textSelection(.enabled)
                        ShareLink(
                            item: inviteUrl,
                            subject: Text("Join \(state.challengeName)"),
                            message: Text("Join me in \(state.challengeName) on March Fit!")
                        ) {
                            Label("Share invite link", systemImage: "square.and.arrow.up")
                        }
                        Button {
                            UIPasteboard.general.string = inviteUrl.absoluteString
                            copied = true
                            Task {
                                try? await Task.sleep(for: .seconds(2))
                                copied = false
                            }
                        } label: {
                            Label(copied ? "Copied link" : "Copy invite link", systemImage: copied ? "checkmark" : "doc.on.doc")
                        }
                    } else {
                        Button {
                            Task { await createLink() }
                        } label: {
                            HStack {
                                Label("Create personal invite link", systemImage: "link.badge.plus")
                                if creating {
                                    Spacer()
                                    ProgressView()
                                }
                            }
                        }
                        .disabled(creating)
                    }
                } header: {
                    Text("Invite Link")
                } footer: {
                    Text("Share your personal link to invite friends to \(state.challengeName).")
                }

                Section {
                    TextField(String("friend@example.com"), text: $emailInput, axis: .vertical) // a literal would be styled as a link
                        .lineLimit(2...4)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button {
                        Task { await sendEmails() }
                    } label: {
                        HStack {
                            Label("Send invite emails", systemImage: "envelope")
                            if sending {
                                Spacer()
                                ProgressView()
                            }
                        }
                    }
                    .disabled(sending || parsedEmails.isEmpty || parsedEmails.count > 10)
                    if !sendFeedback.isEmpty {
                        Text(sendFeedback).font(.footnote).foregroundStyle(Color.marchMuted)
                    }
                    if !sendError.isEmpty {
                        Text(sendError).font(.footnote).foregroundStyle(.red)
                    }
                } header: {
                    Text("Invite by Email")
                } footer: {
                    Text("Separate up to 10 email addresses with commas or new lines.")
                }

                Section("Joined via your invite (\(state.invited.count))") {
                    if state.invited.isEmpty {
                        Text("No friends have joined with your invite yet.")
                            .foregroundStyle(Color.marchMuted)
                    } else {
                        ForEach(state.invited) { person in
                            HStack(spacing: 12) {
                                MemberAvatar(name: person.displayName, url: person.avatarUrl, size: 36)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(person.displayName).font(.subheadline.bold())
                                    Text("@\(person.username)").font(.caption).foregroundStyle(Color.marchMuted)
                                }
                            }
                        }
                    }
                }
            } else if failed {
                Section {
                    Button("Couldn’t load invitations. Retry") {
                        Task { await load() }
                    }
                }
            } else {
                Section {
                    ProgressView("Loading invitations…")
                }
            }
        }
        .navigationTitle("Invite Friends")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: challengeID) { await load() }
        .refreshable { await load() }
    }

    @MainActor
    private func load() async {
        guard !loading else { return }
        loading = true
        failed = false
        defer { loading = false }
        do {
            state = try await AccountAPI.call("invites", [
                "today": API.day(),
                "challengeId": challengeID,
            ])
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }

    @MainActor
    private func createLink() async {
        guard !creating else { return }
        creating = true
        defer { creating = false }
        do {
            let result: AccountAPI.InviteLinkResponse = try await AccountAPI.call("createInvite", [
                "today": API.day(),
                "challengeId": challengeID,
            ])
            state?.code = result.code
            state?.inviteUrl = result.inviteUrl
        } catch {
            sendError = "Couldn’t create your invite link. Please try again."
        }
    }

    @MainActor
    private func sendEmails() async {
        let emails = parsedEmails
        guard !sending, !emails.isEmpty, emails.count <= 10 else { return }
        sending = true
        sendFeedback = ""
        sendError = ""
        defer { sending = false }

        do {
            let result: AccountAPI.SendInvitesResponse = try await AccountAPI.call("sendInvites", [
                "today": API.day(),
                "challengeId": challengeID,
                "emails": emails,
            ])
            if let code = result.code { state?.code = code }
            if let url = result.inviteUrl { state?.inviteUrl = url }
            if result.sentCount > 0 {
                emailInput = ""
                sendFeedback = result.failedCount > 0
                    ? "Sent \(result.sentCount) invite(s); \(result.failedCount) failed."
                    : "Sent \(result.sentCount) invite\(result.sentCount == 1 ? "" : "s")."
            } else {
                sendError = "Couldn’t send invites. Check the email addresses and try again."
            }
        } catch {
            sendError = "Couldn’t send invites. Check the email addresses and try again."
        }
    }
}
