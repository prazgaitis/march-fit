import Foundation

/// Geometry and timing for the holding-hands M, without any drawing.
/// A port of apps/web/components/brand/ribbon-motion.ts; change both together.
///
/// Each figure is a leg and an arm in a 176 x 164 box. The right figure is a
/// mirror of the left, so poses are always written from the left one's side.
struct RibbonPoint {
    var x, y: Double
    init(_ x: Double, _ y: Double) { self.x = x; self.y = y }
    func moved(_ u: RibbonPoint, _ k: Double) -> RibbonPoint { RibbonPoint(x + u.x * k, y + u.y * k) }
    func distance(to p: RibbonPoint) -> Double { hypot(x - p.x, y - p.y) }
}

struct RibbonPose {
    /// Foot and shoulder offsets.
    var fx = 0.0, fy = 0.0, sx = 0.0, sy = 0.0
    /// Hand offset, on top of the shoulder's.
    var hx = 0.0, hy = 0.0
    /// Arm angle in degrees; -90 is straight up. nil rests in the logo pose.
    var angle: Double?
    /// How far the hand trails the arm, in degrees.
    var bend = 0.0
    /// Space kept between the hand and the middle of the M.
    var gap = 0.0
    /// 0 is an open hand, 1 a fist.
    var fist = 0.0
}

/// `lift` is how far the front hand is from the back one; its shadow spreads with it.
struct RibbonFrame {
    var left = RibbonPose()
    var right = RibbonPose()
    var lift = 0.0
}

struct RibbonHit { let at, x, y: Double; let angles: [Double] }
struct RibbonSpark { let from, to: RibbonPoint; let opacity: Double }

enum RibbonGeometry {
    static let width = 176.0
    static let half = 20.5

    static func clamp(_ x: Double, _ lo: Double = 0, _ hi: Double = 1) -> Double { min(hi, max(lo, x)) }
    static func mix(_ a: Double, _ b: Double, _ t: Double) -> Double { a + (b - a) * t }
    static func direction(_ degrees: Double) -> RibbonPoint {
        RibbonPoint(cos(degrees * .pi / 180), sin(degrees * .pi / 180))
    }

    private static func bezier(_ a: RibbonPoint, _ b: RibbonPoint, _ c: RibbonPoint, _ d: RibbonPoint, _ t: Double) -> RibbonPoint {
        let u = 1 - t
        let (i, j, k, l) = (u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t)
        return RibbonPoint(i * a.x + j * b.x + k * c.x + l * d.x, i * a.y + j * b.y + k * c.y + l * d.y)
    }

    /// The leg as [corner start, corner, corner end] triples; corners are quadratic curves.
    static func legCorners(_ pose: RibbonPose, right: Bool) -> [[RibbonPoint]] {
        let bottom = 164 + pose.fy, top = 35 + pose.sy
        func p(_ side: Double, _ y: Double, _ dx: Double = 0) -> RibbonPoint {
            let x = mix(half + pose.sx, half + pose.fx, (y - top) / (bottom - top)) + side * half + dx
            return RibbonPoint(right ? width - x : x, y)
        }
        let a = 5.0, b = 18.5
        return [
            [p(-1, top + a), p(-1, top), p(-1, top, a)],
            [p(1, top, -a), p(1, top), p(1, top + a)],
            [p(1, bottom - b), p(1, bottom), p(1, bottom, -b)],
            [p(-1, bottom, b), p(-1, bottom), p(-1, bottom - b)],
        ]
    }

