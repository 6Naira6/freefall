// Draws Freefall's icon (a glowing orb on a dark rounded square) and a menu-bar template image.
import AppKit

func png(_ size: Int, _ path: String, _ draw: (CGContext, CGFloat) -> Void) {
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
                             samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  draw(NSGraphicsContext.current!.cgContext, CGFloat(size))
  NSGraphicsContext.restoreGraphicsState()
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
}

let out = CommandLine.arguments[1]
png(1024, "\(out)/icon-1024.png") { c, s in
  let inset = s * 0.1, r = CGRect(x: inset, y: inset, width: s - 2 * inset, height: s - 2 * inset)
  let bg = CGPath(roundedRect: r, cornerWidth: r.width * 0.225, cornerHeight: r.width * 0.225, transform: nil)
  c.addPath(bg); c.clip()
  let space = CGColorSpaceCreateDeviceRGB()
  let bgGrad = CGGradient(colorsSpace: space, colors: [CGColor(red: 0.16, green: 0.16, blue: 0.22, alpha: 1), CGColor(red: 0.05, green: 0.05, blue: 0.08, alpha: 1)] as CFArray, locations: [0, 1])!
  c.drawLinearGradient(bgGrad, start: CGPoint(x: 0, y: s), end: CGPoint(x: 0, y: 0), options: [])
  // glow
  let center = CGPoint(x: s / 2, y: s * 0.54)
  let glow = CGGradient(colorsSpace: space, colors: [CGColor(red: 0.85, green: 0.47, blue: 0.34, alpha: 0.55), CGColor(red: 0.31, green: 0.55, blue: 1, alpha: 0)] as CFArray, locations: [0, 1])!
  c.drawRadialGradient(glow, startCenter: center, startRadius: 0, endCenter: center, endRadius: s * 0.38, options: [])
  // orb
  let orb = CGGradient(colorsSpace: space, colors: [CGColor(red: 1, green: 1, blue: 1, alpha: 1), CGColor(red: 0.85, green: 0.47, blue: 0.34, alpha: 1), CGColor(red: 0.31, green: 0.45, blue: 1, alpha: 1)] as CFArray, locations: [0, 0.45, 1])!
  c.drawRadialGradient(orb, startCenter: CGPoint(x: center.x - s * 0.05, y: center.y + s * 0.06), startRadius: 0, endCenter: center, endRadius: s * 0.17, options: [])
  // fall trail
  c.setLineCap(.round)
  for (i, dx) in [-0.09, 0.0, 0.09].enumerated() {
    c.setStrokeColor(CGColor(red: 1, green: 1, blue: 1, alpha: 0.35 - Double(i % 2) * 0.12))
    c.setLineWidth(s * 0.022)
    c.move(to: CGPoint(x: s / 2 + s * dx, y: s * 0.32)); c.addLine(to: CGPoint(x: s / 2 + s * dx, y: s * (0.22 + Double(i % 2) * 0.04))); c.strokePath()
  }
}
// Menu-bar template: black orb with a trail, transparent background (macOS tints it).
for (size, name) in [(18, "tray"), (36, "tray@2x")] {
  png(size, "\(out)/\(name)Template.png") { c, s in
    c.setFillColor(CGColor(gray: 0, alpha: 1))
    c.fillEllipse(in: CGRect(x: s * 0.28, y: s * 0.42, width: s * 0.44, height: s * 0.44))
    c.setStrokeColor(CGColor(gray: 0, alpha: 1)); c.setLineWidth(s * 0.09); c.setLineCap(.round)
    for dx in [-0.16, 0.0, 0.16] { c.move(to: CGPoint(x: s * (0.5 + dx), y: s * 0.3)); c.addLine(to: CGPoint(x: s * (0.5 + dx), y: s * 0.12)); c.strokePath() }
  }
}
