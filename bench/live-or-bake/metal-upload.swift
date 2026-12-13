// Measurement B, control: the same RGBA frame put into a Metal texture, the way a native view over the stage would
// show a baked frame without HTTP and canvas. swiftc -O metal-upload.swift -o metal-upload && ./metal-upload f.rgba W H
// Prints JSON: per path, the median and p95 ms of 40 uploads after 5 warm ones.
//   replace: MTLTexture.replace(region:) into a shared texture (CPU copy, the simplest native path)
//   blit:    the bytes copied into a shared MTLBuffer, then a blit into a private (GPU-only) texture, waited for
//   nocopy:  a page-aligned buffer wrapped without a copy (makeBuffer(bytesNoCopy:)), blit, waited for
import Foundation
import Metal

let a = CommandLine.arguments
let data = try! Data(contentsOf: URL(fileURLWithPath: a[1]))
let w = Int(a[2])!, h = Int(a[3])!
precondition(data.count == w * h * 4)
let dev = MTLCreateSystemDefaultDevice()!
let queue = dev.makeCommandQueue()!
let desc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba8Unorm, width: w, height: h, mipmapped: false)
desc.storageMode = .shared
let shared = dev.makeTexture(descriptor: desc)!
let pdesc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba8Unorm, width: w, height: h, mipmapped: false)
pdesc.storageMode = .private
let priv = dev.makeTexture(descriptor: pdesc)!
let staging = dev.makeBuffer(length: data.count, options: .storageModeShared)!
let page = Int(getpagesize())
let alignedLen = (data.count + page - 1) / page * page
var raw: UnsafeMutableRawPointer? = nil
posix_memalign(&raw, page, alignedLen)
data.withUnsafeBytes { raw!.copyMemory(from: $0.baseAddress!, byteCount: data.count) }

func blit(_ buf: MTLBuffer) {
  let cb = queue.makeCommandBuffer()!
  let enc = cb.makeBlitCommandEncoder()!
  enc.copy(from: buf, sourceOffset: 0, sourceBytesPerRow: w * 4, sourceBytesPerImage: w * h * 4, sourceSize: MTLSize(width: w, height: h, depth: 1), to: priv, destinationSlice: 0, destinationLevel: 0, destinationOrigin: MTLOrigin(x: 0, y: 0, z: 0))
  enc.endEncoding()
  cb.commit()
  cb.waitUntilCompleted()
}
func time(_ f: () -> Void) -> [Double] {
  for _ in 0..<5 { f() }
  return (0..<40).map { _ in
    let t = DispatchTime.now().uptimeNanoseconds
    f()
    return Double(DispatchTime.now().uptimeNanoseconds - t) / 1e6
  }.sorted()
}
let paths: [(String, () -> Void)] = [
  ("replace", { data.withUnsafeBytes { shared.replace(region: MTLRegionMake2D(0, 0, w, h), mipmapLevel: 0, withBytes: $0.baseAddress!, bytesPerRow: w * 4) } }),
  ("blit", {
    data.withUnsafeBytes { staging.contents().copyMemory(from: $0.baseAddress!, byteCount: data.count) }
    blit(staging)
  }),
  ("nocopy", {
    let b = dev.makeBuffer(bytesNoCopy: raw!, length: alignedLen, options: .storageModeShared, deallocator: nil)!
    blit(b)
  }),
]
var out: [String: [String: Double]] = [:]
for (name, f) in paths {
  let t = time(f)
  out[name] = ["median": t[t.count / 2], "p95": t[Int(Double(t.count) * 0.95)]]
}
let json = try! JSONSerialization.data(withJSONObject: ["device": dev.name, "width": w, "height": h, "ms": out], options: [.sortedKeys])
print(String(data: json, encoding: .utf8)!)