    /// The arm's outline, plus `fold`: 1 in the logo pose, 0 with the arm straight up.
    static func armOutline(_ pose: RibbonPose, right: Bool) -> (points: [RibbonPoint], fold: Double) {
        let rest = right ? RibbonPoint(49, 71) : RibbonPoint(54, 68)
        let restAngle = atan2(rest.y, rest.x) * 180 / .pi
        let restReach = hypot(rest.x, rest.y)
        let wanted = min(pose.angle ?? restAngle, restAngle)
        // Leaning outward is the mirror image of leaning inward.
        let outward = wanted < -90
        let angle = outward ? -180 - wanted : wanted
        let fold = clamp((angle + 90) / (restAngle + 90))

        let anchorX = mix(half, 34, fold), anchorY = 30.0
        let aim = direction(angle)
        var reach = restReach
        if !outward {
            // Stretch a little on the way up so the hands can meet over the middle.
            reach *= 1 + 0.3 * sin(.pi * clamp(fold / 0.56))
            if aim.x > 0.05 { reach = min(reach, ((right ? 83 : 88) - pose.gap - anchorX) / aim.x) }
        }

        func shift(_ x: Double, _ y: Double) -> RibbonPoint { RibbonPoint(x + pose.sx, y + pose.sy) }
        let hand = shift(anchorX + aim.x * reach + pose.hx, anchorY + aim.y * reach + pose.hy)
        let from = shift(anchorX, anchorY)
        let heading = atan2(hand.y - from.y, hand.x - from.x) * 180 / .pi
            + pose.bend * pow(clamp(reach / restReach), 2) * (outward ? -1 : 1)
        let u = direction(heading)
        let radius = half * (1 + 0.16 * pose.fist)
        let upper = hand.moved(RibbonPoint(u.y, -u.x), radius)
        let lower = hand.moved(RibbonPoint(-u.y, u.x), radius)

        let start = shift(0, 43)
        let inner = shift(mix(41, 22, fold * fold), 43)
        let lean = direction(mix(-90, 0, fold))
        let crown = fold == 1
            ? shift(23, 0)
            : inner.moved(RibbonPoint(lean.y, -lean.x), mix(41, 43, fold)).moved(lean, mix(24, 0, fold))
        let toCrown = crown.distance(to: start)
        let toUpper = upper.distance(to: crown)
        let toLower = lower.distance(to: inner)
        let under = direction(mix(-90, 40, fold))

        let split = 0.3
        func rim(_ t: Double) -> RibbonPoint {
            t < split
                ? bezier(start, start.moved(RibbonPoint(0, -1), toCrown * 0.574), crown.moved(lean, toCrown * -0.349), crown, t / split)
                : bezier(crown, crown.moved(lean, toUpper * 0.18), upper.moved(u, toUpper * -0.375), upper, (t - split) / (1 - split))
        }
        // The near edge folds over the front of the leg, whatever the arm is doing.
        func hem(_ t: Double) -> RibbonPoint {
            if t < split {
                let a = RibbonPoint(start.x + mix(11, 5, fold), start.y - 5)
                let b = RibbonPoint(inner.x - mix(11, 8, fold), inner.y - mix(5, 7, fold))
                return bezier(start, a, b, inner, t / split)
            }
            return bezier(inner, inner.moved(under, toLower * 0.2), lower.moved(u, toLower * -0.4), lower, (t - split) / (1 - split))
        }

        let steps = 28, cap = 14
        var points = (0...steps).map { rim(Double($0) / Double(steps)) }
        points += (1..<cap).map { hand.moved(direction(heading - 90 + 180 * Double($0) / Double(cap)), radius) }
        points += (0...steps).reversed().map { hem(Double($0) / Double(steps)) }

        return (points.map { q in
            let x = outward ? 2 * (half + pose.sx) - q.x : q.x
            return RibbonPoint(right ? width - x : x, q.y)
        }, fold)
    }
}

// MARK: - Timing. Times are seconds from the start of the motion.

private enum Ease { case inOut, into, out }
private struct Key {
    let time, value: Double
    let ease: Ease
    init(_ time: Double, _ value: Double, _ ease: Ease = .inOut) { self.time = time; self.value = value; self.ease = ease }
}

private func eased(_ kind: Ease, _ x: Double) -> Double {
    switch kind {
    case .into: return pow(x, 3)
    case .out: return 1 - pow(1 - x, 3)
    case .inOut: return x < 0.5 ? 4 * pow(x, 3) : 1 - pow(-2 * x + 2, 3) / 2
    }
}

private func track(_ t: Double, _ keys: [Key]) -> Double {
    guard t > keys[0].time else { return keys[0].value }
    for i in 1..<keys.count where t <= keys[i].time {
        let a = keys[i - 1], b = keys[i]
        return RibbonGeometry.mix(a.value, b.value, eased(b.ease, (t - a.time) / (b.time - a.time)))
    }
    return keys[keys.count - 1].value
}

/// A wobble that starts at `at` and dies away.
private func ring(_ t: Double, _ at: Double, _ hz: Double, _ damping: Double) -> Double {
    t < at ? 0 : exp(-damping * (t - at)) * sin((t - at) * hz * 2 * .pi)
}

/// Up and back down between `a` and `b`.
private func arc(_ t: Double, _ a: Double, _ b: Double) -> Double {
    t <= a || t >= b ? 0 : sin(.pi * (t - a) / (b - a))
}

