import SwiftUI

struct PrivacyButton: View {
    @State private var presented = false

    var body: some View {
        Button("Privacy") { presented = true }
            .sheet(isPresented: $presented) {
                NavigationStack {
                    MarchList {
                        Section("Your account") {
                            Text("March Fit uses your sign-in details to access your account. Your profile, posts, points and rank are visible to other challenge members. Your age range and max heart rate are optional. Your max heart rate isn’t shown to them.")
                        }
                        Section("Apple Health") {
                            Text("Connecting Apple Health is optional. With permission, March Fit reads supported workouts and sends your account and challenge IDs, workout ID, activity type, local date and start time, duration and available distance to March Fit to prevent duplicates, score activities and publish them to your challenge.")
                            Text("Sync includes eligible workouts since the challenge began and can run in the background. March Fit also reads heart rate during a workout and sends the average, which some challenges use to choose the activity type. The average isn’t saved or shown to anyone. March Fit does not request workout routes.")
                        }
                        Section("Your choices") {
                            Text("Stop sync in Profile → Settings, sign out, or revoke workout access in Apple Health. Stopping sync or deleting a workout in Health leaves existing posts and scores in March Fit. To remove everything, use Settings → Delete account.")
                            Link("Read the full privacy policy", destination: API.site.appending(path: "privacy"))
                        }
                    }
                    .navigationTitle("Privacy")
                    .toolbar { Button("Done") { presented = false } }
                }
            }
    }
}
