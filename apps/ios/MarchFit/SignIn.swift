import AuthenticationServices
import SwiftUI

extension Color {
    static let marchMuted = Color(uiColor: UIColor { traits in
        UIColor(white: traits.userInterfaceStyle == .dark ? 0.68 : 0.38, alpha: 1)
    })
    static let marchBonus = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 1, green: 0.70, blue: 0.20, alpha: 1)
            : UIColor(red: 0.62, green: 0.29, blue: 0.02, alpha: 1)
    })
    static let marchIndigo = Color(red: 0.31, green: 0.27, blue: 0.9)
    static let marchLink = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.60, green: 0.63, blue: 1, alpha: 1)
            : UIColor(red: 0.27, green: 0.22, blue: 0.79, alpha: 1)
    })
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
                    FlipBoard(header: true)
                        .frame(height: reduced ? 110 : 54)
                        .accessibilityAddTraits(.isHeader)
                    VStack(alignment: .leading, spacing: 18) {
                        VStack(alignment: .leading, spacing: 5) {
                            Text("Welcome back").font(.title2.bold())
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
                                .foregroundStyle(.white).background(Color.marchIndigo, in: RoundedRectangle(cornerRadius: 9))
                        }.disabled(busy || email.isEmpty || password.isEmpty)
                            .opacity(email.isEmpty || password.isEmpty ? 0.8 : 1)
                    }.padding(24)
                        .background(scheme == .dark ? Color(white: 0.045) : .white, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(.primary.opacity(0.10)))
                        .shadow(color: .black.opacity(scheme == .dark ? 0.3 : 0.07), radius: 24, y: 12)
                    PrivacyButton()
                }.font(.subheadline).frame(maxWidth: 400).padding(20)
                    .frame(maxWidth: .infinity, minHeight: geometry.size.height)
            }.scrollDismissesKeyboard(.interactively)
        }.background {
            ZStack {
                Color(.systemBackground)
                RadialGradient(colors: [.indigo.opacity(0.20), .clear], center: .topLeading, startRadius: 0, endRadius: 450)
                RadialGradient(colors: [.purple.opacity(0.15), .clear], center: .bottomTrailing, startRadius: 0, endRadius: 400)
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
