import SwiftUI

/// The holding-hands M. Motions play once and end on the plain logo, except
/// `.stride`, which loops. Raised arms draw outside the frame, so leave room above.
struct RibbonMark: View {
    var motion: RibbonMotion?
    var width: CGFloat = 112
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var start = Date.now.addingTimeInterval(0.35)
    @State private var finished = false

    var body: some View {
        TimelineView(.animation(paused: motion == nil || reduced || finished)) { clock in
            RibbonCanvas(motion: motion, time: time(at: clock.date))
                .frame(width: width * RibbonCanvas.bounds.width / 176, height: width * RibbonCanvas.bounds.height / 176)
                .offset(
                    x: width * RibbonCanvas.bounds.midX / 176 - width / 2,
                    y: width * RibbonCanvas.bounds.midY / 176 - width * 164 / 176 / 2
                )
        }
        // The canvas is larger than the mark, but only the mark takes up space.
        .frame(width: width, height: width * 164 / 176)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .task {
            guard let duration = motion?.duration else { return }
            try? await Task.sleep(for: .seconds(max(0, start.timeIntervalSinceNow) + duration))
            finished = true
        }
    }

    private func time(at now: Date) -> Double? {
        guard let motion, !reduced, !finished else { return nil }
        let t = max(0, now.timeIntervalSince(start))
        if let duration = motion.duration, t >= duration { return nil }
        return t
    }
}

/// Full-screen loading view.
struct RibbonSplash: View {
    var body: some View {
        ZStack {
            Color.marchGround.ignoresSafeArea()
            VStack(spacing: 18) {
                RibbonMark(motion: .stride, width: 96)
                Text("March Fitness").font(.marchDisplay(22)).foregroundStyle(Color.marchInk.opacity(0.9))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading March Fitness")
    }
}

/// The logo and name, for the top of the sign-in screen.
struct RibbonHeader: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        HStack(spacing: 16) {
            RibbonMark(motion: .slap, width: 42)
                .frame(width: 64, height: 64)
                .background {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .fill(Color.marchSurface)
                        .stroke(Color.marchInk.opacity(0.1), lineWidth: 1)
                        .shadow(color: .black.opacity(scheme == .dark ? 0.35 : 0.08), radius: 12, y: 6)
                }
            VStack(alignment: .leading, spacing: 6) {
                Text("March Fitness").font(.marchDisplay(28)).foregroundStyle(Color.marchInk)
                HStack(spacing: 0) {
                    RibbonColors(scheme).left.main
                    RibbonColors(scheme).right.main
                }
                .frame(width: 84, height: 4)
                .clipShape(Capsule())
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("March Fitness")
    }
}

/// A finished action: the mark plays, with a tap you can feel when the hands meet.
struct RibbonCelebration: View {
    /// nil shows the plain logo, for results that aren't worth celebrating.
    let motion: RibbonMotion?
    let title: String
    var detail: String?
    @State private var landed = 0

    var body: some View {
        VStack(spacing: 8) {
            RibbonMark(motion: motion, width: 128)
                .padding(.top, 96)
                .padding(.bottom, 20)
            Text(title).font(.marchDisplay(26)).foregroundStyle(Color.marchInk)
            if let detail { Text(detail).foregroundStyle(Color.marchMuted) }
        }
        .multilineTextAlignment(.center)
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.marchGround.ignoresSafeArea())
        .sensoryFeedback(.impact(weight: .medium), trigger: landed)
        .task {
            AccessibilityNotification.Announcement([title, detail].compactMap { $0 }.joined(separator: ", ")).post()
            var elapsed = -0.35
            for hit in motion?.hits ?? [] {
                try? await Task.sleep(for: .seconds(hit.at - elapsed))
                if Task.isCancelled { return }
                elapsed = hit.at
                landed += 1
            }
        }
    }
}

/// The app version. Five taps open every motion the mark has.
struct VersionRow: View {
    @State private var showing = false

    var body: some View {
        LabeledContent("Version", value: "\(info("CFBundleShortVersionString")) (\(info("CFBundleVersion")))")
            .contentShape(Rectangle())
            .onTapGesture(count: 5) { showing = true }
            .fullScreenCover(isPresented: $showing) { RibbonGallery() }
    }

    private func info(_ key: String) -> String { Bundle.main.infoDictionary?[key] as? String ?? "" }
}

/// Every motion, one at a time. Tap for the next.
private struct RibbonGallery: View {
    @Environment(\.dismiss) private var dismiss
    @State private var step = 0

    var body: some View {
        let motions = RibbonMotion.allCases, index = step % motions.count
        RibbonCelebration(motion: motions[index], title: title(motions[index]), detail: "\(index + 1) of \(motions.count)")
            // A new identity restarts the motion and its haptics.
            .id(step)
            .contentShape(Rectangle())
            .onTapGesture { step += 1 }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            .accessibilityHint("Shows the next animation")
            .overlay(alignment: .topTrailing) {
                Button { dismiss() } label: {
                    Image(systemName: "xmark").font(.body.bold()).foregroundStyle(Color.marchInk)
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .accessibilityLabel("Close")
                .padding(8)
            }
    }

    private func title(_ motion: RibbonMotion) -> String {
        switch motion {
        case .slap: return "Slap"
        case .bump: return "Fist bump"
        case .highFive: return "High five"
        case .handshake: return "Handshake"
        case .miss: return "Missed high five"
        case .stride: return "Walk"
        }
    }
}

/// Ink Navy + Dusty Rose in light mode, Rose Berry + Buttercream in dark.
private struct RibbonColors {
    struct Side { let top, main, low, shade: Color }
    let left, right: Side

