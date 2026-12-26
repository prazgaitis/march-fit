import AuthenticationServices
import SwiftUI

extension Color {
    static let marchGround = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.078, green: 0.102, blue: 0.153, alpha: 1) // #141A27
            : UIColor(red: 0.969, green: 0.957, blue: 0.941, alpha: 1) // #F7F4F0
    })
    static let marchSurface = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.114, green: 0.149, blue: 0.227, alpha: 1) // #1D263A
            : UIColor.white
    })
    /// The strip between feed posts.
    static let marchGap = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.063, green: 0.082, blue: 0.122, alpha: 1) // #10151F
            : UIColor(red: 0.925, green: 0.906, blue: 0.878, alpha: 1) // #ECE7E0
    })
    static let marchInk = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.969, green: 0.957, blue: 0.941, alpha: 1) // #F7F4F0
            : UIColor(red: 0.122, green: 0.188, blue: 0.302, alpha: 1) // #1F304D
    })
    static let marchMuted = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.608, green: 0.655, blue: 0.745, alpha: 1) // #9BA7BE
            : UIColor(red: 0.361, green: 0.420, blue: 0.510, alpha: 1) // #5C6B82
    })
    /// Gold: points, bonuses, ranks and awards, in both light and dark.
    static let marchBonus = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.925, green: 0.816, blue: 0.471, alpha: 1) // #ECD078
            : UIColor(red: 0.541, green: 0.400, blue: 0.078, alpha: 1) // #8A6614
    })
    /// Text and icons on a rose background.
    static let marchCtaForeground = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.098, green: 0.125, blue: 0.188, alpha: 1) // #192030
            : UIColor(red: 1.000, green: 1.000, blue: 1.000, alpha: 1) // #FFFFFF
    })
    /// Rose: buttons, links and highlights, in both light and dark.
    static let marchLink = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.890, green: 0.604, blue: 0.678, alpha: 1) // #E39AAD
            : UIColor(red: 0.690, green: 0.306, blue: 0.376, alpha: 1) // #B04E60
    })
}

extension Font {
    static func marchDisplay(_ size: CGFloat) -> Font {
        .custom("YoungSerif-Regular", size: size)
    }
}

enum MarchTheme {
    static let uiGround = UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.078, green: 0.102, blue: 0.153, alpha: 1) // #141A27
            : UIColor(red: 0.969, green: 0.957, blue: 0.941, alpha: 1) // #F7F4F0
    }

    static let uiInk = UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.969, green: 0.957, blue: 0.941, alpha: 1) // #F7F4F0
            : UIColor(red: 0.122, green: 0.188, blue: 0.302, alpha: 1) // #1F304D
    }

    static func apply() {
        let standard = UINavigationBarAppearance()
        standard.configureWithOpaqueBackground()
        standard.backgroundColor = uiGround
        standard.shadowColor = uiInk.withAlphaComponent(0.08)

        let edge = UINavigationBarAppearance()
        edge.configureWithTransparentBackground()

        for bar in [standard, edge] {
            if let largeFont = UIFont(name: "YoungSerif-Regular", size: 32) {
                bar.largeTitleTextAttributes = [.font: largeFont, .foregroundColor: uiInk]
            } else {
                bar.largeTitleTextAttributes = [.foregroundColor: uiInk]
            }
            if let inlineFont = UIFont(name: "YoungSerif-Regular", size: 18) {
                bar.titleTextAttributes = [.font: inlineFont, .foregroundColor: uiInk]
            } else {
                bar.titleTextAttributes = [.foregroundColor: uiInk]
            }
        }
        UINavigationBar.appearance().standardAppearance = standard
        UINavigationBar.appearance().scrollEdgeAppearance = edge
        UINavigationBar.appearance().compactAppearance = standard

        let tab = UITabBarAppearance()
        tab.configureWithDefaultBackground()
        tab.backgroundColor = uiGround.withAlphaComponent(0.94)
        UITabBar.appearance().standardAppearance = tab
        UITabBar.appearance().scrollEdgeAppearance = tab

        UIWindow.appearance().backgroundColor = uiGround
    }
}

extension View {
    func marchCanvas() -> some View {
        scrollContentBackground(.hidden)
            .background(Color.marchGround.ignoresSafeArea())
            .background(SteadyBar().accessibilityHidden(true))
    }
}

/// Keeps the title bar in the app's own light or dark colours. The system otherwise
/// switches it to dark whenever a dark photo scrolls underneath. SwiftUI's
/// `toolbarColorScheme` would do this too, but it drops the title's font.
private struct SteadyBar: UIViewControllerRepresentable {
    final class Controller: UIViewController {
        var style = UIUserInterfaceStyle.unspecified
        func apply() { navigationController?.navigationBar.overrideUserInterfaceStyle = style }
        override func viewWillAppear(_ animated: Bool) {
            super.viewWillAppear(animated)
            apply()
        }
    }
    func makeUIViewController(context: Context) -> Controller { Controller() }
    func updateUIViewController(_ controller: Controller, context: Context) {
        controller.style = context.environment.colorScheme == .dark ? .dark : .light
        controller.apply()
    }
}

