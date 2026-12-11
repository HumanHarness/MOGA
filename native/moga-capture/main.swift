// moga-capture (macOS): the stage's frames painted by WebKit and read back without a screenshot, for baking the preview
// (ops/capture-mac.ts, docs/decisions/studio.md#baked-frames). A few WKWebViews paint frames of one stretch in turn,
// each in a window nobody sees (fully transparent, clicks passing through: WebKit stops painting a view it thinks is
// hidden or off every screen), and takeSnapshot reads each one back at the composition's full size. On an M3 four views
// gave 100–130 frames a second of the sample's heaviest stretch, frame for frame the pixels of visible windows.
//
// Asked on stdin, one JSON line a request: {"id", "url" (the stage page), "width", "height", "fit", "frames": [n, …],
// "views" (optional: paint with at most this many of the views)}.
// A new url or size loads every view again (another composition, theme, or version of it). fit: the page is width ×
// height and the stage, laid out at the composition's size, is scaled down whole to it (a smaller picture without
// zooming the page, which keeps small text at WebKit's smallest size). Answers on stdout, in the order asked:
// for each frame a 24-byte header ("MOGF", then id, frame, width, height and length as little-endian uint32) and its
// pixels (RGBA, premultiplied, sRGB); then a header with frame 0xFFFFFFFE (done), or 0xFFFFFFFF and a UTF-8 message
// (failed). Ends when stdin closes. MOGA_CAPTURE_VIEWS sets how many views paint at once (4).
import Cocoa
import WebKit

let out = FileHandle.standardOutput
let writer = DispatchQueue(label: "moga.capture.out")
func log(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }
func header(_ id: UInt32, _ n: UInt32, _ w: Int, _ h: Int, _ len: Int) -> Data {
  var d = Data("MOGF".utf8)
  for v in [id, n, UInt32(w), UInt32(h), UInt32(len)] {
    var le = v.littleEndian
    d.append(Data(bytes: &le, count: 4))
  }
  return d
}
func send(_ parts: Data...) { writer.async { for p in parts { out.write(p) } } }

let viewCount = max(1, Int(ProcessInfo.processInfo.environment["MOGA_CAPTURE_VIEWS"] ?? "4") ?? 4)
/** The page's zoom: its layout stays the composition's size, painted one CSS pixel to a screen pixel (on a Retina
 * screen the window is half the composition's size in points). Smaller, WebKit keeps text at its smallest size and it
 * comes out larger than the page's; larger, the window reaches past the screen and WebKit holds frames back for
 * seconds (measured on an M3). MOGA_CAPTURE_ZOOM overrides it. */
let zoom = Double(ProcessInfo.processInfo.environment["MOGA_CAPTURE_ZOOM"] ?? "") ?? 1 / (NSScreen.main?.backingScaleFactor ?? 1)

final class View: NSObject, WKNavigationDelegate {
  let web: WKWebView
  let window: NSWindow
  var loaded: ((Bool) -> Void)?
  var fit = false

  init(slot: Int) {
    web = WKWebView(frame: NSRect(x: 0, y: 0, width: 480, height: 270), configuration: WKWebViewConfiguration())
    // nothing painted behind the stage: what it leaves transparent stays so, as in the page's own render
    web.setValue(false, forKey: "drawsBackground")
    web.pageZoom = zoom
    window = NSWindow(
      // borderless: a window larger than the screen keeps its size
      contentRect: NSRect(x: 40 + Double(slot) * 20, y: 80, width: 480, height: 270), styleMask: [.borderless],
      backing: .buffered, defer: false)
    window.alphaValue = 0
    window.ignoresMouseEvents = true
    window.collectionBehavior = [.transient, .ignoresCycle, .fullScreenAuxiliary]
    window.isReleasedWhenClosed = false
    window.contentView = web
    super.init()
    web.navigationDelegate = self
    window.orderFrontRegardless()
  }

  func load(_ url: URL, width: Double, height: Double, fit: Bool, _ done: @escaping (Bool) -> Void) {
    self.fit = fit
    window.setContentSize(NSSize(width: width * zoom, height: height * zoom))
    loaded = done
    web.load(URLRequest(url: url))
  }
  private func finish(_ ok: Bool) {
    let f = loaded
    loaded = nil
    f?(ok)
  }
  func webView(_ w: WKWebView, didFinish _: WKNavigation!) {
    w.callAsyncJavaScript(
      """
      document.documentElement.classList.add('flat');
      await window.ready;
      for (let i = 0; i < 600 && !window.FRAMES; i++) await new Promise((ok) => setTimeout(ok, 50));
      const stage = document.getElementById('stage');
      if (fit && stage && window.MOGA?.compiled) {
        stage.style.transformOrigin = '0 0';
        stage.style.transform = `scale(${innerWidth / window.MOGA.compiled.meta.width})`;
      }
      return window.FRAMES || 0;
      """,
      arguments: ["fit": fit], in: nil, in: .page
    ) { r in
      if case .failure(let e) = r { log("stage not ready: \(e)") }
      if case .success(let v) = r, (v as? Int ?? 0) > 0 { self.finish(true) } else { self.finish(false) }
    }
  }
  func webView(_: WKWebView, didFail _: WKNavigation!, withError e: Error) {
    log("load: \(e)")
    finish(false)
  }
  func webView(_: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError e: Error) {
    log("load: \(e)")
    finish(false)
  }