    init(_ scheme: ColorScheme) {
        if scheme == .dark {
            left = Side(top: Color(hex: 0xE19AB0), main: Color(hex: 0xD889A2), low: Color(hex: 0xC2718C), shade: Color(hex: 0x4E1B32))
            right = Side(top: Color(hex: 0xF2DB90), main: Color(hex: 0xECD078), low: Color(hex: 0xDDBD60), shade: Color(hex: 0x6B4A0C))
        } else {
            left = Side(top: Color(hex: 0x2B4066), main: Color(hex: 0x1F304D), low: Color(hex: 0x1A2943), shade: Color(hex: 0x060C18))
            right = Side(top: Color(hex: 0xE28E97), main: Color(hex: 0xD97B86), low: Color(hex: 0xCB6B77), shade: Color(hex: 0x6E2431))
        }
    }
}

private struct RibbonCanvas: View {
    /// Everything a motion can reach, in the mark's 176 x 164 units.
    static let bounds = CGRect(x: -60, y: -124, width: 296, height: 304)

    let motion: RibbonMotion?
    /// nil draws the plain logo.
    let time: Double?
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Canvas { ctx, size in
            let scale = size.width / Self.bounds.width
            ctx.scaleBy(x: scale, y: scale)
            ctx.translateBy(x: -Self.bounds.minX, y: -Self.bounds.minY)

            let frame = time.flatMap { motion?.frame($0) } ?? RibbonFrame()
            let colors = RibbonColors(scheme)
            let left = RibbonGeometry.armOutline(frame.left, right: false)
            let right = RibbonGeometry.armOutline(frame.right, right: true)
            let leftArm = path(left.points), rightArm = path(right.points)

            drawLeg(&ctx, frame.left, isRight: false, arm: leftArm, colors: colors.left)
            drawLeg(&ctx, frame.right, isRight: true, arm: rightArm, colors: colors.right)

            ctx.fill(leftArm, with: armShading(colors.left, fold: left.fold, y: frame.left.sy))
            // The front hand's shadow spreads as it lifts away from the back one.
            let lift = frame.lift
            shadow(ctx, of: rightArm, on: leftArm, color: colors.left.shade, blur: 6 * scale, opacity: 0.5, x: -6 - 9 * lift, y: 1 + 13 * lift)
            shadow(ctx, of: rightArm, on: leftArm, color: colors.left.shade, blur: 1.5 * scale, opacity: 0.42 * (1 - 0.75 * lift), x: -1.8 - 7 * lift, y: 0.3 + 9 * lift)
            ctx.fill(rightArm, with: armShading(colors.right, fold: right.fold, y: frame.right.sy))

            guard let time, let motion else { return }
            for spark in motion.sparks(time) {
                var line = Path()
                line.move(to: point(spark.from))
                line.addLine(to: point(spark.to))
                ctx.stroke(line, with: .color(Color.marchInk.opacity(spark.opacity)), style: StrokeStyle(lineWidth: 6, lineCap: .round))
            }
        }
    }

    private func drawLeg(_ ctx: inout GraphicsContext, _ pose: RibbonPose, isRight: Bool, arm: Path, colors: RibbonColors.Side) {
        var leg = Path()
        for corner in RibbonGeometry.legCorners(pose, right: isRight) {
            if leg.isEmpty { leg.move(to: point(corner[0])) } else { leg.addLine(to: point(corner[0])) }
            leg.addQuadCurve(to: point(corner[2]), control: point(corner[1]))
        }
        leg.closeSubpath()
        ctx.fill(leg, with: shading([colors.low, colors.main], from: 40 + pose.sy, to: 164 + pose.sy))
        // The arm folds over the front of its leg, so its shadow is always there.
        let scale = ctx.transform.a
        shadow(ctx, of: arm, on: leg, color: colors.shade, blur: 6 * scale, opacity: 0.5, x: 0, y: 8)
        shadow(ctx, of: arm, on: leg, color: colors.shade, blur: 1.5 * scale, opacity: 0.42, x: 0, y: 2.4)
    }

    private func shadow(_ ctx: GraphicsContext, of shape: Path, on surface: Path, color: Color, blur: CGFloat, opacity: Double, x: Double, y: Double) {
        var ctx = ctx
        ctx.clip(to: surface)
        ctx.addFilter(.blur(radius: blur))
        ctx.fill(shape.offsetBy(dx: x, dy: y), with: .color(color.opacity(opacity)))
    }

    private func armShading(_ colors: RibbonColors.Side, fold: Double, y: Double) -> GraphicsContext.Shading {
        shading([colors.top, colors.main], from: RibbonGeometry.mix(-70, 0, fold) + y, to: RibbonGeometry.mix(60, 120, fold) + y)
    }

    private func shading(_ colors: [Color], from: Double, to: Double) -> GraphicsContext.Shading {
        .linearGradient(
            Gradient(stops: [.init(color: colors[0], location: 0), .init(color: colors[1], location: 0.55)]),
            startPoint: CGPoint(x: 0, y: from), endPoint: CGPoint(x: 0, y: to)
        )
    }

    private func path(_ points: [RibbonPoint]) -> Path {
        var path = Path()
        path.addLines(points.map(point))
        path.closeSubpath()
        return path
    }

    private func point(_ p: RibbonPoint) -> CGPoint { CGPoint(x: p.x, y: p.y) }
}

extension Color {
    init(hex: UInt32, alpha: Double = 1) {
        self.init(
            red: Double((hex >> 16) & 0xFF) / 255.0,
            green: Double((hex >> 8) & 0xFF) / 255.0,
            blue: Double(hex & 0xFF) / 255.0,
            opacity: alpha
        )
    }
}
