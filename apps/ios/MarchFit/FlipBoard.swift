import SwiftUI

/// Holding-Hands Ribbon M brand mark and motion views.
/// Adapts automatically between Daylight (Ink Navy + Dusty Rose on Warm Cream)
/// and Midnight (Rose Berry + Buttercream on Midnight Navy).
struct FlipBoard: View {
    enum Layout { case stacked, single }
    var layout: Layout = .single
    var header = false
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var start = Date()

    private var isDark: Bool { scheme == .dark }

    private var leftTop: Color { isDark ? Color(hex: 0xE19AB0) : Color(hex: 0x2B4066) }
    private var leftMain: Color { isDark ? Color(hex: 0xD889A2) : Color(hex: 0x1F304D) }
    private var leftLow: Color { isDark ? Color(hex: 0xC2718C) : Color(hex: 0x1A2943) }

    private var rightTop: Color { isDark ? Color(hex: 0xF2DB90) : Color(hex: 0xE28E97) }
    private var rightMain: Color { isDark ? Color(hex: 0xECD078) : Color(hex: 0xD97B86) }
    private var rightLow: Color { isDark ? Color(hex: 0xDDBD60) : Color(hex: 0xCB6B77) }

    private var groundColor: Color { isDark ? Color(hex: 0x141A27) : Color(hex: 0xF7F4F0) }
    private var cardColor: Color { isDark ? Color(hex: 0x192030) : Color.white }
    private var inkColor: Color { isDark ? Color(hex: 0xF7F4F0) : Color(hex: 0x1F304D) }
    private var shadeLeft: Color { isDark ? Color(hex: 0x4E1B32) : Color(hex: 0x060C18) }
    private var shadeRight: Color { isDark ? Color(hex: 0x6B4A0C) : Color(hex: 0x6E2431) }