  /** Paints frame n and reads it back at `width` pixels wide. */
  func paint(_ n: Int, width: Double, _ done: @escaping (Data?, Int, Int) -> Void) {
    web.callAsyncJavaScript("await window.renderFrameIndex(n);", arguments: ["n": n], in: nil, in: .page) { r in
      if case .failure(let e) = r {
        log("frame \(n): \(e)")
        return done(nil, 0, 0)
      }
      let c = WKSnapshotConfiguration()
      c.snapshotWidth = NSNumber(value: width / (self.window.screen ?? NSScreen.main!).backingScaleFactor)
      c.afterScreenUpdates = true
      self.web.takeSnapshot(with: c) { img, _ in
        guard let img, let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return done(nil, 0, 0) }
        let w = cg.width, h = cg.height
        var px = Data(count: w * h * 4)
        px.withUnsafeMutableBytes { p in
          let ctx = CGContext(
            data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
          ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        }
        done(px, w, h)
      }
    }
  }
}

var views: [View] = []
var shown: (url: URL, width: Double, height: Double)? = nil
var asked: [[String: Any]] = []
var busy = false

func failed(_ id: UInt32, _ message: String) {
  let m = message.data(using: .utf8)!
  send(header(id, 0xFFFF_FFFF, 0, 0, m.count), m)
  busy = false
  nextRequest()
}

func nextRequest() {
  guard !busy, !asked.isEmpty else { return }
  busy = true
  let r = asked.removeFirst()
  let id = UInt32(r["id"] as? Int ?? 0)
  guard let s = r["url"] as? String, let url = URL(string: s), let width = (r["width"] as? NSNumber)?.doubleValue,
    let height = (r["height"] as? NSNumber)?.doubleValue, let frames = r["frames"] as? [Int]
  else { return failed(id, "bad request") }
  let fit = r["fit"] as? Bool ?? false
  // "views": paint with at most this many views (fewer while the preview plays, so it keeps the cores it needs)
  let use = max(1, min(views.count, r["views"] as? Int ?? views.count))
  if let s = shown, s.url == url, s.width == width, s.height == height { return paint(id, frames, width, use) }
  shown = nil
  var left = views.count, ok = true
  for v in views {
    v.load(url, width: width, height: height, fit: fit) { good in
      ok = ok && good
      left -= 1
      guard left == 0 else { return }
      if !ok { return failed(id, "the stage did not load") }
      shown = (url, width, height)
      paint(id, frames, width, use)
    }
  }
}

/** Paints the frames on every view in turn, and sends them in the order asked; a view runs at most two frames a view
 * ahead of the oldest not yet sent, so a slow one does not leave the others' pictures piling up. */
func paint(_ id: UInt32, _ frames: [Int], _ width: Double, _ use: Int) {
  let painters = Array(views.prefix(use))
  var got: [Int: (Data, Int, Int)] = [:]
  var sent = 0, next = 0, stopped = false
  var parked: [View] = []
  func flush() {
    while sent < frames.count, let (d, w, h) = got.removeValue(forKey: sent) {
      send(header(id, UInt32(frames[sent]), w, h, d.count), d)
      sent += 1
    }
    if sent == frames.count {
      send(header(id, 0xFFFF_FFFE, 0, 0, 0))
      busy = false
      return nextRequest()
    }
    let p = parked
    parked = []
    p.forEach(feed)
  }
  func feed(_ v: View) {
    guard !stopped, next < frames.count else { return }
    if next >= sent + 2 * painters.count { return parked.append(v) }
    let k = next
    next += 1
    v.paint(frames[k], width: width) { d, w, h in
      if stopped { return }
      guard let d else {
        stopped = true
        return failed(id, "frame \(frames[k]) gave no picture")
      }
      got[k] = (d, w, h)
      flush()
      feed(v)
    }
  }
  if frames.isEmpty { return flush() }
  painters.forEach(feed)
}

var input = Data()
FileHandle.standardInput.readabilityHandler = { h in
  let d = h.availableData
  DispatchQueue.main.async {
    // MOGA went away
    if d.isEmpty { exit(0) }
    input.append(d)
    while let i = input.firstIndex(of: 10) {
      let line = input.subdata(in: input.startIndex..<i)
      input.removeSubrange(input.startIndex...i)
      if let o = (try? JSONSerialization.jsonObject(with: line)) as? [String: Any] { asked.append(o) }
    }
    nextRequest()
  }
}

let app = NSApplication.shared
// no Dock icon, no menu bar, never the active app
app.setActivationPolicy(.accessory)
views = (0..<viewCount).map { View(slot: $0) }
app.run()
