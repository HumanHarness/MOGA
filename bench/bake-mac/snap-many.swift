// Bench (macOS): how many frames a second a set of WKWebViews give back of the stage, painting in parallel, without a
// screenshot. View i paints frames i, i + views, i + 2·views, … of [first, last]; each frame is painted at the
// composition's size, read back with takeSnapshot at full size and proved by a marker row (its number in 16 black or white
// blocks), then written as raw RGBA to <out>/<n>.rgba. Each view sits in a small visible window (WebKit stops painting a
// view that is hidden or covered). A 1 ms heartbeat on the main thread records how long it was held.
//
//   swift snap-many.swift <stage url> <width> <height> <views> <first> <last> <out dir> [<offset> <stride>]
//
// Prints one JSON line: wall time, frames, frames a second, marker matches, per-view paint and snapshot p50/p95.
import Cocoa
import WebKit

let a = CommandLine.arguments
if a.count < 8 || URL(string: a[1]) == nil || [2, 3, 4, 5, 6].contains(where: { Double(a[$0]) == nil }) {
  FileHandle.standardError.write("usage: snap-many.swift url width height views first last outDir\n".data(using: .utf8)!)
  exit(2)
}
// plain top-level lets: a class cannot capture values bound by a top-level guard
let url = URL(string: a[1])!
let W = Double(a[2])!
let H = Double(a[3])!
let views = Int(a[4])!
let first = Int(a[5])!
let last = Int(a[6])!
// optional: this process paints only frames offset, offset + stride, … (several processes share a stretch)
let offset = a.count > 8 ? Int(a[8]) ?? 0 : 0
let stride0 = a.count > 9 ? Int(a[9]) ?? 1 : 1
// SETTLE_RAF: animation frames waited after painting before the snapshot (2: as the first probe; 0: none)
let settleRaf = Int(ProcessInfo.processInfo.environment["SETTLE_RAF"] ?? "2") ?? 2
// PLACE: where the views' windows are, as a bake must not show them: visible (side by side on screen), offscreen (moved
// past every screen's edge), transparent (on screen, fully transparent, clicks passing through), behind (below every
// other window, at the desktop's level)
let place = ProcessInfo.processInfo.environment["PLACE"] ?? "visible"
let outDir = URL(fileURLWithPath: a[7])
try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
func log(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }
let now = { CFAbsoluteTimeGetCurrent() * 1000 }

let markJS = """
  window.__mark = (n) => {
    let m = document.getElementById('__probe_mark');
    if (!m) {
      m = document.createElement('div');
      m.id = '__probe_mark';
      m.style.cssText = 'position:fixed;left:0;top:0;width:256px;height:16px;display:flex;z-index:2147483647;pointer-events:none';
      for (let i = 0; i < 16; i++) { const b = document.createElement('div'); b.style.cssText = 'width:16px;height:16px'; m.appendChild(b); }
      document.body.appendChild(m);
    }
    [...m.children].forEach((b, i) => (b.style.background = (n >> i) & 1 ? '#fff' : '#000'));
  };
  """

var started = 0.0
var finished = 0
var allRows: [[String: Any]] = []
var gaps: [Double] = []

func q(_ v: [Double], _ p: Double) -> Double {
  let s = v.sorted()
  return s.isEmpty ? 0 : s[min(s.count - 1, Int(Double(s.count) * p))]
}

func finishAll() {
  let frames = allRows.count
  let wall = now() - started
  let paint = allRows.compactMap { $0["paintMs"] as? Double }
  let snap = allRows.compactMap { $0["snapshotMs"] as? Double }
  let summary: [String: Any] = [
    "views": views, "frames": frames, "wallMs": wall, "startAt": started, "endAt": now(), "fps": Double(frames) / (wall / 1000),
    "markerOk": allRows.filter { ($0["ok"] as? Bool) == true }.count,
    "paintMs": ["p50": q(paint, 0.5), "p95": q(paint, 0.95)], "snapshotMs": ["p50": q(snap, 0.5), "p95": q(snap, 0.95)],
    "mainThreadGapMs": ["p50": q(gaps, 0.5), "p95": q(gaps, 0.95), "max": gaps.max() ?? 0, "over50": gaps.filter { $0 > 50 }.count],
  ]
  let j = try! JSONSerialization.data(withJSONObject: summary)
  FileHandle.standardOutput.write(j)
  FileHandle.standardOutput.write("\n".data(using: .utf8)!)
  exit(0)
}