    var body: some View {
        TimelineView(.animation(paused: reduced)) { clock in
            let t = reduced ? 2.4 : clock.date.timeIntervalSince(start)
            if header {
                headerLockup(time: t)
            } else {
                splashLoader(time: t)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(header ? "March Fitness" : "Loading March Fitness")
    }

    private func headerLockup(time t: Double) -> some View {
        let squeeze = dampedRing(t: t, at: 0.72, hz: 2.1, damp: 6.5)
        let enter = easeOut5(clamp(t / 0.65))
        return HStack(spacing: 16) {
            ZStack {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(cardColor)
                    .overlay(
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .stroke(inkColor.opacity(0.10), lineWidth: 1)
                    )
                    .shadow(color: .black.opacity(isDark ? 0.35 : 0.08), radius: 12, y: 6)
                RibbonCanvas(
                    left: RibbonPose(
                        offsetX: -14 * (1 - enter),
                        shoulderX: 4 * squeeze,
                        shoulderY: 4 * squeeze,
                        handX: 4 * squeeze,
                        handY: 5 * squeeze
                    ),
                    right: RibbonPose(
                        offsetX: -14 * (1 - enter),
                        shoulderX: 4 * squeeze,
                        shoulderY: 4 * squeeze,
                        handX: 4 * squeeze,
                        handY: 5 * squeeze
                    ),
                    leftColors: (leftTop, leftMain, leftLow),
                    rightColors: (rightTop, rightMain, rightLow),
                    shades: (shadeLeft, shadeRight)
                )
                .padding(11)
            }
            .frame(width: 64, height: 64)

            VStack(alignment: .leading, spacing: 6) {
                Text("March Fitness")
                    .font(.marchDisplay(28))
                    .foregroundStyle(inkColor)
                HStack(spacing: 0) {
                    Capsule().fill(leftMain)
                    Capsule().fill(rightMain)
                }
                .frame(width: 84, height: 4)
                .clipShape(Capsule())
            }
        }
    }

    private func splashLoader(time t: Double) -> some View {
        let phase = (t / 1.7) * 2 * .pi
        let s = sin(phase)
        let ramp = easeInOut(clamp(t / 0.5))
        let liftL = ramp * pow(max(0, s), 2)
        let liftR = ramp * pow(max(0, -s), 2)
        let sway = 3.0 * s * ramp
        let dip = 2.2 * cos(2 * phase) * ramp

        return ZStack {
            groundColor.ignoresSafeArea()
            VStack(spacing: 18) {
                RibbonCanvas(
                    left: RibbonPose(
                        footX: 3.5 * liftL,
                        footY: -15 * liftL,
                        shoulderX: sway,
                        shoulderY: -6 * liftL + dip * 0.5,
                        handX: sway * 0.8,
                        handY: dip - 3 * (liftL + liftR)
                    ),
                    right: RibbonPose(
                        footX: 3.5 * liftR,
                        footY: -15 * liftR,
                        shoulderX: -sway,
                        shoulderY: -6 * liftR + dip * 0.5,
                        handX: -sway * 0.8,
                        handY: dip - 3 * (liftL + liftR)
                    ),
                    leftColors: (leftTop, leftMain, leftLow),
                    rightColors: (rightTop, rightMain, rightLow),
                    shades: (shadeLeft, shadeRight)
                )
                .frame(width: 112, height: 104)

                Text("March Fitness")
                    .font(.marchDisplay(22))
                    .foregroundStyle(inkColor.opacity(0.9))
            }
        }
    }
}

private struct RibbonPose {
    var offsetX: Double = 0
    var footX: Double = 0
    var footY: Double = 0
    var shoulderX: Double = 0
    var shoulderY: Double = 0
    var handX: Double = 0
    var handY: Double = 0
}

private struct RibbonCanvas: View {
    let left: RibbonPose
    let right: RibbonPose
    let leftColors: (Color, Color, Color)
    let rightColors: (Color, Color, Color)
    let shades: (Color, Color)

    var body: some View {
        Canvas { ctx, size in
            let padX: CGFloat = 14, padY: CGFloat = 18
            let totalW: CGFloat = 176 + padX * 2
            let totalH: CGFloat = 164 + padY * 2
            let scale = min(size.width / totalW, size.height / totalH)
            let dx = (size.width - totalW * scale) / 2 + padX * scale
            let dy = (size.height - totalH * scale) / 2 + padY * scale
            ctx.translateBy(x: dx, y: dy)
            ctx.scaleBy(x: scale, y: scale)

            let lLeg = legPath(pose: left, right: false)
            let rLeg = legPath(pose: right, right: true)
            let lArm = armPath(pose: left, right: false)
            let rArm = armPath(pose: right, right: true)

            let lLegGrad = GraphicsContext.Shading.linearGradient(
                Gradient(colors: [leftColors.2, leftColors.1]),
                startPoint: CGPoint(x: 0, y: 40), endPoint: CGPoint(x: 0, y: 164)
            )
            let rLegGrad = GraphicsContext.Shading.linearGradient(
                Gradient(colors: [rightColors.2, rightColors.1]),
                startPoint: CGPoint(x: 0, y: 40), endPoint: CGPoint(x: 0, y: 164)
            )
            let lArmGrad = GraphicsContext.Shading.linearGradient(
                Gradient(colors: [leftColors.0, leftColors.1]),
                startPoint: CGPoint(x: 0, y: 0), endPoint: CGPoint(x: 0, y: 120)
            )
            let rArmGrad = GraphicsContext.Shading.linearGradient(
                Gradient(colors: [rightColors.0, rightColors.1]),
                startPoint: CGPoint(x: 0, y: 0), endPoint: CGPoint(x: 0, y: 124)
            )

            // Left leg + fold shadow under left arm
            ctx.fill(lLeg, with: lLegGrad)
            ctx.drawLayer { layer in
                layer.clip(to: lLeg)
                layer.addFilter(.blur(radius: 4.5))
                layer.translateBy(x: 0, y: 6)
                layer.fill(lArm, with: .color(shades.0.opacity(0.45)))
            }

            // Right leg + fold shadow under right arm
            ctx.fill(rLeg, with: rLegGrad)
            ctx.drawLayer { layer in
                layer.clip(to: rLeg)
                layer.addFilter(.blur(radius: 4.5))
                layer.translateBy(x: 0, y: 6)
                layer.fill(rArm, with: .color(shades.1.opacity(0.45)))
            }

            // Left arm + overlap shadow from right hand crossing on top
            ctx.fill(lArm, with: lArmGrad)
            ctx.drawLayer { layer in
                layer.clip(to: lArm)
                layer.addFilter(.blur(radius: 4.5))
                layer.translateBy(x: -5, y: 1.5)
                layer.fill(rArm, with: .color(shades.0.opacity(0.5)))
            }

            // Right arm on top
            ctx.fill(rArm, with: rArmGrad)
        }
    }

    private func legPath(pose p: RibbonPose, right: Bool) -> Path {
        let W = 176.0, R = 20.5
        func pt(_ x: Double, _ y: Double) -> CGPoint {
            CGPoint(x: right ? W - x - p.offsetX : x + p.offsetX, y: y)
        }
        let fx = R + p.footX, fy = 164.0 + p.footY
        let tx = R + p.shoulderX, ty = 35.0 + p.shoulderY
        let rt = 5.0, rb = 18.5
        func at(_ side: Double, _ y: Double) -> Double {
            tx + (fx - tx) * ((y - ty) / (fy - ty)) + side * R
        }

        var path = Path()
        path.move(to: pt(at(-1, ty + rt), ty + rt))
        path.addQuadCurve(to: pt(at(-1, ty) + rt, ty), control: pt(at(-1, ty), ty))
        path.addLine(to: pt(at(1, ty) - rt, ty))
        path.addQuadCurve(to: pt(at(1, ty + rt), ty + rt), control: pt(at(1, ty), ty))
        path.addLine(to: pt(at(1, fy - rb), fy - rb))
        path.addQuadCurve(to: pt(at(1, fy) - rb, fy), control: pt(at(1, fy), fy))
        path.addLine(to: pt(at(-1, fy) + rb, fy))
        path.addQuadCurve(to: pt(at(-1, fy - rb), fy - rb), control: pt(at(-1, fy), fy))
        path.closeSubpath()
        return path
    }

    private func armPath(pose p: RibbonPose, right: Bool) -> Path {
        let W = 176.0, R = 20.5
        func pt(_ x: Double, _ y: Double) -> CGPoint {
            CGPoint(x: right ? W - x - p.offsetX : x + p.offsetX, y: y)
        }
        func s(_ x: Double, _ y: Double) -> (Double, Double) { (x + p.shoulderX, y + p.shoulderY) }
        func bez(_ a: (Double, Double), _ b: (Double, Double), _ c: (Double, Double), _ d: (Double, Double), _ t: Double) -> (Double, Double) {
            let u = 1 - t
            return (
                u*u*u*a.0 + 3*u*u*t*b.0 + 3*u*t*t*c.0 + t*t*t*d.0,
                u*u*u*a.1 + 3*u*u*t*b.1 + 3*u*t*t*c.1 + t*t*t*d.1
            )
        }

        let hx = (right ? 83.0 : 88.0) + p.handX
        let hy = (right ? 101.0 : 98.0) + p.handY
        let dx = hx - 34.0 - p.shoulderX
        let dy = hy - 30.0 - p.shoulderY
        let len = hypot(dx, dy)
        let ux = dx / len, uy = dy / len
        let up = (hx + R * uy, hy - R * ux)
        let lo = (hx - R * uy, hy + R * ux)
        func back(_ q: (Double, Double), _ k: Double) -> (Double, Double) { (q.0 - ux * k, q.1 - uy * k) }

        let A = s(0, 43)
        let split = 0.3
        func hi(_ t: Double) -> (Double, Double) {
            t < split
                ? bez(A, s(0, 15), s(6, 0), s(23, 0), t / split)
                : bez(s(23, 0), s(44, 0), back(up, 44), up, (t - split) / (1 - split))
        }
        func low(_ t: Double) -> (Double, Double) {
            t < split
                ? bez(A, s(5, 38), s(14, 36), s(22, 43), t / split)
                : bez(s(22, 43), s(35, 54), back(lo, 34), lo, (t - split) / (1 - split))
        }

        var path = Path()
        let steps = 24
        for i in 0...steps {
            let p0 = hi(Double(i) / Double(steps))
            if i == 0 { path.move(to: pt(p0.0, p0.1)) }
            else { path.addLine(to: pt(p0.0, p0.1)) }
        }
        // Rounded hand cap at the tip
        let tipCenter = pt(hx, hy)
        let e1 = pt(up.0, up.1)
        let e2 = pt(lo.0, lo.1)
        let a1 = Angle(radians: atan2(e1.y - tipCenter.y, e1.x - tipCenter.x))
        let a2 = Angle(radians: atan2(e2.y - tipCenter.y, e2.x - tipCenter.x))
        path.addArc(center: tipCenter, radius: R, startAngle: a1, endAngle: a2, clockwise: right)

        for i in stride(from: steps, through: 0, by: -1) {
            let p0 = low(Double(i) / Double(steps))
            path.addLine(to: pt(p0.0, p0.1))
        }
        path.closeSubpath()
        return path
    }
}

private func clamp(_ x: Double) -> Double { min(1, max(0, x)) }
private func easeOut5(_ x: Double) -> Double { 1 - pow(1 - x, 5) }
private func easeInOut(_ x: Double) -> Double { x < 0.5 ? 4 * x * x * x : 1 - pow(-2 * x + 2, 3) / 2 }
private func dampedRing(t: Double, at: Double, hz: Double, damp: Double) -> Double {
    t < at ? 0 : exp(-damp * (t - at)) * sin((t - at) * hz * 2 * .pi)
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
