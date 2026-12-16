// Draws the app icon: a stack lane like the one in the review page. Run by scripts/build-app.sh when AppIcon.icns is missing.
import AppKit

let size = 1024.0
let image = NSImage(size: NSSize(width: size, height: size))
image.lockFocus()

// macOS icon grid: the shape fills 824 of 1024 points
let tile = NSRect(x: 100, y: 100, width: 824, height: 824)
let shape = NSBezierPath(roundedRect: tile, xRadius: 185, yRadius: 185)
NSGradient(starting: NSColor(red: 0.16, green: 0.19, blue: 0.25, alpha: 1), ending: NSColor(red: 0.07, green: 0.09, blue: 0.13, alpha: 1))!.draw(in: shape, angle: -90)

let green = NSColor(red: 0.18, green: 0.64, blue: 0.31, alpha: 1)
let purple = NSColor(red: 0.51, green: 0.31, blue: 0.87, alpha: 1)
let laneX = 330.0
let rows = [720.0, 540.0, 360.0]

// the lane
green.setStroke()
let lane = NSBezierPath()
lane.move(to: NSPoint(x: laneX, y: 288))
lane.line(to: NSPoint(x: laneX, y: rows[0]))
lane.lineWidth = 26
lane.lineCapStyle = .round
lane.stroke()

for (i, y) in rows.enumerated() {
  // a PR on the stack, the top one in review
  let color = i == 0 ? purple : green
  color.setFill()
  NSBezierPath(ovalIn: NSRect(x: laneX - 48, y: y - 48, width: 96, height: 96)).fill()
  NSColor(white: 1, alpha: i == 0 ? 0.92 : 0.55).setFill()
  NSBezierPath(roundedRect: NSRect(x: 420, y: y - 34, width: i == 0 ? 360 : 300 - Double(i) * 30, height: 68), xRadius: 34, yRadius: 34).fill()
}
// trunk
NSColor(white: 1, alpha: 0.35).setStroke()
let trunk = NSBezierPath(ovalIn: NSRect(x: laneX - 30, y: 220, width: 60, height: 60))
trunk.lineWidth = 16
trunk.stroke()

image.unlockFocus()
let png = NSBitmapImageRep(data: image.tiffRepresentation!)!.representation(using: .png, properties: [:])!
try! png.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
