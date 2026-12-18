import SwiftUI

struct FlipBoard: View {
    enum Layout { case stacked, single }
    var layout: Layout = .single
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var start = Date()
    @State private var settled = false

    var body: some View {
        TimelineView(.animation(paused: reduced || settled)) { clock in
            let time = reduced || settled ? 2 : clock.date.timeIntervalSince(start)
            GeometryReader { proxy in
                let width = min(52, proxy.size.width / 8.2)
                VStack(spacing: width * 0.16) {
                    if layout == .stacked {
                        row("MARCH", width, time, delay: 0)
                        row("FITNESS", width, time, delay: 0.32)
                    } else {
                        row("FITNESS", width, time, delay: 0.89, previous: " MARCH ")
                    }
                }
                .position(x: proxy.size.width / 2, y: proxy.size.height / 2)
            }
        }
        .background(Color(white: 0.035).ignoresSafeArea())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading March Fitness")
        .task {
            try? await Task.sleep(for: .seconds(1.65))
            settled = true
        }
    }

    private func row(_ word: String, _ w: CGFloat, _ time: Double, delay: Double, previous: String? = nil) -> some View {
        HStack(spacing: w * 0.085) {
            ForEach(Array(word.enumerated()), id: \.offset) { index, letter in
                let t = time - Double(index) * 0.052
                let initial = previous.map { String(Array($0)[index]) }
                let first = initial != nil && t < delay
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
    let from: String
    let to: String
    let progress: Double
    let w: CGFloat

    private func half(_ letter: String, top: Bool) -> some View {
        Text(letter).font(.system(size: w * 1.03, weight: .black, design: .rounded))
            .minimumScaleFactor(0.65).lineLimit(1).foregroundStyle(.white)
            .frame(width: w, height: w * 1.45)
            .background(LinearGradient(colors: [Color(white: 0.24), Color(white: 0.105)], startPoint: .topLeading, endPoint: .bottomTrailing))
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
            Color.black.frame(height: 1)
            HStack {
                ForEach(0..<2) { i in
                    if i == 1 { Spacer() }
                    Capsule().fill(.gray.gradient).frame(width: 2, height: w * 0.17)
                }
            }
        }
        .frame(width: w, height: w * 1.45)
        .clipShape(RoundedRectangle(cornerRadius: w * 0.09))
    }
}
