// swiftc MarchFit/RibbonMotion.swift Tests/RibbonMotionTest.swift -o /tmp/ribbon-motion && /tmp/ribbon-motion
// Pass --dump to print sampled outlines for comparing with ribbon-motion.ts.
import Foundation

@main struct RibbonMotionTest {
    static func main() {
        if CommandLine.arguments.contains("--dump") { return dump() }
        for motion in RibbonMotion.allCases {
            for i in 0...Int((motion.duration ?? 3.4) * 100) {
                let frame = motion.frame(Double(i) / 100)
                for (pose, right) in [(frame.left, false), (frame.right, true)] {
                    precondition(RibbonGeometry.armOutline(pose, right: right).points.allSatisfy { $0.x.isFinite && $0.y.isFinite })
                }
            }
            guard let end = motion.duration else { continue }
            // Every motion has to finish on the logo.
            let last = motion.frame(end)
            for (pose, right) in [(last.left, false), (last.right, true)] {
                let ended = RibbonGeometry.armOutline(pose, right: right).points
                let logo = RibbonGeometry.armOutline(RibbonPose(), right: right).points
                precondition(zip(ended, logo).allSatisfy { $0.distance(to: $1) < 1 }, "\(motion)")
            }
        }
        print("ok")
    }

    static func dump() {
        for motion in RibbonMotion.allCases {
            for i in 0...80 {
                let t = Double(i) * 0.05
                let frame = motion.frame(t)
                var values = [frame.lift]
                for (pose, right) in [(frame.left, false), (frame.right, true)] {
                    values += RibbonGeometry.legCorners(pose, right: right).flatMap { $0.flatMap { [$0.x, $0.y] } }
                    values += RibbonGeometry.armOutline(pose, right: right).points.flatMap { [$0.x, $0.y] }
                }
                values += motion.sparks(t).flatMap { [$0.from.x, $0.from.y, $0.to.x, $0.to.y, $0.opacity] }
                print("\(motion) \(i) " + values.map { String(format: "%.4f", $0) }.joined(separator: " "))
            }
        }
    }
}
