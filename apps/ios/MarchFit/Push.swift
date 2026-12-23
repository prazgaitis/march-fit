import OSLog
import SwiftUI
import UIKit
import UserNotifications

struct PushRoute: Equatable, Identifiable {
    let notificationId: String
    let type: String
    let challengeId: String?
    let activityId: String?
    var id: String { notificationId }

    init?(userInfo: [AnyHashable: Any]) {
        guard let notificationId = userInfo["notificationId"] as? String,
              let type = userInfo["type"] as? String,
              !notificationId.isEmpty,
              !type.isEmpty else {
            return nil
        }
        self.notificationId = notificationId
        self.type = type
        self.challengeId = userInfo["challengeId"] as? String
        self.activityId = userInfo["activityId"] as? String
    }
}

@MainActor
final class PushManager: NSObject, ObservableObject {
    @Published private(set) var enabled = false
    @Published private(set) var authorizationStatus: UNAuthorizationStatus = .notDetermined
    @Published private(set) var busy = false
    @Published private(set) var message = ""
    @Published var pendingRoute: PushRoute?

    private static let log = Logger(subsystem: "fit.march.ios", category: "Push")
    private static let deviceIDKey = "march.push.deviceId"
    private static let accountKey = "march.push.account"
    private static let tokenKey = "march.push.lastToken"

    private let defaults: UserDefaults
    private var activeAccount: String?
    private var lastToken: String?

    static var apnsEnvironment: String {
        #if DEBUG
        return "sandbox"
        #else
        return "production"
        #endif
    }

    static var bundleIdentifier: String {
        Bundle.main.bundleIdentifier ?? "fit.march.ios"
    }

    var deviceID: String {
        if let existing = defaults.string(forKey: Self.deviceIDKey), !existing.isEmpty {
            return existing
        }
        let fresh = UUID().uuidString.lowercased()
        defaults.set(fresh, forKey: Self.deviceIDKey)
        return fresh
    }

