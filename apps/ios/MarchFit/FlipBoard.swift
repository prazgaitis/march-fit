import SwiftUI

struct FlipBoard: View {
    enum Layout { case stacked, single }
    var layout: Layout = .single
    var header = false
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var start = Date()
    @State private var settled = false
    @State private var returning = false

    var body: some View {
        TimelineView(.animation(paused: reduced || settled)) { clock in
            let time = reduced || settled ? 2 : clock.date.timeIntervalSince(start)
            GeometryReader { proxy in
                let width = min(header ? 34 : 52, proxy.size.width / 8.2)
                VStack(spacing: width * 0.16) {
                    if layout == .stacked || (header && reduced) {
                        row("MARCH", width, time, delay: 0)
                        row("FITNESS", width, time, delay: 0.32)
                    } else if header {
                        row(returning ? " MARCH " : "FITNESS", width, time,
                            delay: 0, previous: returning ? "FITNESS" : " MARCH ")
                    } else {
                        row("FITNESS", width, time, delay: 0.89, previous: " MARCH ")
                    }
                }
                .position(x: proxy.size.width / 2, y: proxy.size.height / 2)
            }
        }
        .background((header ? Color.clear : Color(.systemBackground)).ignoresSafeArea())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(header ? "March Fitness" : "Loading March Fitness")
        .task(id: reduced) {
            guard !reduced else { return }
            do {
                if !header {
                    try await Task.sleep(for: .seconds(1.65))
                    settled = true
                    return
                }
                // Pause the timeline while each word is fully visible.
                returning = true
                settled = true
                while !Task.isCancelled {
                    try await Task.sleep(for: .seconds(returning ? 2 : 3))
                    returning.toggle()
                    start = Date()
                    settled = false
                    try await Task.sleep(for: .milliseconds(660))
                    settled = true
                }
            } catch { return }
        }
    }

    private func row(_ word: String, _ w: CGFloat, _ time: Double, delay: Double, previous: String? = nil) -> some View {
        HStack(spacing: w * 0.085) {
            ForEach(Array(word.enumerated()), id: \.offset) { index, letter in
                let t = time - Double(index) * 0.052
                let initial = previous.map { String(Array($0)[index]) }
                let first = initial != nil && delay > 0 && t < delay
                let phase = first ? t : t - delay
                let interim = String(Array("3170426")[index])
                let from = first || initial == nil ? (phase < 0.15 ? " " : interim) : initial!
                let to = phase < 0.15 && (first || initial == nil) ? interim : (first ? initial! : String(letter))
                let progress = first || initial == nil ? (phase < 0.15 ? phase / 0.15 : (phase - 0.15) / 0.25) : phase / 0.32
                Flap(from: from, to: to, progress: min(1, max(0, progress)), w: w)
            }
        }
    }
}

private struct Flap: View {
    @Environment(\.colorScheme) private var scheme
    private var dark: Bool { scheme == .dark }
    let from: String
    let to: String
    let progress: Double
    let w: CGFloat

    private func half(_ letter: String, top: Bool) -> some View {
        Text(letter).font(.custom("AlfaSlabOne-Regular", fixedSize: w * 1.03))
            .minimumScaleFactor(0.65).lineLimit(1).foregroundStyle(dark ? Color.white : Color(white: 0.09))
            .frame(width: w, height: w * 1.45)
            .background(LinearGradient(colors: dark ? [Color(white: 0.24), Color(white: 0.105)] : [.white, Color(white: 0.84)], startPoint: .topLeading, endPoint: .bottomTrailing))
            .frame(height: w * 0.725, alignment: top ? .top : .bottom).clipped()
    }

    var body: some View {
        let falling = progress < 0.5
        ZStack {
            VStack(spacing: 0) {
                half(to, top: true)
                half(from, top: false)
            }
            half(falling ? from : to, top: falling)
                .overlay(Color.black.opacity(0.45 * sin(progress * .pi)))
                .overlay(alignment: .bottom) {
                    if progress > 0 && progress < 1 {
                        LinearGradient(colors: [Color(white: 0.38), Color(white: 0.86), Color(white: 0.46)], startPoint: .leading, endPoint: .trailing).frame(height: 1.5)
                    }
                }
                .rotation3DEffect(.degrees((falling ? -progress : 1 - progress) * 180),
                                  axis: (1, 0, 0), anchor: falling ? .bottom : .top, perspective: 0.45)
                .offset(y: w * (falling ? -0.3625 : 0.3625))
            Color.black.opacity(dark ? 1 : 0.45).frame(height: 1)
            HStack {
                ForEach(0..<2) { i in
                    if i == 1 { Spacer() }
                    Capsule().fill(.gray.gradient).frame(width: 2, height: w * 0.17)
                }
            }
        }
        .frame(width: w, height: w * 1.45)
        .clipShape(RoundedRectangle(cornerRadius: w * 0.09))
        .overlay(RoundedRectangle(cornerRadius: w * 0.09).stroke(.primary.opacity(0.14), lineWidth: 0.6))
        .shadow(color: .black.opacity(0.2), radius: 1, y: 2)
    }
}
