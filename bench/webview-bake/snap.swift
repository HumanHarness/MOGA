// Probe (throwaway): paints frames of a stage page in a WKWebView in a visible window and reads each back with takeSnapshot, no
// screenshot. Each frame carries a marker row (its number in 16 black or white blocks) so a picture is proved to show
// the frame asked for, as WeftCut's capture marker does (ADR 0159). A 1 ms heartbeat on the main thread, where a native
// UI lives, records how long it was held.
//
//   swift snap.swift <stage url> <width> <height> <snapshot width> <first> <last> <step>
//
// Writes to stdout, per frame: u32 length + JSON line, then u32 length + RGBA bytes (snapshot width × its height);
// then one u32 length + JSON summary with a zero-length picture. Little-endian.
import Cocoa
import WebKit

let a = CommandLine.arguments
// top-level values bound by guard are locals of the script's main; a class cannot capture them, so bind plain globals
func arg<T>(_ i: Int, _ parse: (String) -> T?) -> T {
  if a.count >= 8, let v = parse(a[i]) { return v }
  FileHandle.standardError.write("usage: snap.swift url width height snapshotWidth first last step\n".data(using: .utf8)!)
  exit(2)
}
let url = arg(1) { URL(string: $0) }
let W = arg(2) { Double($0) }
let H = arg(3) { Double($0) }
let SW = arg(4) { Double($0) }
let first = arg(5) { Int($0) }
let last = arg(6) { Int($0) }
let step = arg(7) { Int($0) }
// SNAP_PNG=<dir>: also keep every frame whose number is a multiple of 480 as a PNG there, to look at
let pngDir = ProcessInfo.processInfo.environment["SNAP_PNG"]

let out = FileHandle.standardOutput
func emit(_ json: [String: Any], _ pixels: Data) {
  let j = try! JSONSerialization.data(withJSONObject: json)
  var n = UInt32(j.count).littleEndian
  out.write(Data(bytes: &n, count: 4))
  out.write(j)
  var m = UInt32(pixels.count).littleEndian
  out.write(Data(bytes: &m, count: 4))
  if !pixels.isEmpty { out.write(pixels) }
}
func log(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }
let now = { CFAbsoluteTimeGetCurrent() * 1000 }

// the marker: 16 blocks of 16 × 16 css px along the top-left edge, white for 1, black for 0, frame number low bit first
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

final class Probe: NSObject, WKNavigationDelegate {
  let web: WKWebView
  let window: NSWindow
  var frames: [Int] = []
  var at = 0
  var gaps: [Double] = []
  var lastBeat = now()
  var rows: [[String: Any]] = []

  override init() {
    let cfg = WKWebViewConfiguration()
    cfg.userContentController.addUserScript(WKUserScript(source: markJS, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    // the page lays out at the composition's size (W × H css px) shown at half size, as the Studio fits its stage
    web = WKWebView(frame: NSRect(x: 0, y: 0, width: W / 2, height: H / 2), configuration: cfg)
    web.pageZoom = 0.5
    // a normal, visible window titled as the probe, so a person sees what runs; it keeps painting while it is on
    // screen and not covered (a hidden bake view, with WebKit's occlusion switch, is for the real module to decide)
    window = NSWindow(contentRect: NSRect(x: 80, y: 80, width: W / 2, height: H / 2), styleMask: [.titled, .closable, .miniaturizable],
      backing: .buffered, defer: false)
    window.title = "MOGA bake probe — frame snapshots"
    window.isReleasedWhenClosed = false
    window.contentView = web
    super.init()
    frames = Array(stride(from: first, through: last, by: step))
    web.navigationDelegate = self
    window.makeKeyAndOrderFront(nil)
    Timer.scheduledTimer(withTimeInterval: 0.001, repeats: true) { _ in
      let t = now()
      self.gaps.append(t - self.lastBeat)
      self.lastBeat = t
    }
    log("loading \(url)")
    web.load(URLRequest(url: url))
  }

  func webView(_ w: WKWebView, didFinish _: WKNavigation!) {
    w.callAsyncJavaScript("await window.ready; for (let i = 0; i < 600 && !window.FRAMES; i++) await new Promise((ok) => setTimeout(ok, 50)); return [window.FRAMES || 0, window.SETTLE | 0];", arguments: [:], in: nil, in: .page) { r in
      switch r {
      case .success(let v): log("ready \(String(describing: v))"); self.next()
      case .failure(let e): log("not ready: \(e)"); exit(1)
      }
    }
  }

  func next() {
    guard at < frames.count else { return finish() }
    let n = frames[at]
    at += 1
    let t0 = now()
    // paint frame n, mark it, and let the compositor show it (two animation frames, one more for a grade)
    let js = """
      await window.renderFrameIndex(n);
      window.__mark(n);
      const settle = (window.SETTLE | 0) + 2;
      for (let i = 0; i < settle; i++) await new Promise((ok) => requestAnimationFrame(ok));
      """
    web.callAsyncJavaScript(js, arguments: ["n": n], in: nil, in: .page) { r in
      if case .failure(let e) = r { log("frame \(n): \(e)") }
      let t1 = now()
      let c = WKSnapshotConfiguration()
      c.snapshotWidth = NSNumber(value: SW)
      c.afterScreenUpdates = true
      self.web.takeSnapshot(with: c) { img, err in
        let t2 = now()
        guard let img, let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
          log("frame \(n): no picture \(String(describing: err))")
          self.next()
          return
        }
        let w = cg.width, h = cg.height
        var px = Data(count: w * h * 4)
        px.withUnsafeMutableBytes { p in
          let ctx = CGContext(
            data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
          ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        }
        let t3 = now()
        // read the marker: the centre of each block, scaled to the picture
        let k = Double(w) / W
        var got = 0
        px.withUnsafeBytes { (p: UnsafeRawBufferPointer) in
          for i in 0..<16 {
            let x = Int((Double(i) * 16 + 8) * k), y = Int(8 * k)
            if p[(y * w + x) * 4] > 127 { got |= 1 << i }
          }
        }
        let row: [String: Any] = [
          "n": n, "w": w, "h": h, "paintMs": t1 - t0, "snapshotMs": t2 - t1, "readbackMs": t3 - t2,
          "marker": got, "ok": got == (n & 0xffff),
        ]
        if let dir = pngDir, n % 480 == 0, let rep = img.tiffRepresentation.flatMap(NSBitmapImageRep.init(data:)),
          let png = rep.representation(using: .png, properties: [:])
        {
          try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("frame-\(n).png"))
        }
        self.rows.append(row)
        emit(row, px)
        self.next()
      }
    }
  }

  func finish() {
    let g = gaps.sorted()
    let pick = { (q: Double) in g.isEmpty ? 0 : g[min(g.count - 1, Int(Double(g.count) * q))] }
    emit(
      [
        "done": true, "frames": rows.count, "markerOk": rows.filter { ($0["ok"] as? Bool) == true }.count,
        "mainThreadGapMs": ["p50": pick(0.5), "p95": pick(0.95), "p99": pick(0.99), "max": g.last ?? 0, "over16": g.filter { $0 > 16 }.count, "over50": g.filter { $0 > 50 }.count],
      ], Data())
    exit(0)
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let probe = Probe()
app.run()