final class Painter: NSObject, WKNavigationDelegate {
  let web: WKWebView
  let window: NSWindow
  let frames: [Int]
  var at = 0
  var ready = false
  static var waiting = 0

  init(index: Int) {
    frames = Array(stride(from: first + offset + index * stride0, through: last, by: views * stride0))
    let cfg = WKWebViewConfiguration()
    cfg.userContentController.addUserScript(WKUserScript(source: markJS, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    // laid out at the composition's size shown at a quarter, each in its own small window, side by side
    let k = 0.25
    web = WKWebView(frame: NSRect(x: 0, y: 0, width: W * k, height: H * k), configuration: cfg)
    web.pageZoom = k
    let slot = offset + index
    let col = slot % 4, row = slot / 4
    window = NSWindow(
      contentRect: NSRect(x: 40 + Double(col) * (W * k + 10), y: 80 + Double(row) * (H * k + 40), width: W * k, height: H * k),
      styleMask: [.titled], backing: .buffered, defer: false)
    window.title = "MOGA bake bench \(index + 1)/\(views)"
    window.isReleasedWhenClosed = false
    window.contentView = web
    super.init()
    web.navigationDelegate = self
    switch place {
    case "offscreen":
      window.setFrameOrigin(NSPoint(x: -20000 - Double(slot) * (W * k + 10), y: -20000))
      window.orderFrontRegardless()
    case "transparent":
      window.alphaValue = 0
      window.ignoresMouseEvents = true
      window.orderFrontRegardless()
    case "behind":
      window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) - 1)
      window.ignoresMouseEvents = true
      window.orderBack(nil)
    default:
      window.orderFrontRegardless()
    }
    Painter.waiting += 1
    web.load(URLRequest(url: url))
  }

  func webView(_ w: WKWebView, didFinish _: WKNavigation!) {
    w.callAsyncJavaScript(
      "await window.ready; for (let i = 0; i < 600 && !window.FRAMES; i++) await new Promise((ok) => setTimeout(ok, 50)); return window.FRAMES || 0;",
      arguments: [:], in: nil, in: .page
    ) { r in
      if case .failure(let e) = r { log("not ready: \(e)"); exit(1) }
      Painter.waiting -= 1
      // every view starts together, once all are loaded
      if Painter.waiting == 0 {
        started = now()
        for p in painters { p.next() }
      }
    }
  }

  func next() {
    guard at < frames.count else {
      finished += 1
      if finished == views { finishAll() }
      return
    }
    let n = frames[at]
    at += 1
    let t0 = now()
    let js = """
      await window.renderFrameIndex(n);
      window.__mark(n);
      const settle = settle0 > 0 ? (window.SETTLE | 0) + settle0 : 0;
      for (let i = 0; i < settle; i++) await new Promise((ok) => requestAnimationFrame(ok));
      """
    web.callAsyncJavaScript(js, arguments: ["n": n, "settle0": settleRaf], in: nil, in: .page) { r in
      if case .failure(let e) = r { log("frame \(n): \(e)") }
      let t1 = now()
      let c = WKSnapshotConfiguration()
      c.snapshotWidth = NSNumber(value: W / NSScreen.main!.backingScaleFactor)
      c.afterScreenUpdates = true
      self.web.takeSnapshot(with: c) { img, _ in
        let t2 = now()
        guard let img, let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
          log("frame \(n): no picture")
          return self.next()
        }
        let w = cg.width, h = cg.height
        var px = Data(count: w * h * 4)
        px.withUnsafeMutableBytes { p in
          let ctx = CGContext(
            data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
          ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        }
        let k = Double(w) / W
        var got = 0
        px.withUnsafeBytes { (p: UnsafeRawBufferPointer) in
          for i in 0..<16 {
            let x = Int((Double(i) * 16 + 8) * k), y = Int(8 * k)
            if p[(y * w + x) * 4] > 127 { got |= 1 << i }
          }
        }
        try? px.write(to: outDir.appendingPathComponent("\(n).rgba"))
        allRows.append(["n": n, "w": w, "h": h, "paintMs": t1 - t0, "snapshotMs": t2 - t1, "ok": got == (n & 0xffff)])
        self.next()
      }
    }
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
var lastBeat = now()
Timer.scheduledTimer(withTimeInterval: 0.001, repeats: true) { _ in
  let t = now()
  if started > 0 { gaps.append(t - lastBeat) }
  lastBeat = t
}
let painters = (0..<views).map { Painter(index: $0) }
app.run()