    private var optedInAccount: String? {
        get { defaults.string(forKey: Self.accountKey) }
        set {
            if let newValue {
                defaults.set(newValue, forKey: Self.accountKey)
            } else {
                defaults.removeObject(forKey: Self.accountKey)
            }
        }
    }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        self.lastToken = defaults.string(forKey: Self.tokenKey)
        super.init()
        UNUserNotificationCenter.current().delegate = self
    }

    /// Call when a signed-in account becomes active (on launch, foreground, or sign-in).
    /// Strictly opt-in: never prompts for notification permission.
    func syncIfOptedIn(account: String) async {
        activeAccount = account
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        authorizationStatus = settings.authorizationStatus

        // Never inherit a previous user's opt-in state on a shared device.
        if let stored = optedInAccount, stored != account {
            clearLocalOptIn()
            return
        }

        guard optedInAccount == account else {
            enabled = false
            return
        }

        switch settings.authorizationStatus {
        case .authorized, .provisional, .ephemeral:
            enabled = true
            UIApplication.shared.registerForRemoteNotifications()
            if let token = lastToken {
                await registerWithBackend(token: token)
            }
        case .denied, .notDetermined:
            // User revoked permission in iOS Settings; clean up server registration.
            await unregisterFromBackend()
            clearLocalOptIn()
        @unknown default:
            enabled = false
        }
    }

    /// Explicit user opt-in from Settings.
    func enable(for account: String) async {
        guard !busy else { return }
        busy = true
        message = ""
        activeAccount = account
        defer { busy = false }

        let center = UNUserNotificationCenter.current()
        let current = await center.notificationSettings()
        authorizationStatus = current.authorizationStatus

        if current.authorizationStatus == .denied {
            enabled = false
            message = "Notifications are disabled in iOS Settings for March Fit."
            return
        }

        do {
            let granted = try await center.requestAuthorization(options: [.alert, .badge, .sound])
            let updated = await center.notificationSettings()
            authorizationStatus = updated.authorizationStatus

            guard granted else {
                enabled = false
                message = "Allow notifications in iOS Settings to enable push alerts."
                return
            }

            optedInAccount = account
            enabled = true
            UIApplication.shared.registerForRemoteNotifications()

            if let token = lastToken {
                await registerWithBackend(token: token)
            }
        } catch {
            Self.log.error("Notification permission request failed: \(error.localizedDescription, privacy: .public)")
            enabled = false
            message = "Couldn’t enable notifications. Please try again."
        }
    }

    /// Explicit user opt-out from Settings.
    func disable(for account: String) async {
        guard !busy else { return }
        busy = true
        message = ""
        activeAccount = account
        defer { busy = false }

        await unregisterFromBackend()
        UIApplication.shared.unregisterForRemoteNotifications()
        clearLocalOptIn()
    }

    /// Call during sign-out BEFORE clearing cookies or calling /api/auth/sign-out.
    func signOutCleanup() async {
        await unregisterFromBackend()
        UIApplication.shared.unregisterForRemoteNotifications()
        clearLocalOptIn()
        activeAccount = nil
        pendingRoute = nil
        message = ""
    }

    // MARK: - AppDelegate hooks

    func didRegisterForRemoteNotifications(deviceToken: Data) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        guard hex.count >= 64 else { return }
        lastToken = hex
        defaults.set(hex, forKey: Self.tokenKey)

        guard enabled, let account = activeAccount, optedInAccount == account else {
            return
        }

        Task {
            await registerWithBackend(token: hex)
        }
    }

    func didFailToRegisterForRemoteNotifications(error: Error) {
        Self.log.error("APNs registration failed: \(error.localizedDescription, privacy: .public)")
        if enabled {
            message = "Couldn’t register this device for push notifications."
        }
    }

    // MARK: - Backend sync

    private func registerWithBackend(token: String) async {
        do {
            struct Registration: Decodable { let deliveryReady: Bool }
            let data = try await API.request("api/v1/push", body: [
                "action": "register",
                "deviceId": deviceID,
                "token": token,
                "environment": Self.apnsEnvironment,
                "bundleId": Self.bundleIdentifier,
            ])
            let registration = try JSONDecoder().decode(Registration.self, from: data)
            message = registration.deliveryReady ? "" : "Push delivery isn’t configured for this build yet."
        } catch {
            Self.log.error("Push backend registration failed: \(error.localizedDescription, privacy: .public)")
            message = "Couldn’t sync push settings with March Fit."
        }
    }

    private func unregisterFromBackend() async {
        var body: [String: Any] = [
            "action": "unregister",
            "deviceId": deviceID,
            "environment": Self.apnsEnvironment,
        ]
        if let token = lastToken {
            body["token"] = token
        }
        _ = try? await API.request("api/v1/push", body: body)
    }

    private func clearLocalOptIn() {
        enabled = false
        optedInAccount = nil
        lastToken = nil
        defaults.removeObject(forKey: Self.tokenKey)
    }
}

extension PushManager: UNUserNotificationCenterDelegate {
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .sound, .list]
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse
    ) async {
        let userInfo = response.notification.request.content.userInfo
        if let route = PushRoute(userInfo: userInfo) {
            await MainActor.run {
                self.pendingRoute = route
            }
        }
    }
}

struct PushSettingsSection: View {
    @EnvironmentObject private var push: PushManager
    let account: String

    var body: some View {
        Section("Notifications") {
            LabeledContent("Push notifications", value: push.enabled ? (push.message.isEmpty ? "Enabled" : "Unavailable") : "Off")
            if push.enabled {
                Button("Turn off push notifications", role: .destructive) {
                    Task { await push.disable(for: account) }
                }.disabled(push.busy)
            } else {
                Button("Enable push notifications", systemImage: "bell.badge") {
                    Task { await push.enable(for: account) }
                }.disabled(push.busy)
            }
            if push.authorizationStatus == .denied {
                Button("Open iOS Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        UIApplication.shared.open(url)
                    }
                }
            }
            if !push.message.isEmpty {
                Text(push.message).font(.footnote).foregroundStyle(Color.marchMuted)
            }
        }
    }
}
