// Cuts a sticker off its plain white background and saves it as a transparent PNG cropped to the drawing.
// swift scripts/cutout.swift in.jpg out.png [longest side, default 512]
// Keeps a pixel when macOS Vision calls it subject (so white inside Otto stays) or when it is not white
// (so stones, confetti and bubbles next to him stay); anti-aliased edges are un-blended from white.
import AppKit
import CoreImage
import Vision

let args = CommandLine.arguments
guard args.count >= 3, let input = CIImage(contentsOf: URL(fileURLWithPath: args[1]), options: [.applyOrientationProperty: true]) else {
  fputs("usage: cutout.swift <in> <out.png> [longest side]\n", stderr); exit(1)
}
let size = Int(args.count > 3 ? args[3] : "512") ?? 512
let context = CIContext()
let w = Int(input.extent.width), h = Int(input.extent.height)
var rgba = [UInt8](repeating: 0, count: w * h * 4)
context.render(input, toBitmap: &rgba, rowBytes: w * 4, bounds: input.extent, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)

// subject mask from Vision, same size as the image (1 = subject)
let handler = VNImageRequestHandler(ciImage: input)
let request = VNGenerateForegroundInstanceMaskRequest()
try handler.perform([request])
var mask = [Float](repeating: 0, count: w * h)
do {
  // without a subject, white inside him (belly, muzzle) would turn see-through
  guard let result = request.results?.first else { fputs("Vision found no subject\n", stderr); exit(1) }
  let buffer = try result.generateScaledMaskForImage(forInstances: result.allInstances, from: handler)
  var gray = [Float](repeating: 0, count: w * h)
  context.render(CIImage(cvPixelBuffer: buffer), toBitmap: &gray, rowBytes: w * 4, bounds: input.extent, format: .Lf, colorSpace: nil)
  mask = gray
}

// white → alpha; anything darker than `solid` is fully opaque, so mid-grey stones stay solid
let solid: Float = 200
var minX = w, minY = h, maxX = -1, maxY = -1
for y in 0..<h {
  for x in 0..<w {
    let i = (y * w + x) * 4
    let c = (0..<3).map { Float(rgba[i + $0]) }
    let colorA = min(1, (255 - c.min()!) / (255 - solid))
    let a = max(mask[y * w + x], colorA < 0.06 ? 0 : colorA)
    for k in 0..<3 { rgba[i + k] = a > 0 ? UInt8(max(0, min(255, (c[k] - (1 - a) * 255) / a))) : 0 }
    rgba[i + 3] = UInt8(a * 255)
    if a > 0.1 { minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y) }
  }
}
guard maxX >= 0 else { fputs("nothing left after cutout\n", stderr); exit(1) }

// premultiply for CoreGraphics, crop to the drawing, scale its longest side to `size`
for i in stride(from: 0, to: rgba.count, by: 4) {
  let a = Float(rgba[i + 3]) / 255
  for k in 0..<3 { rgba[i + k] = UInt8(Float(rgba[i + k]) * a) }
}
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let info = CGImageAlphaInfo.premultipliedLast.rawValue
let full = CGContext(data: &rgba, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: space, bitmapInfo: info)!.makeImage()!
let crop = full.cropping(to: CGRect(x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1))!
let scale = CGFloat(size) / CGFloat(max(crop.width, crop.height))
let ow = Int((CGFloat(crop.width) * scale).rounded()), oh = Int((CGFloat(crop.height) * scale).rounded())
let out = CGContext(data: nil, width: ow, height: oh, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: info)!
out.interpolationQuality = .high
out.draw(crop, in: CGRect(x: 0, y: 0, width: ow, height: oh))
let rep = NSBitmapImageRep(cgImage: out.makeImage()!)
try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[2]))