/// A loose wrist: the hand points where the arm was a moment ago.
private func swing(_ t: Double, _ keys: [Key]) -> (angle: Double, bend: Double) {
    let angle = track(t, keys)
    return (angle, RibbonGeometry.clamp(0.75 * (track(t - 0.05, keys) - angle), -30, 30))
}

/// Past both arms' resting angles, so each one stops exactly at the logo pose.
private let down = 56.0

enum RibbonMotion: CaseIterable {
    case slap, bump, highFive, handshake, miss, stride

    private static let overhead = [-150.0, -120, -90, -60, -30]
    private static let around = [-112.0, -90, -68, 68, 90, 112]

    /// Seconds, or nil for a loop.
    var duration: Double? {
        switch self {
        case .slap: return 1.6
        case .bump: return 1.7
        case .highFive: return 2.4
        case .handshake: return 3.1
        case .miss: return 3.7
        case .stride: return nil
        }
    }

    var hits: [RibbonHit] {
        switch self {
        case .slap: return [RibbonHit(at: 0.66, x: 88, y: 92, angles: Self.around)]
        case .bump: return [RibbonHit(at: 0.5, x: 90.5, y: 26, angles: Self.around)]
        case .highFive: return [RibbonHit(at: 0.72, x: 88, y: -52, angles: Self.overhead)]
        case .handshake: return [
            RibbonHit(at: 0.58, x: 88, y: -46, angles: Self.overhead),
            RibbonHit(at: 1.16, x: 88, y: 92, angles: Self.around),
            RibbonHit(at: 1.82, x: 90.5, y: 26, angles: Self.around),
        ]
        case .miss: return [RibbonHit(at: 2.3, x: 88, y: -52, angles: Self.overhead)]
        case .stride: return []
        }
    }

    func frame(_ t: Double) -> RibbonFrame {
        switch self {
        case .slap: return Self.slapFrame(t)
        case .bump: return Self.bumpFrame(t)
        case .highFive: return Self.highFiveFrame(t)
        case .handshake: return Self.handshakeFrame(t)
        case .miss: return Self.missFrame(t)
        case .stride: return Self.strideFrame(t)
        }
    }

    /// Short lines that fly out from where the hands meet.
    func sparks(_ t: Double) -> [RibbonSpark] {
        func reach(_ from: Double, _ to: Double, _ x: Double) -> Double {
            RibbonGeometry.mix(from, to, eased(.out, RibbonGeometry.clamp(x)))
        }
        return hits.flatMap { hit -> [RibbonSpark] in
            let age = (t - hit.at) / 0.34
            guard age > 0, age < 1 else { return [] }
            let inner = reach(30, 62, age), outer = max(inner, reach(40, 66, age * 1.7))
            let center = RibbonPoint(hit.x, hit.y)
            return hit.angles.map {
                let d = RibbonGeometry.direction($0)
                return RibbonSpark(from: center.moved(d, inner), to: center.moved(d, outer), opacity: RibbonGeometry.clamp(4 * (1 - age)))
            }
        }
    }

    /// One hand waits; the other swings down onto it.
    private static func slapFrame(_ t: Double) -> RibbonFrame {
        let give = ring(t, 0.66, 2, 5), windUp = arc(t, 0.12, 0.66)
        let l = swing(t, [Key(0, down), Key(0.4, 38), Key(0.6, 34), Key(0.66, 36), Key(0.7, down, .out)])
        let r = swing(t, [Key(0, down), Key(0.36, -62), Key(0.5, -78, .out), Key(0.66, 54, .into), Key(0.7, down)])
        return RibbonFrame(
            left: RibbonPose(fx: -3 * give, sx: 6 * give, sy: 3 * windUp + 8 * give, hx: -3 * give, hy: 15 * give, angle: l.angle, bend: l.bend),
            right: RibbonPose(fx: -3 * give, sx: -7 * windUp + 9 * give, sy: -6 * windUp + 10 * give, hx: 3 * give, hy: 15 * give, angle: r.angle, bend: r.bend,
                              gap: track(t, [Key(0, 0), Key(0.2, 16), Key(0.5, 16), Key(0.66, 0, .into)])),
            lift: track(t, [Key(0, 0), Key(0.3, 1), Key(0.52, 1), Key(0.66, 0, .into)])
        )
    }