/// A list on the app's background with the app's card colour. Use it instead of `List`,
/// which paints its own grey behind every row.
struct MarchList<Content: View>: View {
    var row = Color.marchSurface
    @ViewBuilder let content: Content

    var body: some View {
        List {
            Group { content }.listRowBackground(row)
        }.marchCanvas()
    }
}

struct SignIn: View {
    @Environment(\.colorScheme) private var scheme
    @Binding var email: String
    @Binding var password: String
    let busy: Bool
    /// Identity token, nonce, and the name Apple shares the first time only.
    let apple: (String?, String?, String?) -> Void
    @State private var nonce: String?
    @Environment(\.accessibilityReduceMotion) private var reduced
    let google: () -> Void
    let submit: () -> Void
    /// Called once an account is made and its confirmation email is on the way.
    let created: () -> Void
    @State private var joining = false
    @State private var joined = false
    @State private var visible = false
    @State private var requestingReset = false
    @State private var resetMessage = ""
    @State private var showReset = false
    @FocusState private var field: Field?
    private enum Field { case email, password }

    var body: some View {
        GeometryReader { geometry in
            ScrollView {
                VStack(spacing: 26) {
                    RibbonHeader()
                        .frame(height: 70)
                        .accessibilityAddTraits(.isHeader)
                    VStack(alignment: .leading, spacing: 18) {
                        VStack(alignment: .leading, spacing: 5) {
                            Text("Welcome").font(.marchDisplay(24)).foregroundStyle(Color.marchInk)
                            Text("Continue with Apple or Google to sign in or create an account.").foregroundStyle(Color.marchMuted)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        SignInWithAppleButton(.continue) { request in
                            let challenge = UUID().uuidString
                            nonce = challenge
                            request.nonce = challenge
                            request.requestedScopes = [.email, .fullName]
                        } onCompletion: { result in
                            defer { nonce = nil }
                            switch result {
                            case .success(let response):
                                let credential = response.credential as? ASAuthorizationAppleIDCredential
                                apple(credential?.identityToken.flatMap { String(data: $0, encoding: .utf8) }, nonce,
                                      credential?.fullName.map { $0.formatted() })
                            case .failure(let error):
                                if (error as? ASAuthorizationError)?.code != .canceled { apple(nil, nil, nil) }
                            }
                        }
                        .signInWithAppleButtonStyle(scheme == .dark ? .white : .black)
                        .frame(height: 46).disabled(busy)
                        if let client = Bundle.main.object(forInfoDictionaryKey: "GIDClientID") as? String,
                           !client.hasPrefix("unconfigured"), client.hasSuffix(".apps.googleusercontent.com"),
                           let web = Bundle.main.object(forInfoDictionaryKey: "GIDServerClientID") as? String,
                           web.hasSuffix(".apps.googleusercontent.com") {
                            Button(action: google) {
                                HStack(spacing: 10) {
                                    Image("Google").resizable().frame(width: 18, height: 18)
                                    Text("Continue with Google").fontWeight(.medium)
                                }.frame(maxWidth: .infinity).inputSurface()
                            }.buttonStyle(.plain).disabled(busy)
                        }
                        HStack(spacing: 12) {
                            line
                            Text("OR").font(.caption).foregroundStyle(Color.marchMuted)
                            line
                        }
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Email").font(.footnote.weight(.medium))
                            TextField("Email", text: $email, prompt: Text(verbatim: "you@example.com").foregroundColor(.marchMuted))
                                .keyboardType(.emailAddress).textContentType(.username)
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                                .focused($field, equals: .email).submitLabel(.next)
                                .onSubmit { field = .password }.inputSurface(active: field == .email)
                        }
                        VStack(spacing: 8) {
                            HStack {
                                Text("Password").fontWeight(.medium)
                                Spacer()
                                Button("Forgot?") {
                                    let address = email.trimmingCharacters(in: .whitespacesAndNewlines)
                                    guard !address.isEmpty else {
                                        field = .email
                                        resetMessage = "Enter your email address first."
                                        showReset = true
                                        return
                                    }
                                    requestingReset = true
                                    Task {
                                        defer { requestingReset = false; showReset = true }
                                        do {
                                            // TODO: Handle the emailed link in a native reset screen via universal links.
                                            try await API.request("api/auth/request-password-reset", body: [
                                                "email": address, "redirectTo": "/reset-password"
                                            ])
                                            resetMessage = "If you have an account, check your email for a reset link."
                                        } catch {
                                            resetMessage = "Couldn’t request a reset link. Try again."
                                        }
                                    }
                                }.disabled(busy || requestingReset)
                                    .alert("Reset password", isPresented: $showReset) {
                                        Button("OK", role: .cancel) {}
                                    } message: { Text(resetMessage) }
                            }.font(.footnote)
                            HStack {
                                Group {
                                    if visible { TextField("Password", text: $password, prompt: Text("Your password").foregroundColor(.marchMuted)) }
                                    else { SecureField("Password", text: $password, prompt: Text("Your password").foregroundColor(.marchMuted)) }
                                }.textContentType(.password).textInputAutocapitalization(.never)
                                    .autocorrectionDisabled().focused($field, equals: .password)
                                    .onSubmit { if !busy && !email.isEmpty && !password.isEmpty { submit() } }
                                Button {
                                    visible.toggle()
                                } label: {
                                    Image(systemName: visible ? "eye.slash" : "eye").foregroundStyle(Color.marchMuted)
                                }.accessibilityLabel(visible ? "Hide password" : "Show password")
                            }.inputSurface(active: field == .password)
                        }
                        Button(action: submit) {
                            Text(busy ? "Signing in…" : "Sign In").fontWeight(.semibold)
                                .frame(maxWidth: .infinity, minHeight: 46)
                                .foregroundStyle(Color.marchCtaForeground).background(Color.marchLink, in: RoundedRectangle(cornerRadius: 11))
                        }.disabled(busy || email.isEmpty || password.isEmpty)
                            .opacity(email.isEmpty || password.isEmpty ? 0.8 : 1)
                        Button { joining = true } label: {
                            Text("New here? ").foregroundStyle(Color.marchMuted) + Text("Create an account").fontWeight(.semibold)
                        }.frame(maxWidth: .infinity, minHeight: 32).disabled(busy)
                    }.padding(24)
                        .background(Color.marchSurface, in: RoundedRectangle(cornerRadius: 20))
                        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.marchInk.opacity(0.10)))
                        .shadow(color: .black.opacity(scheme == .dark ? 0.35 : 0.06), radius: 24, y: 12)
                    PrivacyButton()
                }.font(.subheadline).frame(maxWidth: 400).padding(20)
                    .frame(maxWidth: .infinity, minHeight: geometry.size.height)
            }.scrollDismissesKeyboard(.interactively)
        }.sheet(isPresented: $joining, onDismiss: {
            // An alert can't appear until the sheet has gone.
            if joined { joined = false; created() }
        }) {
            SignUp(email: $email) { password = ""; joined = true; joining = false }
        }.background {
            ZStack {
                Color.marchGround
                RadialGradient(colors: [Color.marchLink.opacity(scheme == .dark ? 0.16 : 0.10), .clear], center: .topLeading, startRadius: 0, endRadius: 420)
                RadialGradient(colors: [Color.marchBonus.opacity(scheme == .dark ? 0.12 : 0.08), .clear], center: .bottomTrailing, startRadius: 0, endRadius: 400)
            }.ignoresSafeArea()
        }
    }

    private var line: some View { Rectangle().fill(.primary.opacity(0.1)).frame(height: 1) }
}

