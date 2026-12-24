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
    static let marchRose = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.847, green: 0.537, blue: 0.635, alpha: 1) // #D889A2
            : UIColor(red: 0.851, green: 0.482, blue: 0.525, alpha: 1) // #D97B86
    })
    static let marchBonus = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.925, green: 0.816, blue: 0.471, alpha: 1) // #ECD078
            : UIColor(red: 0.769, green: 0.592, blue: 0.173, alpha: 1) // #C4972C
    })
    static let marchIndigo = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.925, green: 0.816, blue: 0.471, alpha: 1) // Buttercream CTA in dark
            : UIColor(red: 0.122, green: 0.188, blue: 0.302, alpha: 1) // Ink Navy CTA in light
    })
    static let marchCtaForeground = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.098, green: 0.125, blue: 0.188, alpha: 1) // Midnight Navy ink on Buttercream
            : UIColor(red: 0.969, green: 0.957, blue: 0.941, alpha: 1) // Cream ink on Ink Navy
    })
    static let marchLink = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.925, green: 0.816, blue: 0.471, alpha: 1) // Buttercream links in dark
            : UIColor(red: 0.851, green: 0.482, blue: 0.525, alpha: 1) // Dusty Rose links in light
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
    let apple: (String?, String?) -> Void
    @State private var nonce: String?
    @Environment(\.accessibilityReduceMotion) private var reduced
    let google: () -> Void
    let submit: () -> Void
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
                            Text("Welcome back").font(.marchDisplay(24)).foregroundStyle(Color.marchInk)
                            Text("Sign in to your account to continue.").foregroundStyle(Color.marchMuted)
                        }
                        SignInWithAppleButton(.signIn) { request in
                            let challenge = UUID().uuidString
                            nonce = challenge
                            request.nonce = challenge
                            request.requestedScopes = [.email]
                        } onCompletion: { result in
                            defer { nonce = nil }
                            switch result {
                            case .success(let response):
                                let credential = response.credential as? ASAuthorizationAppleIDCredential
                                apple(credential?.identityToken.flatMap { String(data: $0, encoding: .utf8) }, nonce)
                            case .failure(let error):
                                if (error as? ASAuthorizationError)?.code != .canceled { apple(nil, nil) }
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
                                .foregroundStyle(Color.marchCtaForeground).background(Color.marchIndigo, in: RoundedRectangle(cornerRadius: 11))
                        }.disabled(busy || email.isEmpty || password.isEmpty)
                            .opacity(email.isEmpty || password.isEmpty ? 0.8 : 1)
                    }.padding(24)
                        .background(Color.marchSurface, in: RoundedRectangle(cornerRadius: 20))
                        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.marchInk.opacity(0.10)))
                        .shadow(color: .black.opacity(scheme == .dark ? 0.35 : 0.06), radius: 24, y: 12)
                    PrivacyButton()
                }.font(.subheadline).frame(maxWidth: 400).padding(20)
                    .frame(maxWidth: .infinity, minHeight: geometry.size.height)
            }.scrollDismissesKeyboard(.interactively)
        }.background {
            ZStack {
                Color.marchGround
                RadialGradient(colors: [Color.marchRose.opacity(scheme == .dark ? 0.16 : 0.10), .clear], center: .topLeading, startRadius: 0, endRadius: 420)
                RadialGradient(colors: [Color.marchBonus.opacity(scheme == .dark ? 0.12 : 0.08), .clear], center: .bottomTrailing, startRadius: 0, endRadius: 400)
            }.ignoresSafeArea()
        }
    }

    private var line: some View { Rectangle().fill(.primary.opacity(0.1)).frame(height: 1) }
}

private extension View {
    func inputSurface(active: Bool = false) -> some View {
        padding(.horizontal, 14).frame(minHeight: 46)
            .background(.primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 9))
            .overlay(RoundedRectangle(cornerRadius: 9).stroke(active ? Color.marchLink : .primary.opacity(0.12)))
    }
}