    /// Lean back, knuckles together, then open into the grip.
    private static func bumpFrame(_ t: Double) -> RibbonFrame {
        let jolt = ring(t, 0.5, 3, 8), settle = ring(t, 1.04, 2.1, 6.5)
        let lean = track(t, [Key(0, 0), Key(0.26, -15), Key(0.38, -18, .out), Key(0.5, 7, .into), Key(0.74, 4), Key(1.08, 0)])
        var pose = RibbonPose()
        pose.angle = track(t, [Key(0, down), Key(0.24, -6), Key(0.38, -3), Key(0.5, -8, .into), Key(0.74, -8), Key(1.08, down)])
        pose.fist = track(t, [Key(0, 0), Key(0.2, 1), Key(0.74, 1), Key(0.95, 0)])
        pose.gap = track(t, [Key(0, 0), Key(0.16, 23), Key(0.26, 30), Key(0.38, 31), Key(0.5, 20, .into), Key(0.74, 20), Key(1.02, 0)])
        pose.sx = lean - 6 * jolt + 4 * settle
        pose.hx = -max(0, lean) + 6 * jolt - 4 * settle
        pose.sy = abs(lean) / 6 + 5 * settle
        pose.hy = 6 * settle
        pose.fx = -2 * jolt
        return RibbonFrame(left: pose, right: pose)
    }

    /// Palms meet overhead, press, grip, and come down together.
    private static func highFiveFrame(_ t: Double) -> RibbonFrame {
        let press = ring(t, 0.72, 2.4, 6), settle = ring(t, 1.62, 2.1, 6.5), land = ring(t, 1.02, 2.4, 8)
        let hop = 18 * arc(t, 0.5, 1.02), crouch = 6 * arc(t, 0.28, 0.55)
        func pose(_ late: Double, _ side: Double) -> RibbonPose {
            let arm = swing(t, [Key(0, down), Key(0.4 + late, -98), Key(0.57 + late, -113, .out), Key(0.72, -50, .into), Key(1.16, -50), Key(1.66, down)])
            var p = RibbonPose()
            p.angle = arm.angle
            p.bend = arm.bend
            p.gap = track(t, [Key(0, 0), Key(0.22, 20), Key(0.57, 20), Key(0.72, 0, .into)])
            p.fx = -3 * land
            p.fy = -hop
            p.sx = 5 * press + 4 * settle
            p.sy = crouch - hop + 5 * land + 5 * settle
            p.hx = (4 * side - 5) * press - 4 * settle
            p.hy = 9 * press + 6 * settle
            return p
        }
        return RibbonFrame(left: pose(0, 1), right: pose(0.03, -1),
                           lift: track(t, [Key(0, 0), Key(0.3, 1), Key(0.57, 1), Key(0.72, 0, .into)]))
    }

    /// Slap high, slap low, bump, grip.
    private static func handshakeFrame(_ t: Double) -> RibbonFrame {
        let high = ring(t, 0.58, 2.8, 9), low = ring(t, 1.16, 2.6, 8)
        let jolt = ring(t, 1.82, 3, 8), settle = ring(t, 2.32, 2.1, 6)
        let hop = 14 * arc(t, 0.4, 0.8)
        let crouch = 6 * arc(t, 0.2, 0.44) + 5 * arc(t, 0.85, 1.14)
        let lean = track(t, [Key(1.3, 0), Key(1.58, -15), Key(1.7, -18, .out), Key(1.82, 7, .into), Key(2.02, 4), Key(2.36, 0)])
        let arm = swing(t, [
            Key(0, down), Key(0.3, -98), Key(0.43, -112, .out), Key(0.58, -50, .into), Key(0.72, -50),
            Key(0.94, -16), Key(1.02, -20, .out), Key(1.16, down, .into), Key(1.3, down),
            Key(1.56, -6), Key(1.7, -3), Key(1.82, -8, .into), Key(2.02, -8), Key(2.36, down),
        ])
        var p = RibbonPose()
        p.angle = arm.angle
        p.bend = arm.bend
        p.fist = track(t, [Key(1.32, 0), Key(1.52, 1), Key(2.02, 1), Key(2.22, 0)])
        p.gap = track(t, [
            Key(0, 0), Key(0.18, 20), Key(0.43, 20), Key(0.58, 0, .into), Key(0.72, 0),
            Key(0.92, 24), Key(1.02, 24), Key(1.16, 0, .into), Key(1.3, 0),
            Key(1.44, 23), Key(1.58, 30), Key(1.7, 31), Key(1.82, 20, .into), Key(2.02, 20), Key(2.3, 0),
        ])
        p.fx = -3 * low
        p.fy = -hop
        p.sx = lean + 4 * high + 6 * low
        p.sx += -6 * jolt + 5 * settle
        p.sy = crouch - hop + 7 * low + 6 * settle
        p.hx = -max(0, lean) - 4 * high - 4 * low
        p.hx += 6 * jolt - 5 * settle
        p.hy = 8 * high + 11 * low + 8 * settle
        return RibbonFrame(left: p, right: p, lift: track(t, [
            Key(0, 0), Key(0.25, 1), Key(0.43, 1), Key(0.58, 0, .into), Key(0.72, 0),
            Key(0.92, 1), Key(1.02, 1), Key(1.16, 0, .into),
        ]))
    }