/// Makes an account with an email address and password.
private struct SignUp: View {
    @Binding var email: String
    let created: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error = ""

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var address: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var valid: Bool { !trimmedName.isEmpty && address.contains("@") && password.count >= 8 }

    var body: some View {
        NavigationStack {
            MarchList {
                Section {
                    TextField("Name", text: $name).textContentType(.name)
                    TextField("Email", text: $email).textContentType(.username).keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("Password", text: $password).textContentType(.newPassword)
                } footer: {
                    Text(error.isEmpty ? "Use at least 8 characters for your password. We’ll email you a link to confirm your address." : error)
                }
                Section {
                    Button(busy ? "Creating account…" : "Create account") { submit() }
                        .fontWeight(.semibold).disabled(busy || !valid)
                } footer: { PrivacyButton().font(.footnote) }
            }
            .navigationTitle("Create account").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(busy) } }
        }.interactiveDismissDisabled(busy)
    }

    private func submit() {
        busy = true
        error = ""
        email = address
        Task {
            defer { busy = false }
            do {
                try await API.request("api/auth/sign-up/email", body: [
                    "name": trimmedName, "email": address, "password": password, "callbackURL": "/"
                ])
                created()
            } catch API.Failure.rejected {
                error = "Couldn’t create an account with that email. If you already have one, sign in instead."
            } catch {
                self.error = "Couldn’t create your account. Check your connection and try again."
            }
        }
    }
}

private extension View {
    func inputSurface(active: Bool = false) -> some View {
        padding(.horizontal, 14).frame(minHeight: 46)
            .background(.primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 9))
            .overlay(RoundedRectangle(cornerRadius: 9).stroke(active ? Color.marchLink : .primary.opacity(0.12)))
    }
}