    /// One goes high, one goes low; they get it on the second try.
    private static func missFrame(_ t: Double) -> RibbonFrame {
        let trip = track(t, [Key(0.56, 0), Key(0.76, 8, .into), Key(0.88, 11, .out), Key(1.22, 10), Key(1.6, 0)])
        let sag = track(t, [Key(0.74, 0), Key(0.9, 5), Key(1.25, 6), Key(1.6, 0)])
        let hop = 17 * arc(t, 0.5, 0.84) + 17 * arc(t, 2.08, 2.58)
        let crouch = 6 * arc(t, 0.28, 0.55) + 7 * arc(t, 1.85, 2.12)
        let wobble = ring(t, 0.88, 3.2, 7), press = ring(t, 2.3, 2.4, 6), settle = ring(t, 3.08, 2.1, 6.5)
        func pose(_ keys: [Key], _ miss: Double) -> RibbonPose {
            let arm = swing(t, keys)
            var p = RibbonPose()
            p.angle = arm.angle
            p.bend = arm.bend
            p.gap = track(t, [Key(0, 0), Key(0.22, 20), Key(0.56, 20), Key(0.76, miss), Key(1.24, miss), Key(1.62, 20), Key(2.13, 20), Key(2.3, 0, .into)])
            p.fy = -hop
            p.sx = trip + 5 * press + 4 * settle
            p.sy = sag + crouch - hop
            p.sy += 3 * wobble + 5 * settle
            p.hx = -5 * press - 4 * settle
            p.hy = 9 * press + 6 * settle + 5 * wobble
            return p
        }
        let l = [
            Key(0, down), Key(0.4, -98), Key(0.56, -113, .out), Key(0.74, -62, .into), Key(0.86, -55, .out), Key(1.22, -56),
            Key(1.62, -70), Key(1.95, -98), Key(2.13, -112, .out), Key(2.3, -50, .into), Key(2.66, -50), Key(3.12, down),
        ]
        let r = [
            Key(0, down), Key(0.4, -94), Key(0.56, -108, .out), Key(0.76, 4, .into), Key(0.88, 14, .out), Key(1.26, 12),
            Key(1.68, -60), Key(1.98, -98), Key(2.16, -112, .out), Key(2.3, -50, .into), Key(2.66, -50), Key(3.12, down),
        ]
        return RibbonFrame(left: pose(l, -4), right: pose(r, 17),
                           lift: track(t, [Key(0, 0), Key(0.3, 1), Key(2.13, 1), Key(2.3, 0, .into)]))
    }

    /// Walking on the spot, for loading.
    private static func strideFrame(_ t: Double) -> RibbonFrame {
        let phase = t / 1.7 * 2 * .pi, step = sin(phase)
        let ramp = track(t, [Key(0, 0), Key(0.6, 1)])
        let dip = 2.4 * cos(2 * phase) * ramp
        let leftUp = ramp * pow(max(0, step), 2), rightUp = ramp * pow(max(0, -step), 2)
        func pose(_ up: Double, _ side: Double) -> RibbonPose {
            var p = RibbonPose()
            p.fx = 3.5 * up
            p.fy = -15 * up
            p.sx = side * 3.2 * step * ramp
            p.sy = -6 * up + dip * 0.5
            p.hx = -0.2 * p.sx
            p.hy = dip - 3 * (leftUp + rightUp) - p.sy
            return p
        }
        return RibbonFrame(left: pose(leftUp, 1), right: pose(rightUp, -1))
    }
}
