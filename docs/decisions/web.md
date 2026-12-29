# The web in MOGA 1.0

Date: 2026-12-12 · Status: accepted by the owner on 2026-12-12 (design and gap list; nothing here is built yet except the prototypes it cites; each A/B in section 11 still decides its own point)

MOGA 1.0 runs on the desktop and in the browser, with the same engine, the same project and the same pictures. Phones
come later. This document is how the parts fit so that the browser is not a port done afterwards: which seams the
engine and the kernel have, what each platform puts behind them, and every place in today's code that stops the web,
with the change and a rough estimate.

The engine itself is [gpu-engine.md](gpu-engine.md); decoding and export are [media.md](media.md); live sync is
[sync.md](sync.md) and the TSX format and its sync are `tsx-format.md` (PR 1085). This document only adds what the web
needs on top of them.

## Context

Decided by the owner before this document:

- **Desktop and web first**, phones after 1.0.
- **No Chromium stage in 1.0.** Every frame, preview and export alike, is drawn by the wgpu engine.
- **The engine draws in linear light only.**
- **Sync stays in TypeScript** (the kernel, Hono RPC, Effect). TSX syncs by way E: the room keeps each composition's
  tree, and each device writes the TSX back with the canonical printer.
- **Anything borrowed is A/B tested first** on MOGA's own scenes, as gpu-engine.md items 10 to 12 already say.
- **No lossy baking.** Baked preview frames are exact.

What already runs in a browser today:

- The engine compiles to `wasm32-unknown-unknown` and draws over WebGPU (`engine/src/web.rs`, `engine/web/check.ts`:
  70–74 dB against native). Checked again for this document on `feature/wgpu` at fbc806e: it builds with Rust 1.100
  (oxc 0.162 needs 1.98 or later; the container's 1.97 refused it), 6.5 MB before wasm-bindgen, 1.9 MB gzipped.
- The kernel (the operation registry, `server/http.ts`, live sync) runs in a worker of the tab, its files in memfs
  mirrored to OPFS, media read by range (0009-web-trial.md, `web/src/engine-worker.ts`, `web/src/node/handles.ts`).
- mediabunny demuxes and probes media, and WebCodecs decodes it (`web/src/media.ts`).
- The TSX tree and printer run in the browser through `oxc-parser`'s Wasm build (PR 1085's thread: 0.6 MB compressed,
  the same trees as Node on all 60 fixture files), loaded only while a project syncs.

## 1. The shape: the same three parts on both platforms

```
              Desktop                                    Web (one tab)
  ┌────────────────────────────────┐       ┌────────────────────────────────────────┐
  │ Studio (NSH, native)           │       │ Studio (NSH web target), the page      │
  │  preview: engine view on the   │       │  preview: a canvas handed to the       │
  │  Studio's own wgpu device      │       │  engine worker (OffscreenCanvas)       │
  └──────────┬─────────────────────┘       └──────────┬─────────────────────────────┘
             │ HTTP / Hono RPC                         │ service worker → postMessage
  ┌──────────▼─────────────────────┐       ┌──────────▼─────────────────────────────┐
  │ Kernel: Node (`moga serve`)    │       │ Kernel worker: same TS, memfs + OPFS   │
  │ registry, sync, Effect         │       │ registry, sync, Effect                 │
  │ moga-format (Wasm in Node)     │       │ moga-format (Wasm)                     │
  └──────────┬─────────────────────┘       └──────────┬─────────────────────────────┘
             │ engine protocol                         │ engine protocol (postMessage)
  ┌──────────▼─────────────────────┐       ┌──────────▼─────────────────────────────┐
  │ Engine: native process on      │       │ Engine worker: Wasm on WebGPU,         │
  │ Metal, D3D12, Vulkan, lavapipe │       │ WebCodecs decode and encode            │
  │ threads for decode and bake    │       │ + decode workers for baked frames      │
  └────────────────────────────────┘       └────────────────────────────────────────┘
```

Three rules make the two columns one design:

1. **One engine protocol.** The kernel talks to the engine with the same messages on both platforms: load a project's
   files, check, draw frame _n_ to a surface or to pixels, export, hand in media, report. Natively it is a long-lived
   `moga-gpu` process (the Studio's own preview shares the NSH device in-process); on the web it is `postMessage` to
   the engine worker. `ops/engine-render.ts` spawning one process per render goes.
2. **The engine does no I/O of its own.** Every byte it reads (sources, pictures, video, fonts, baked frames) comes
   through a seam the host fills (section 9). Only the seams have `cfg(target_arch)`; the painter, renderer and format
   compiler have none.
3. **Nothing waits on a thread that the web does not have.** Anything that blocks natively (a decoder's next frame, an
   encoder's free buffer, a read back) is asked for and delivered later, on every platform, so the same Rust runs
   where the only thread is the worker's event loop.

## 2. The engine in the browser: WebGPU only, in a worker

<a id="webgpu"></a>
_Accepted._

The engine runs as Wasm on WebGPU in a dedicated worker, drawing into an `OffscreenCanvas` the page transfers to it
(wgpu 29 has `SurfaceTarget::OffscreenCanvas`). The page's thread only lays out the Studio, so a heavy frame never
stalls a click, and the worker also has WebCodecs and OPFS's synchronous handles, which the page lacks.

Where WebGPU ships (gpuweb's implementation status, read 2026-12-12):

| Browser      | Windows    | macOS                                                               | Linux                                                             | Android                               | iOS / iPadOS |
| ------------ | ---------- | ------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------- | ------------ |
| Chrome, Edge | 113+ (x64) | 113+                                                                | Intel Gen12+ (144), NVIDIA on Wayland (147), others behind a flag | Android 12+, ARM/Qualcomm/Intel (121) | (WebKit)     |
| Safari       |            | 26                                                                  |                                                                   |                                       | 26           |
| Firefox      | 141        | 145 on macOS 26 Apple silicon, 147 all Apple silicon; Intel Nightly | Nightly only                                                      | behind a pref                         | (WebKit)     |

**No WebGL2 path in 1.0.** The pipelines read storage buffers in fragment shaders, which WebGL2 does not have; a
WebGL2 path is gpu-engine.md item 11.1 (records in an `Rgba32Uint` texture), 1–2 weeks, adopted only after its A/B
(runs at all, then frame time against storage buffers, pixels unchanged). Who that leaves out today: Firefox on Linux
and Android, Chrome on Linux GPUs other than recent Intel and NVIDIA, Windows on ARM, and Apple devices that cannot
update to 26. They get a clear page: which browsers work, and the desktop app. The desktop has the same rule in reverse:
no Vulkan/Metal/D3D12, no engine, and lavapipe keeps the headless rule.

**No Wasm threads in 1.0.** Wasm threads need `SharedArrayBuffer`, which needs the page cross-origin isolated
(COOP/COEP). That blocks pictures, fonts and frames from origins that do not opt in (the Hub's files, a website taken
as a reference, a provider's relay) unless each sends CORP headers or the page uses `credentialless` COEP (not in
Safari). wgpu's web objects are also not `Send`. So the engine is single-threaded per worker, and work that wants
several cores runs in more workers, each with its own small Wasm, handing buffers over by transfer (no copy). The
engine's own CPU per frame on the 1,331-shape poster is about 5 ms in Chromium (gpu-engine.md); if a scene needs more,
Wasm threads are a candidate with an A/B (frame time on the poster and moga-promo against the single thread), with
isolation's cost written next to it.

A transcription is such work (_added 2026-12-23_; `web/src/speech-job.ts`). It ran in the engine worker on one thread; now
up to four workers read its segments, each with the model loaded (about 1 GiB), within a heavy job's share of the cores
and a quarter of the memory. On 4 cores, 507 s of speech took 103 s with one and 55 s with three, with as many words.

**When the browser takes the graphics device away** (_added 2026-12-23_, #2205): its GPU process ended or the driver was
reset. The engine says so once and draws nothing more. A stage page that had drawn starts again, and the Studio loads what
it shows; one that never drew fails its load with the reason, so a composition that takes the device down does not start
the page over for good. Chromium gives a page no device after a second loss within minutes: the preview then says so.
`formal/stage-lost` checks this.

## 3. TSX in the browser: one Rust format crate, Wasm everywhere TypeScript runs

<a id="tsx"></a>
_Accepted. Matches tsx-format.md's layers (text → tree, the versioned contract → `Comp`, private to the engine).
Replaces PR 1085's oxc build (oxc's `wasm32-wasip1` in the web, `web/src/node/oxc.ts`, loaded when a project's sync
starts); that seam, `TsxFiles.ready` / `tsxReady` in `core/sync-patch.ts`, is where `moga-format` plugs in._

Split `engine/` into two crates:

- **`moga-format`**: oxc parsing, the tree (way E's, `core/tsx-tree.ts`'s contract), the canonical printer, compile to
  `Comp`, lint and diagnostics. No GPU, no fonts, no files.
- **`moga-gpu`**: painter, renderer, media and encode seams; it depends on `moga-format`.

`moga-format` builds to one small Wasm module that every TypeScript host loads: Node for the desktop kernel, the CLI and
MCP; the kernel worker on the web; and the Hub's Worker, where the remote MCP server edits cloud projects (`hub/engine/`).
So there is exactly one parser and one printer, the engine's, and a tree printed on the web is byte for byte the tree
printed on a Mac. The engine links the same crate natively and in its own Wasm, so the engine worker compiles the files
it is handed without asking the kernel.

Why Wasm in Node rather than a native addon: one artefact for Node, browsers and Cloudflare, no per-OS build of an
addon, and the same bytes everywhere. To A/B before adopting: parse plus print of the 60 fixture files and of the
largest converted example, Wasm in Node against `oxc-parser`'s native binding (time and resident memory), and the tab's
`pnpm ui:heavy` with the module loaded (oxc's build reserved 256 MB and slowed `frame.middleMs` from 145 to 234 ms, so
the crate's Wasm starts with a small initial memory and loads lazily).

The contract: its tree is exactly `TsxTree` (`core/tsx-tree.ts`) and passes `test/tsx-tree.test.ts` and
`test/web-tsx-parse.test.ts`; its printer gives the same bytes as `printTree`, or both change together; it ignores keys
it does not know on a tree, such as the room's `$born` on id-array items. In the Hub's Worker it serves views and MCP
reads; the room keeps merging trees as JSON and never parses on the change path.

## 4. Video decoding: WebCodecs in the engine worker, behind an asking seam

<a id="decode"></a>
_Accepted._

Today `media::Decoder::frame(i)` returns a frame or blocks, and `media/web.rs` is a stub that says the page hands
frames in. That cannot run on the web: WebCodecs answers later, on the event loop. The seam becomes what
`media/ahead.rs` already is natively: the engine **asks for a list of frames** and **takes what has arrived**; a frame
not back is held by the last one shown (preview) or awaited (export). Natively the reader threads stay behind it; on
the web a small TypeScript driver in the engine worker demuxes with mediabunny and decodes with `VideoDecoder`, and
hands each `VideoFrame` in. Only a clip's first frame (or one back in view after a cut) and exports block today; with cut pre-roll (PR 1098) the web preview never blocks, and a web export is an async loop awaiting each frame. `Media::insert` stays the web's way in until the driver lands. AVFoundation, Media Foundation and ffmpeg open a clip by path, so natively the files seam hands them a path. Which frame a still shows stays `still_frames` in Rust, so the web shows the frame a render
shows, and `moga-media`'s forward and shuffled check gets a web runner (`engine/web/check.ts`).

Into the GPU: `copyExternalImageToTexture` from the `VideoFrame`, with nothing through Wasm memory. For colour, the
browser's own YUV to RGB conversion differs by browser and GPU, as AVFoundation and ffmpeg already differ (26–30 dB,
media.md item 9). Candidate: copy the frame's planes (`VideoFrame.copyTo`, NV12 or I420) and convert in our shader from
the frame's own `colorSpace`, as export already writes NV12 itself. Decided by: PSNR of the same clip's frames on Chrome,
Safari and native against one reference, and decode-to-texture time at 1080p and 4K.

**Built (row 5), and the A/B decided.** The seam is `Source::Fed` in `engine/src/media/mod.rs`: a clip the host decodes
is announced with its frames' times (`Media::feed`, protocol `clip`), the engine asks for frames after each drawing
(`Media::wants`, answered with `draw` and `pixels` as `wants`: the frame waited on first, then the next ones it shows,
`waited` when a frame drawn was not there, `open` for a clip or picture not handed in at all), and takes what comes
(`Media::put_frame`, protocol `frame`; a picture with `picture`). A preview holds the frame shown before; `pixels`, what
an export and a check read, draws again until nothing it shows is missing. On the web nothing is opened by the engine
(`Backend::fed`). The driver is `runtime/engine-media.ts` in the engine worker: mediabunny demuxes by byte range, the
packets give the times, `VideoSampleSink` decodes with `VideoDecoder`. The A/B on `engine/fixture/source/webcodecs.tsx`
(VP9 testsrc2, 640×360, untagged) in Chromium against native ffmpeg: the browser's own conversion to RGB 31.0 dB, worst
channel 146; the decoder's planes as NV12 into the engine's `yuv.wgsl` 64.0 dB, worst 3. So frames go in as NV12, their
matrix as the file tags it (mediabunny's `getColorSpace`: Chrome fills an untagged frame's `colorSpace` with BT.709,
where ffmpeg and the native backends take BT.601); anything not 8-bit 4:2:0 limited range goes in as the browser's RGBA,
except a clip in camera Log (colour.md section 5), whose planes go in at their own depth, range and sampling.
CI's `engine` job decodes the same clip both ways (`--min-psnr 55`). Still to do: Safari and a real GPU, H.264 and HEVC
clips (Playwright's Chromium has no H.264), `copyExternalImageToTexture` instead of copying planes through Wasm memory,
the turn of a phone video, and a web runner for `moga-media`'s forward and shuffled check.

Elements at different offsets can share a source during export. The engine waits until it has visited the whole
drawing before evicting pictures. It keeps the distinct frames the drawing needs, spending any spare cache slots
on nearby frames. While a shared source is missing frames, it requests only the missing offsets in timestamp order.
Once the drawing is complete the host can read ahead. A failed source or exhausted retry budget fails the readback
before the encoder receives an incomplete frame. Preview can still hold a previous frame.

Codecs: H.264 everywhere; HEVC where the system has a decoder (probed with `VideoDecoder.isConfigSupported` when the
video is added); ProRes in no browser. A video a browser cannot decode is shown through its proxy (the 720p H.264 copy
sync.md already keeps for other devices), and the media list says so; export on that device names it.

## 5. Export: the engine's NV12, WebCodecs, mediabunny

<a id="export"></a>
_Accepted._

The same route as natively (media.md section 4): the engine draws, `encode/nv12.wgsl` writes BT.709 limited-range NV12,
and a web `encode::Backend` reads the two planes back (`map_async`) into a `VideoFrame` of format `NV12` tagged BT.709,
encodes it with `VideoEncoder` (`hardwareAcceleration: 'prefer-hardware'`) and muxes MP4 with mediabunny (already a
dependency). Colour conversion is ours, so a file exported in Safari matches one from a Mac. `submit` becomes
asynchronous on every platform (rule 3): the encoder's queue (`encodeQueueSize`) is the web's ring of buffers.

- **Rate:** `render`'s CRF maps to `bitrateMode: 'quantizer'` where the browser has it, else to a bitrate from the
  frame size; fitted against VMAF with `engine/encode-compare.ts` as VideoToolbox's Quality was.
- **Sound:** mixed in Rust (shared later with iOS, which cannot run ffmpeg either) instead of ffmpeg on the desktop and
  Web Audio on the web, so both mix the same samples; encoded as AAC by `AudioEncoder` where `isConfigSupported` says
  so (Chrome on Windows and macOS, Safari 26), Opus otherwise (AAC is optional in WebCodecs; Linux and Firefox are not
  confirmed).
- **Alpha:** VP9 with alpha in WebM where the encoder keeps alpha; ProRes stays desktop only.

<a id="export-memory"></a>
**The tab holds none of the film** (#3047). A film was kept whole in memory until its last frame, then copied once more
into the tab's files: 60 MB a minute at 8 Mbps, twice. Now each piece goes to browser storage as it is encoded
(`web/src/export-file.ts`, `writeInStorage`), into a part file beside the film, moved into its place once whole. The
film is then read from storage through its handle, as any large media file, and the mirror, told of it, has nothing to
write. Only what the muxer keeps for the index grows with the film: a few numbers for each packet. A sound exported by itself is
written the same way.

- **The index still comes first**, so the film plays while it downloads. How many packets it holds is known before the
  first (one a frame, and 50 a second of sound), so room for the index is left at the start of the file and it is written there last:
  no second pass over the film. What the room has over stays empty, about 35 bytes a packet.
- **Storage full:** baked frames go to make room, as for any write; with none left, the export ends saying so and
  leaves no film. It used to end with a film only in memory.
- **The project deleted meanwhile:** the export stops at once. Its part file's handle would keep the browser from
  removing the folder, and the finished film would bring it back without its `moga.json` (`formal/opfs/OpfsMirror.tla`
  `MakeFilm`, `FilmMade`; `MadeHeld` is the code without the stop). An export of several files is held as a whole
  (`whileThere`): deleted between two of them, when none is open, the next would make the folder again (`MadeBetween`).
- **A tab that ends mid-way** leaves the piece it was writing, which the next start drops, and the export's whole parts,
  which it goes on from ([below](#export-parts)).
- **A second open tab** hears of the film and reads it from storage through a handle of its own
  (`web/src/shared-files.ts`, #3066), as every large media file another tab writes. It used to read the whole file into
  memory: for a 250 MB film its process grew from 125 MB to 877 MB, and to 1594 MB when the film was made again. Now it
  stays at 124 MB through both.
- **Replacing or removing a file another tab reads** is refused by the browser while that tab's handle is open. So the tab
  asks (`web/src/let-go.ts`): the others close theirs at once, read the file a range at a time meanwhile, and open it
  again under the storage lock, which the asking tab holds until it is done or closed. A synchronous read in between is
  refused, not answered with half a file. Checked in `formal/opfs/LetGo.tla`.
- **Still held whole in memory:** a new film while a tab frozen in the background holds the old one, as it cannot
  answer, and any film in a browser without shared sync access handles.

Measured in headless Chromium over SwiftShader (the tab's process, sampled twice a second): a 320 × 180 film of a
moving picture of noise at 6.8 Mbps peaked at 351 MB for 10 s (8 MB of film), 348 MB for two minutes (101 MB) and 351 MB
for five (253 MB). The code before peaked at 781 MB for the two minutes, in the same time (172 s against 176 s).

Enforced by `test/web-tabs.test.ts` (`web/test/made-exercise.ts`: files made, stopped, written over and deleted in
random order, some while they are made; `web/test/shared-exercise.ts`: two tabs doing so to the same files at once).

<a id="export-parts"></a>
**An export goes on after its tab is gone** (#3089), as the desktop's does
([gpu-engine.md](gpu-engine.md#exports-kept), #3087). A closed tab, a reload, a crash or full storage used to lose all of
it, and a tab is closed far more easily than the app. The picture is encoded in parts of two minutes' work, each a file of
its own from an encoder of its own (`encodePicture`), and the sound in one file beside them (`encodeSound`). They are in
the project's folder in browser storage, kept by the same `ops/export-run.ts`; the same `render` again encodes only what no
part has, and `joinFilm` copies the packets of them all into the film.

- **One tab at a time**: an export is held by a lock of the browser (`navigator.locks`), let go when its tab ends,
  however it ends. A second tab is refused while the first writes it, and goes on with it afterwards.
- **What it began with is stored first** (#3158). `ExportRun.begin` writes the copied sources and `run.json` in the tab's
  memory, and the mirror stores them later; a part goes straight to storage. So no frame is encoded before storage holds
  them (`keptInStorage`): a tab that ended in between left parts that nothing could go on from. Storage that refuses them
  ends the export before it starts.
- **What must be the same** to go on: the engine's build, the stream the encoder writes (its decoder configuration, compared
  at the first packet, so another browser version or GPU is refused only where it matters), and the media. A file in
  storage is known by its size and time. One held in memory gets another time when it is read back after a reload, so it is
  known by what it holds.
- **Room** is looked at before the first frame and after each part. `navigator.storage.estimate` cannot say it: Chrome
  answers 10 GiB more than is used, whatever there is, so that a page cannot tell a private window. The browser is asked
  for the bytes themselves instead: an empty file made that long, and removed (`web/src/export-run.ts` `storable`). An
  export there is no room for stops with its parts kept, and says how much is missing.
- **What it costs**: the film is in storage twice while its parts are copied together.

Enforced by `test/web-export-resume.test.ts`: tabs closed twice in one export, a second tab, a changed composition, a
transparent film, storage full; the film that comes out has the frames, times and sound of an uninterrupted one.

## 6. Files: OPFS is the store, picked files are copied in

<a id="files"></a>
_Accepted; the store is built (0009-web-trial.md)._

A project on the web lives in OPFS, as today. Opening a folder of the person's (`showDirectoryPicker`) exists only in
Chromium, so it is a way to bring files in, not where a project lives: a picked or dropped file is copied into the
project's `media/`, and a cloud project's bytes arrive through sync. The tab asks `navigator.storage.persist()` when the
first project is made and shows `storage.estimate()` beside the space used, since a browser may clear an origin that is
not persisted.

A product's source (`link_codebase`) is linked where it is on the desktop, and a tab only gets the files of the folder
picked: the Studio takes the source out of it (`core/codebase-files.ts`: no installed or built folders, no hidden
files, files up to 1 MB, 64 MB together) and the kernel keeps a copy in the project's `.moga/code/`. That folder never
leaves the device: live sync and uploads skip `.moga/`, and `pack_project` and `export_project` leave it out, so a
project sent to someone does not carry source the person only meant to show their agent. Picking the folder again
replaces the copy. A copy of a project goes out to a picked folder in Chrome and Edge, `moga.json` last, so what is cut
off part of the way never reads as a project; Firefox and Safari let no page write into a folder, and the menu says so.

**When storage refuses or loses the project** (_changed 2026-12-19_, #2046). The tab keeps its projects in memory and
mirrors them, so a change can be only in the tab; the Studio says which of three states a project is in: only in this
tab (未保存到本机 on the rail, above any word about the cloud; `cloud_sync_status` `local`, `web/src/local-copy.ts`; a
write only on its way there, as every edit's is for a moment, once that one write (`since`) has lasted 1.5 s, and until
then never 已同步, #2856),
saved here but not uploaded (离线, whose line says it uploads once back online), or in the cloud (已同步). A first start
with no room for the tab's folder in OPFS (or no OPFS) starts in memory and writes nothing that visit, rather than not
starting, and never writes a fresh project over one it could not read. A write OPFS refuses is said at once (full
storage) or once parked (any other error). While a change is pending, refused, or made in a tab in memory, the page asks
before the tab closes (`web/src/leave-guard.ts`); a tab in memory asks only for a change made after its start, not for
the start's own writes. OPFS emptied under the open tab is written again whole from memory at the next mirror with
something to write, when the tab comes back to the foreground, or, in a tab that writes nothing, within about five
seconds. A clear or an eviction tells the tab nothing, so an idle tab's mirror still looks every 5 s (`LOOK_EVERY` in
`web/src/storage-loss.ts`: one read of a file of a few dozen bytes, never a walk of the folder); without it, an idle tab held
the only copy until its next edit (`StorageLoss.tla` `WrittenBack`; `StorageIdle` is the code before, abce463bb). How a
tab finds it emptied (`web/src/storage-loss.ts`): the mirror's own file
`.moga-kept` holds a random generation, each tab keeps the one it read or wrote, and the file gone or holding another
generation (another tab wrote its memory back first) is storage emptied; a tab that writes a new generation tells the
other tabs, which look at once and ask before closing until they have (`formal/opfs/StorageTabs.tla`; a check that the
file exists, the code before, misses the second tab: `StorageTabsExists`). A tab that writes its memory over another
tab's fresh start on the emptied storage (a `start:` generation) writes a `repair:` generation of its own and tells:
taking the start one, a second tab with the same old generation would also find a fresh start, with nothing agreed to
merge from, and write its files over the first's (`StorageTabsAdopt`). A generation's prefix says who wrote it:
`start:` only a start that read storage empty (a fresh start), `first:` a tab's first one over storage that lost
nothing (its start's was refused with storage full, or its start found projects there but no generation), `repair:` a
write-back. A tab whose generation was never written (storage full at its start) takes the start project's `moga.json`
gone, which it read or wrote there, for storage emptied. Told of a `repair:` or a `start:` generation, it writes its
memory back as a tab with one does (another tab may already have written that file back, or started afresh with a start
project of its own), so it writes back the projects only it holds (`StorageTabsFullFresh`; the code before, which took
every `start:` one, in `StorageTabsFullStart`). Told of a `first:` one, it takes it: nothing was emptied, and taken for
a fresh start, its older copies would win over that tab's edits (`StorageTabsFull`; the code before in
`StorageTabsFullRestart`). A `first:` generation is never written over, so a tab with a generation that finds one merges
onto it as onto a `repair:` one (in the model no tab with a generation ever finds another's). A write-back's new
generation that storage refuses stays owed: the next mirror writes a new one again rather than taking a `start:`
generation it finds there. No released build wrote these generations (#2046 never reached `main`), so storage holds
none with an older meaning. A project only in storage then (not opened in this tab) is lost and said, as maybe still open in another tab of
this site, which writes it back (this tab cannot know which; the notice says so, and the project leaves the list of
lost ones if one does). A media file whose bytes the tab read from storage is read again where another tab wrote it
back, left in the cloud where its live-synced project's room has its very bytes (as the storage budget leaves one), and
otherwise dropped from memory, so its media state says it is missing. A project another tab deleted leaves every tab's
memory too, not only storage. Emptied between visits, the next
start says which projects went and which the cloud still has, from the page's mark of the stored projects in
localStorage (`moga.kept`, which Chromium's eviction of a site's storage leaves); it starts on a fresh project as on a
first visit, never on a folder without `moga.json`. Checked in `formal/opfs/StorageLoss.tla` (`StorageLoss.cfg`; the
code before in `StorageSilent`, `StorageNoStart`, `StorageEvict`, `StorageQuiet`), by `test/web-local-copy.test.ts`
against a fake OPFS with a quota, and in Chromium with a real quota by `test/web-storage-full.test.ts`. Not covered:
Safari (by hand), a tab
started afresh on storage emptied under another open tab (its empty start project and project list lose to the other
tab's files, which it writes over them), a tab with no generation on storage emptied and then started afresh by
another tab (it cannot tell that start from a first generation written once storage had room, takes it, and never
writes back the projects only it holds: `StorageTabsFullFresh`), and a dropped media file of a live-synced project whose bytes the cloud does
not have (changed here and not uploaded yet): its removal reaches the room as any removal does.

**Two tabs that change one value** (_decided 2026-12-24 by Vain_, #2046). The newer edit stays, whichever tab stores its
own last: a write storage refused lands long after it was made, and used to win over what another tab had changed since.
Each tab keeps when it made the changes storage does not have yet, value by value once they are more than a second apart,
and says so with the files it stored (`web/src/edit-times.ts`); one that heard no time takes the stored file's. Replies,
tags and first translations are put together as before. The older edit is not shown but is not lost: its tab's commit is
in the version history, where it can be restored. A media file replaced under one name in two tabs is still the one
stored last. Checked in `formal/opfs/TabEdits.tla` (the code before in `TabEditsLast`, one time per file in
`TabEditsFile`), by `test/web-edit-times.test.ts`, and in two Chromium tabs by `test/web-tabs.test.ts`.

The engine worker reads what it draws straight from OPFS through its own synchronous handles, opened read-only
(`createSyncAccessHandle({ mode: 'read-only' })`, so several workers and the kernel's mirror can hold one file), a range
at a time; the kernel only tells it which files. This is the web side of the files seam (section 9).

## 7. Baked frames on the web: the same lossless file, decoded in Wasm workers

<a id="baked-frames"></a>
_Accepted; prototype measured._

The web version used to bake a second of preview into an H.264 MP4 drawn by the DOM stage. That was lossy, which 1.0
does not accept, and it is gone. The web now bakes the frames the engine draws into the same file as the desktop, the
live-or-bake work's MOG2 `.rgba.z` (8 bands, each Zstandard over rows predicted from the row above, xxh3 checksum),
kept in OPFS under the project's `out/baked/engine/`.

How it works (`runtime/engine-bake.ts`, `engine/src/protocol.rs`, `ops/engine-baked.ts`):

- The engine names a frame: `key` hashes (XXH3-128) the frame's description with the engine's version, the faces its
  words can be drawn with and the project's media stamp (`GET /api/baked-stamp`, a hash of the paths, sizes and times of `media/`, `fonts/` and
  `sites/`), and the folder hash of every `<Html>` page the frame shows (`pageFolders`), wherever its `src` is in the
  project. A frame that does not change, such as a hold, keeps its key, so it is baked once. The hashes are asked for
  again before a play, a bake and each write, so an edited page is never shown from an old frame. A page with no hash
  (an `http(s)` address) leaves its frames unnamed: they are drawn each time.
- While playing, the engine worker counts each second's slow frames (drawn later than a frame's time, or waiting for
  `<Html>` pages). A second becomes heavy once at least half its frames were played and over 10% were slow.
- When the playhead rests (600 ms after a pause or a still), the worker bakes the heavy seconds nearest the playhead
  first: it reads each frame's pixels from the engine, has the engine `encode` them as MOG2, and `PUT`s the file to
  `/baked/engine/<key>.rgba.z`. Playing stops the bake.
- First it looks up which of the film's frames storage has already (`GET /api/baked-kept`), nearest the playhead first,
  so frames baked in an earlier visit, before an edit or before an undo are played again without being slow first
  (_changed 2026-12-25_, #2899). A name therefore holds nothing of the visit: a file read back from storage keeps its
  stored time, and only faces that draw the frame's own words count. The heavy seconds stay heavy across an edit of the
  same composition, so what the edit changed is baked at the next rest. `formal/preview-bake` checks both.
- When it plays a baked frame, the worker fetches the file (4 frames ahead) and has the engine `show` it: the engine
  decodes it and draws it as one picture. A damaged file answers a miss; that frame is drawn live and baked again.
- The tab keeps at most 1 GiB (`TAB_BUDGET`); past that the oldest files go. Export never reads baked frames.

Browsers' `DecompressionStream` has no `zstd` (Chrome and Safari: none; Firefox: behind a pref), so the decoder is Wasm.
Measured in this container (`bench/web-zstd`, 4 cores, Node 26's V8, which Chrome runs; one 3840 × 2160 RGBA frame from
two Studio screenshots scaled up, zstd level 3):

| Frame                    | Compressed | zstd (C, Wasm) | ruzstd (Rust, Wasm) | Node's native zstd | xxh3 (Wasm) |
| ------------------------ | ---------- | -------------- | ------------------- | ------------------ | ----------- |
| dense UI, raw rows       | 4.56 MB    | 31–36 ms       | 95–102 ms           | 48–54 ms           | 5 ms        |
| dense UI, predicted rows | 2.72 MB    | 31–32 ms       | 127–143 ms          | 33–36 ms           | 4–8 ms      |
| light UI, raw rows       | 1.62 MB    | 15–17 ms       | 49–53 ms            | 19–21 ms           | 4 ms        |
| light UI, predicted rows | 1.32 MB    | 16–18 ms       | 98–115 ms           | 25–26 ms           | 5–9 ms      |

So zstd's own C library, compiled to Wasm with clang (`zstd-sys` builds for `wasm32-unknown-unknown` as it is), decodes
a 4K frame in one thread about as fast as Node's native binding, and 3 to 7 times faster than the pure-Rust decoder.
Reading 4K at 60 frames a second needs about 2 workers' worth of that; the frame's 8 bands split over a pool of decode
workers (one fewer than `navigator.hardwareConcurrency`, at most 8, as natively) for the frame the playhead waits on, one
frame per worker otherwise, as the media thread plans natively. Each worker's decoded bands are transferred to the
engine worker and written to a texture (`queue.writeTexture`). Still to measure on real machines: the same table in
Chrome and Safari on the Mac mini, and the whole path to the screen.

When the next frame is looked for: at a display frame of the page around the preview, or the preview's own, whichever
comes first (_changed 2026-12-26_, #2973; `runtime/page-clock.ts`). Safari calls a frame of another origin back only 30
times a second, its timers too, where the page around it is called at the display's rate: a film of 30 frames a second
missed 12 to 21 of 240 frames there with 1 ms of drawing each. `formal/page-clock` checks that every wait ends.

Space: a 4K frame is 1.3–2.7 MB here, so a minute of 4K at 60 fps is 5–10 GB. The web bakes at the size the preview
draws (the canvas's device pixels), which is exact for what is shown; export never reads baked frames. The bake
budget is a share of `storage.estimate()`'s quota, and the oldest baked stretches go first.

The frames of every project of the site are one cache (_changed 2026-12-23_, #2422; `web/src/site-frames.ts`): 15 % of the
quota, at most 8 GiB, beside each project's own limit. Past it, past the site's budget, or when storage refuses a write,
the project opened longest ago gives its frames first, and they all go before any media file. A frame used in the last five
minutes stays, unless a document needs its room. `formal/site-frames` checks the order.

## 7a. Html elements on the web: HTML-in-Canvas, or a clear refusal

<a id="html-in-canvas"></a>
_Accepted by VeReach on 2026-12-13._

The desktop draws an `<Html>` page through an outside renderer, an offscreen Chromium with a virtual clock
(gpu-engine.md, [Browser content](gpu-engine.md#browser-content); [html-pages.md](html-pages.md)). A browser cannot
copy an arbitrary page into a texture, and there is no CEF on the web. **There is no cloud bake either:** the Hub does
not run browsers to draw pages for web users, because it costs too much to run.

- **Where the browser has HTML-in-Canvas** (WICG, `drawElementImage`, and on WebGPU `drawElementImageToTexture`;
  Chrome and Edge), the web draws the page itself. The page's thread holds a canvas with `layoutsubtree` and the
  page under it, with the same clock shim the CEF renderer injects (`engine/src/outside/cef.rs`: rAF, timers,
  `performance.now`, `Date`, seeded `Math.random`, animations and videos set to `t`) and the same `window.moga`
  params and `onFrame` (html-pages.md). For each frame the page is stepped to `t`, drawn, and handed to the engine
  worker as an `ImageBitmap` (transferred, no copy), which the engine draws as it draws any picture.
- **The page draws itself (#2430).** An `<Html>` layer draws itself in a frame of its own and hands the picture back
  over a private port (`runtime/page-document.ts`). The page around it reads the files the page names and hands them
  in with it (`runtime/page-files.ts`): project files from the project, and an https address written in the page from
  there, fetched by MOGA beforehand. The preview, a still, look, a cover and an export all draw this way. What differs
  from a page opened in a tab is in [web-page-capture.md](../web-page-capture.md#what-a-page-can-use).
- **Where it does not** (Firefox and Safari today), a composition with an `<Html>` page the engine would have to draw
  live is not drawn. The preview and export say, in place of the frame:
  > 你的工程用到了 HTML 图层，当前浏览器无法渲染。请换用较新版本的 Chrome 或 Edge，或使用 MOGA 桌面端。
  >
  > This project uses an HTML layer, which this browser cannot draw. Use a recent Chrome or Edge, or the MOGA
  > desktop app.
  > The check is a feature test, not the browser's name: `drawElementImage` on `CanvasRenderingContext2D.prototype`.
  > An `<Html>` element with baked frames (`frames`, an old project's own component baked on the desktop) is a run of
  > pictures and draws everywhere.
- **A Chromium limit, worked around (#1275).** In Chrome and Edge 159 and Chromium 160, `drawElementImage` paints a
  page's `<canvas>` from the page's corner, so one that sits elsewhere by layout was cut or left out. MOGA gives such a
  canvas paint containment (`contain: paint`), with which it is painted in its place.
- **Painted while the tab is shown (#2620, #2623).** A picture of a page is taken from a paint, so how fast an export
  goes is how often the browser paints the page. Chromium paints a frame that other content covers whole once a second,
  so each page keeps one pixel on top of the Studio, too faint to see. A tab in the background is not painted at all:
  an export with such a layer pauses there and goes on when the person comes back, and the time a page has to show its
  frame is counted only while the tab is shown. The export's job says `reason: "background"` meanwhile. What nobody
  follows as a job, such as a still an agent looks at, fails after 15 seconds and says to bring the tab to the front.
- **Exact frames.** The page steps by the same virtual clock as on the desktop, so the web shows the same frame of
  the page. The pixels can differ from the desktop's export, since the browser's Chromium and GPU are not CEF's. An
  export made on the web draws its pages the same way as its preview.
- **The same on every screen (#3154).** A page is laid out and painted at one device pixel to each of its own,
  whatever the scale of the screen and the zoom of the tab, as the desktop's renderer lays it out. The frame around the
  page's own undoes the scale (`framed`, `runtime/page-document.ts`). On Linux, Chromium still places letters by other
  rules on a screen above 100 %. A page that names only `sans-serif` gets the font of the browser's language and
  settings, which need not be the desktop's: a page names its font.
- **Frames kept.** A page frame drawn on the web is kept in OPFS as the desktop keeps it, under the same name
  ([Html frames kept](gpu-engine.md#html-frames-kept)), and read back instead of drawn the next time it is asked.
  While the preview rests, each element's frames are baked whole, nearest the playhead first, so playing reads them
  back.

## 8. Fonts and colour

<a id="fonts"></a>

### Fonts: a project draws only with faces it carries

_Accepted._

The browser cannot list the device's fonts (Local Font Access is Chromium only, behind a permission), and a device font
makes a project draw differently on another computer, in the cloud and on the web. So in 1.0 the engine draws with the
shipped faces (Roboto, Noto Sans SC, Noto Serif, JetBrains Mono, Google Sans Flex), the project's own fonts (font files
in the project, synced like media) and fonts from the Hub, and nothing else. The desktop's device lookup (Fontique's
system collection, `Painter::new(true)`) becomes an action, "add this font to the project", which copies the file
(saying so when its licence forbids it), never a lookup at draw time. Glyphs stay unhinted everywhere, as now. Emoji
need a shipped colour font (COLRv1), since every system's differs; gpu-engine.md already lists colour glyphs as textures.

<a id="colour"></a>

### Colour: linear light, one pipeline to screen and to file

_Accepted._

- **Working space:** linear light with Rec. 709 primaries in the RGBA16F working texture; `Blend::Srgb` and its default
  go (`engine/src/gpu.rs`), and goldens are made again from the engine. Wide gamut (Display P3) and HDR are after 1.0
  (media.md item 10).
- **Into it:** pictures are converted from their own profile (a phone's JPEG or PNG is often Display P3); the `image`
  crate ignores ICC, so a colour transform (`qcms`, pure Rust, Firefox's) is a candidate, A/B on PSNR against a
  reference conversion and decode time. Video from its own `colorSpace` (section 4).
- **Out of it:** the present pass encodes once to sRGB for the screen and NV12 BT.709 for files, on both platforms.
  wgpu 29's web backend sets neither the canvas's `colorSpace` nor its `toneMapping` (read in
  `wgpu-29.0.4/src/backend/webgpu.rs`, `configure`), so the canvas is sRGB by default, which is what 1.0 needs; wide
  gamut on the web will need a wgpu change or a configure from TypeScript.

## 9. The seams: what each platform puts behind them

<a id="seams"></a>
_Accepted._ Everything not in this table is the same code everywhere, with no `cfg(target_arch)`.

| Seam (Rust)            | Desktop                                          | Web                                               | Today                                                             |
| ---------------------- | ------------------------------------------------ | ------------------------------------------------- | ----------------------------------------------------------------- |
| Surface                | NSH's device and view; a texture headless        | `OffscreenCanvas` in the engine worker; a texture | `HtmlCanvasElement` only (`web.rs`)                               |
| Decode (`media`)       | AVFoundation, Media Foundation, ffmpeg, threads  | WebCodecs driver, frames handed in                | blocking `Decoder::frame`; web stub                               |
| Encode (`encode`)      | VideoToolbox, ffmpeg; NVENC/MF next              | `VideoEncoder` + mediabunny                       | none on wasm                                                      |
| Files (new)            | a path for decoders that open by path; `std::fs` | OPFS read-only sync handles                       | `std::fs` in `media`, `fonts.rs`, `media/baked.rs`                |
| Fonts                  | bytes from the project and the shipped faces     | the same bytes                                    | stylesheet paths read from disk (`fonts.rs`); `addFont` on web    |
| Work in parallel (new) | `std::thread`                                    | a pool of workers, buffers transferred            | `std::thread` in `media/ahead.rs`, `Frames::workers`              |
| Clock (new)            | `Instant`                                        | `performance.now()` (`web-time`)                  | `std::time::Instant` (panics on wasm32) in `baked.rs`, `ahead.rs` |
| Read back              | `map_async` + poll                               | `map_async`, awaited                              | both, separately                                                  |
| Baked frames           | `zstd` crate, threads                            | `zstd-sys` in Wasm, decode workers                | native only                                                       |
| Sound mix              | Rust mixer                                       | the same Rust                                     | ffmpeg (`ops/sound-mix.ts`), Web Audio on web                     |

CI builds the engine for `wasm32-unknown-unknown` on every PR and runs `engine/web/check.ts` (Wasm against native),
so a native-only call breaks the build where it is added, not months later. The toolchain is pinned in
`rust-toolchain.toml` (oxc 0.162 needs Rust 1.98 or later).

## 10. What blocks the web today, and the change

Estimates are one person's working time, rough, and do not count review. Items marked _(1.0)_ are already in
gpu-engine.md's 1.0 list for the desktop; the web adds the part written here.

| #   | Where                                                                                                                                                                                           | What blocks the web                                                                                                                         | Change                                                                       | Estimate       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------- |
| 1   | `engine/Cargo.toml` (oxc 0.162)                                                                                                                                                                 | needs Rust 1.98+; nothing pins it, an older toolchain fails                                                                                 | `rust-toolchain.toml`; wasm32 build and `engine/web/check.ts` in CI          | 1 d            |
| 2   | `engine/src/web.rs` `create_engine`                                                                                                                                                             | takes an `HtmlCanvasElement`, so the engine runs on the page's thread                                                                       | `OffscreenCanvas` and a headless target; the engine worker                   | 3 d            |
| 3   | `engine/src/web.rs` API (`load`, `drawAt(seconds)`)                                                                                                                                             | a second API beside the native binaries; seconds, not frames                                                                                | the engine protocol (rule 1), frames as (index, rate) with the time work     | 1 wk           |
| 4   | `ops/engine-render.ts` (`spawn` of `moga-gpu` per render)                                                                                                                                       | a process per call; nothing like it on the web                                                                                              | `EngineHost` in TS: a long-lived process natively, the worker on the web     | 1 wk _(1.0)_   |
| 5   | `engine/src/media/mod.rs` `Decoder::frame`, `media/web.rs` stub                                                                                                                                 | decoding blocks; the web cannot                                                                                                             | ask-and-take seam (section 4); WebCodecs driver; web runner of `moga-media`  | 2 wk           |
| 6   | `media::Backend::open_picture(&Path)`, `fonts.rs` (`std::fs`), `media/baked.rs` (`std::fs::read`)                                                                                               | the engine reads files itself                                                                                                               | the files seam: natives keep a path, the web gets OPFS read-only handles     | 4 d            |
| 7   | `media/baked.rs`, `media/ahead.rs` (`Instant`, `std::thread`), `Frames::workers`                                                                                                                | compiled out on wasm32, and `Instant` panics there                                                                                          | clock and work-in-parallel seams                                             | 2 d            |
| 8   | `engine/src/encode/mod.rs` (nothing on wasm32)                                                                                                                                                  | no export in the browser                                                                                                                    | WebCodecs backend + mediabunny, asynchronous `submit` everywhere             | 2 wk           |
| 9   | `ops/sound-mix.ts`, `ops/sound-conform.ts` (ffmpeg); the web's Web Audio mix is gone                                                                                                            | two mixers, neither in the engine                                                                                                           | a Rust mixer; `AudioEncoder` AAC or Opus                                     | 1.5 wk         |
| 10  | `runtime/engine-bake.ts`, `ops/engine-baked.ts`, `web/src/serve-baked.ts`, `web/src/store.ts` `BAKED`                                                                                           | done: the MP4 bake is gone; heavy seconds are baked as MOG2 in OPFS                                                                         | decode in the engine worker today; split bands over Wasm workers for 4K      | done (PR 1522) |
| 11  | `Cargo.toml` (`zstd`, `sha2` native only)                                                                                                                                                       | the baked reader is not built for wasm32                                                                                                    | `zstd-sys` for wasm32 (works, `bench/web-zstd`); xxh3 is pure Rust           | 1 d            |
| 12  | `engine/src/gpu.rs` `Blend::Srgb` default                                                                                                                                                       | not linear light                                                                                                                            | linear only; goldens again                                                   | 3 d            |
| 13  | `media::decode_picture` (`image`, no ICC)                                                                                                                                                       | phone pictures in Display P3 drawn as sRGB                                                                                                  | colour transform on decode (candidate `qcms`, A/B)                           | 3 d            |
| 14  | `Painter::new(true)` (device fonts at draw time)                                                                                                                                                | draws differently on the web and other computers                                                                                            | project fonts; "add to project" on the desktop; shipped emoji face           | 1 wk           |
| 15  | `ops/media-info.ts`, `references.ts`, `thumb.ts`, `placeholder.ts`, `registry/look.ts`, `registry/new-project.ts`, `registry/clip-timeline.ts`, `library-sort.ts`, `proxy.ts` (ffmpeg, ffprobe) | each spawns ffmpeg or ffprobe; the web stubs them                                                                                           | probe and stills through mediabunny or the engine; proxies through WebCodecs | 2 wk           |
| 16  | _Done_: `ops/tsx-parse.ts` reads with `moga-format`'s Wasm (oxc's builds gone)                                                                                                                  | two parsers and printers, the engine's and oxc's                                                                                            | `moga-format` crate and its Wasm (section 3)                                 | 1.5 wk         |
| 17  | _Done_ (#2236): the engine draws stills, films, sound, assets and compositions still in JSON (`web/src/engine-draw.ts`, `ops/json-as-tsx.ts`)                                                   | the stage iframe, its snapdom capture and media bridge are deleted                                                                          | —                                                                            | done           |
| 18  | _Done_ (#2236): Studio preview, comparisons and Market items (`studio/features/stage-page.ts`)                                                                                                  | all on the engine's page; `runtime/stage.html` is the phone app's only                                                                      | —                                                                            | done           |
| 19  | `web/src/boot.ts` `webGpu`, `web/src/boot-tile.ts` `noWebGpu`                                                                                                                                   | done: the page asks for a WebGPU adapter before the Studio loads; without one it names Chrome, Edge, Safari 26+ and Firefox 141+ on Windows | —                                                                            | done           |
| 20  | `<Html>` on the web (section 7a)                                                                                                                                                                | no outside renderer in the browser                                                                                                          | HTML-in-Canvas on the page's thread, the CEF clock shim; refusal elsewhere   | 1.5 wk         |

**Done:** rows 1, 2, 3 and 5 (its first part: section 4). Row 1: `rust-toolchain.toml` pins Rust 1.100.1 with wasm32, and CI's `engine` job
(`.github/workflows/ci.yml`, run when `scripts/changes.ts` `reachesEngine`) runs the crate's tests, builds it natively
and for wasm32, and draws `layers.tsx` frames 20 and 60 both ways, failing under 60 dB (`check.ts --min-psnr`), in the
worker and on the page. The engine protocol is `engine/src/protocol.rs` (`Request`, `Session`: every time is
`{ frame, rate: { num, den } }`, never seconds); the Wasm build answers it through one call, `handle(json, bytes?)`
(`engine/src/web.rs`), drawing to an `OffscreenCanvas`, a page's canvas or nothing (headless); `moga-gpu --serve`
answers the same messages natively on its standard input and output, length-prefixed. The engine worker is
`runtime/engine-worker.ts` (with `runtime/engine-serve.ts`, which also keeps the play clock, and
`runtime/engine-client.ts`, the page's side, which runs the engine on the page where a web view cannot hand a canvas
to a worker), and the Studio's engine preview (`runtime/engine-stage.ts`) goes through it. `engine/web/check.ts` checks
the worker path against native (82.8 and 83.2 dB on `stdlib.tsx` frames 0 and 45, SwiftShader); `--page` checks the
page path. Row 4 (`EngineHost` natively) now only has to start `moga-gpu --serve` and speak the same messages.

Row 8, first part: the protocol's `planes` draws a frame and reads it back as every export encodes it (BT.709 NV12,
limited range, through the same pass as the desktop's backends, `encode::Convert`), and `runtime/engine-export.ts`
hands those planes to WebCodecs (H.264, at `crf` as a quantizer where the browser offers one, else a bitrate) and muxes
them with Mediabunny into an MP4 tagged as the desktop tags its films. `engine/web/export-check.ts` compares it with
`moga-gpu --encode`: the planes match the desktop's at 74–79 dB (`layers.tsx`, SwiftShader); the two films at CRF 18
are 50.5–54 dB apart, each about as far from the true frames (web 56.7, x264 55.0 median), since only the encoders
differ. Chromium on Linux encodes with OpenH264, which has no quantizer mode and spends well under the bitrate asked;
a GPU's encoder (Chrome on Windows and macOS) is still to be measured. H.265 is written the same way where the browser
has an encoder for the film's size; where it has none, the export says so before it draws a frame. Not yet: the film's
sound (row 9), ProRes and 10-bit, and an asynchronous `Backend::submit` natively.

Row 9, first part: `engine/src/mix.rs` is the one mixer (trim, fades, volume or keyframed gain, placement, summed
without normalising, 48 kHz stereo floats, evaluated at every sample); the host decodes each sound and hands its
samples in (`sound`), and `mix` answers a stretch. The browser's export mixes through it and writes AAC (Opus where
Chromium has no AAC encoder). `engine/web/sound-check.ts`: 75.7 dB SNR against the desktop's ffmpeg graph with its
keyframed gain followed at every sample; ffmpeg's own `volume=…:eval=frame` steps the gain every 1,024 samples (32.6
dB on a ramp). The desktop's render mixes through it too (`moga-gpu --mix`, from each sound's conformed samples,
`ops/sound-conform.ts`; ffmpeg only writes the AAC), so the same samples give the same mix on both. The ffmpeg graph
stays only for a checkout without the engine built: with ffmpeg 6.1 its `amix` stamped the first frame with a broken
time when a delayed sound started the mix, and the muxer cut the sound to a fraction of a second; it now stamps the
mix's frames again from their count (`asetpts=N/SR/TB`). On a trimmed, delayed, faded sound plus a keyframed one, both
give 3.000 s of AAC, 35.6 dB apart (the graph's gain stepping per 1,024 samples).

An export's sound is mixed as the film is written, not before it (#3043). It used to decode every sound whole into
memory, hand each to the engine whole, take the mix back whole and give the encoder one sample as long as the film: 23
MB a minute for each file and as much again for the mix, several times over. Now each sound is conformed once into
browser storage, as playing it does (`web/src/sound-decode.ts`), and `openMix` (`engine/src/web.rs` `FilmMix`, the
desktop's `FilmSound`) reads the few blocks it needs from there and answers 0.2 s at a time, about a second ahead of the
picture it plays under, so the muxer waits long for neither. The mixer is a class of its own beside the engine's
session: it needs no GPU, and reads through a call that answers at once, which the worker that holds the storage's
files can give. Three sounds, one of them sped up, through a gain and a limiter: Wasm's memory is 5.1 MB after 20 s and
6.2 MB after two hours (the meter's 8 bytes each 100 ms), and the samples are the desktop's, byte for byte. Where
browser storage gives no file handles, the conformed samples are held in memory as before.

Row 11: the baked reader (`engine/src/baked.rs`, Zstandard's C library built for wasm32 by clang, XXH3 in Rust) is in
the Wasm engine, and the protocol's `baked` hands it a frame's file and answers its pixels, or a miss for a file that
fails its checksum. `engine/web/baked-check.ts`: frames baked by `ops/preview-rgba.ts` (1920 × 1080 testsrc2 and flat,
and the engine's 64 × 40 fixture) come back byte for byte in headless Chromium, 21–23 ms a 1080p frame through the
worker on one thread (SwiftShader container); one flipped byte comes back as `corrupt`.

Row 13: a picture's embedded ICC profile is read on decode (`colour::Source::from_icc`): a matrix-and-curves RGB
profile whose colorants are BT.709's, Display P3's or BT.2020's (adapted to D50, within 0.004) and whose curves are
sRGB's or linear tags the picture, and the renderer converts it into the working space as it converts a tagged clip,
nothing clipped until the output. Natively `media::decode_picture` does it; on the web the browser decodes the picture
with `colorSpaceConversion: 'none'` and the protocol's `colour` reads the profile from the file, so both convert the
same values the same way. No `qcms`: the conversion is the renderer's own matrices, already on the GPU, and decoding
needs no transform pass. Any other profile (a table-based one, Adobe RGB's gamma 2.2, BT.2020 with BT.709's curve) is
drawn as sRGB, as before, on both. `engine/fixture/source/colour.tsx` (a Display P3 PNG and JPEG) against Little CMS's
conversion to sRGB (`engine/fixture/colour/p3-lcms.png`): native 22.7 dB before, 63.7 dB now (the PNG alone 65.6, at
most 1 off); the web 67.5 dB; web against native 63.7 dB (JPEG decoders differ by up to 11 in a few pixels).

Row 14, first part: a text draws only with the shipped faces and the project's own fonts. `moga-gpu` takes the
device's fonts only with `--device-fonts` (the preview's `--serve` too); a project's fonts are files in its `fonts/`
named by `fonts/fonts.css` (`ops/project-fonts.ts`), which the stage loads as a kept site's sheet (meta.fonts, at
`/fonts/`), the engine page hands the engine worker, and `moga-gpu` reads from the project folder. `add_font` copies a
family installed on this computer into it, each face of a collection as a file of its own, and refuses one whose OS/2
fsType forbids embedding; the Studio's font picker calls it when a system font is picked. `engine/fixture/source/
project-fonts.tsx`: a face the project carries draws byte for byte as the same font taken from the system did, the web
draws it 79.2 dB from native (at most 1 off), and a family the project lacks falls back to sans on both. Still to do:
a shipped colour emoji face.

Row 15: what a file is and what it looks like are read by one module, `ops/media-read.ts`: its facts (`probeMedia`), a
still (`stillOf`), a video's strip (`stripOf`), its sound as samples (`samplesOf`, or `sampleChunks` a stretch at a time) a stretch to hear (`soundClip`).
and the small grey frames `compare` measures (`videoGreys`, `pictureGrey`).
The desktop's runs ffprobe and ffmpeg; the tab's (`web/src/media-read.ts`, swapped in by the web build) reads with
mediabunny over WebCodecs and createImageBitmap, and answers facts from what it read ahead of each request, since
listing references asks synchronously. Measuring media for the Marketplace (its waveform, cover, strip and sound
preview), placeholders, thumbnails, look at a picture, a project cover from a file, a sound's length and the
library's sort use it, so none runs a program on the web. Both give the frame shown at t, as a render shows it: ffmpeg
seeks a frame's length before t (it gives the first frame at or after where it seeks), and the tab tags an untagged
frame BT.601 before drawing it (a browser draws it BT.709), as the engine does; the web's footage stills do too.
`test/web-media-read.test.ts`: the same facts; stills 39–45 dB from the desktop's (a frame off is 21 dB); the strip
34.7 dB; the waveform's peaks within 0.3 %. Proxies are not made on the web: the tab plays a clip's own bytes through
WebCodecs, and the web preview moves to the engine (rows 17 and 18), which decodes them itself.

The agent's `preview` (a draft film of a stretch and a strip of its frames) and `compare` (a stretch measured against a
reference video) run in the tab too: the engine draws, WebCodecs encodes, `web/src/sheet.ts` tiles. `compare` takes a TSX
composition on both now; it read a composition's clock from its JSON, which a TSX one does not have
(`test/web-render-busy.test.ts`).

Row 8, in the web version: a TSX composition's stills and videos are the engine's in the tab, as the desktop's are
moga-gpu's (`ops/engine-draw.ts`). `web/src/engine-draw.ts` (swapped in by the web build) runs the engine's Wasm build
headless in the kernel worker, where the project's files are: it reads them there (a long video a range at a time),
hands in the faces moga-gpu would use (the stage's sheets as the site serves them, the packs', the project's
`fonts/fonts.css`), and answers `still` with the engine's pixels and `render` with its planes encoded by
WebCodecs; a smaller export is drawn smaller by the engine, so the colours stay its BT.709. MP4 holds H.264 or H.265,
WebM VP9 with Opus. A transparent WebM, or one element alone cut to its box, is encoded from the engine's `pixels` drawn
without the ground (`runtime/engine-export.ts` `i420a`): their colours freed of the alpha they were multiplied by and
written as the planes are, the alpha beside them as the WebM's second VP9 stream; ProRes stays the desktop app's. The site carries the engine under its bytes' name (`engine/<hash>/`, cached for good); UAT's build
makes it (`scripts/engine-wasm.ts`). As on the desktop, no theme yet. An `<Html>` layer is
drawn by the page around the kernel (row 20, below). `test/web-engine-draw.test.ts`, over
SwiftShader against moga-gpu over lavapipe, a picture, a VP9 clip, Latin and Chinese text and a moving bar: stills
64.0 dB (at most 3 levels off), the film at CRF 18 45.5 dB at worst (a frame off is 33.3), half size 35.4 dB against
ffmpeg's bicubic of the desktop's.

Row 9, a TSX composition's sound: the engine reads it from the file (`engine/format/src/sounds.rs`, in `moga-gpu
--summary` and the protocol's `sounds`): each `<Audio>` and each `<Video>`'s own sound placed on the film's clock
through its components' `start`, `duration` and `offset`, from its `start`, `offset` seconds into its file, until it, its
component or the composition ends, cut at the front and heard from further in; a keyed or worked-out volume as its curve,
60 points a second, the straight stretches dropped. A sound that does not play at the film's pace, at a speed of its
own or in a component at one, carries its time map (docs/decisions/media.md#speed-sound). The host shortens each to its
file's end (along its map for one at another speed; a video whose file has no sound is left out), so a
fade out ends where the sound stops, then mixes them as any render: `ops/engine-draw.ts` through `mixSounds`
(conformed samples, `moga-gpu --mix`, AAC by ffmpeg), the tab through `encodeSound` (WebCodecs' decode, resampled to
48 kHz, the engine's `mix`, AAC or Opus). `test/engine-draw.test.ts` and `test/web-engine-draw.test.ts`: a tone half as
loud from 0.5 s fading over its file's last half second, heard at the asked level within 0.3 % every 50 ms in the tab
(a 44.1 kHz file resampled), and the same on the desktop.

Row 20, in an export from the web version: the kernel worker has no document, so it asks the page around it to draw
each `<Html>` page a frame wants (`web/src/pages-host.ts`, `pages.draw`, the preview's `runtime/engine-pages.ts`
drawer) and the page hands the pictures back, moved, for the engine's read back to wait on, as `pixels` and `planes`
wait on CEF's natively. A page's src and what it loads beside it are read from the project at `/project/<path>`
(`web/src/serve.ts`, the project's files and only those), as CEF reads them from the project's folder. A page that
fails, or does not show its frame within the wait, fails the export with its name rather than leaving the frame
without it; where the browser has no HTML-in-Canvas the export says the sentence above. `test/web-engine-draw.test.ts`:
a page with its own stylesheet and a CSS animation, at frames 0 and 30 where the clock puts it, its film's frame 30
42.3 dB from its still; with `drawElementImage` taken away, the refusal.

Row 14, its emoji face: MOGA ships Noto Color Emoji (OFL; fontsource's COLRv1 build, 5.8 MB of WOFF2), linked by
`runtime/stage.html` through `runtime/emoji.css` with the emoji's unicode-range (less `#`, `*`, digits, ©, ® and ™,
so a text with a digit does not load it) and named in every font stack after Noto Sans SC, so the stage's Chromium
draws it on every machine instead of the system's emoji. The engine draws its glyphs as what they are
(`engine/src/colr.rs`): each layer a glyph outline filled with a palette colour, a linear gradient or a radial one,
through the path pipeline, so an emoji is sharp at any size. A colour face is the engine's emoji fallback too
(fontique's generic emoji family), as a browser falls back to its emoji font for a text in a font without it.
Composited layers are drawn with the engine's own layers: a Porter-Duff composite is an alpha mask (source-in is the
source masked by its backdrop; the face's 50 such glyphs, a warning sign's shading among them), multiply, screen and
plus are blended layers, and a separable blend over flat colours (the soft-light wave over the stripes of 262 of its
flags) is folded into the fills, each colour blended with the source's gradient. Named in the frame's `missing`: such
a blend over a gradient part (10 flags, which leave that part unblended), two-point radial gradients drawn about their
end circle (15 glyphs) and sweep gradients (none in this face). Loading it once costs 180 ms and 25 MB (Linux, native).
Against the stage's Chromium all 4012 colour glyphs draw the same shapes and colours (median 32.7 dB at a quarter of
the size, where edge antialiasing washes out; the lowest are flags whose 1 px border differs). Two differences that are
not the glyphs': a text whose only font is the emoji face sits 0.08 em lower than in Chromium (with the default stacks
it lines up within 1 px), and the engine draws `#`, `*`, digits, ©, ® and ™ from the face when it is named alone,
where Chromium honours the unicode-range and takes the next font.

The web's own part (rows 1–3, 5–11, 13–16, 19, 20, without the shared 1.0 items) is about 15.5 weeks of one person's work.
Rows 5, 8, 9 and 16 can run beside each other; rows 2 and 3 come first, since every other row speaks the protocol
through the worker.

## 11. A/B tests before adopting

Each is measured on the poster, moga-promo and extract taste, on the Mac mini (Chrome, Safari) and BEAR-PC (Chrome),
and written into the section it decides:

1. _Done_: `moga-format` as Wasm in Node against `oxc-parser`'s native binding (section 3). Parse plus print of the
   143 TSX files in the repo that are the format: 103 ms against 503 ms; the largest (495 KB): 17 ms against 81 ms;
   resident memory 304 MB against 358 MB (Linux, Node 26). The Wasm is faster because oxc's binding hands TypeScript
   an ESTree to walk, and moga-format hands back the finished tree.
2. Our YUV to RGB from planes against the browser's conversion: PSNR across browsers, time per frame (section 4).
3. Baked frames: the table in section 7 in Chrome and Safari, then frames shown per second at 4K and 1080p.
4. `VideoEncoder` quantizer or bitrate against VMAF, as VideoToolbox was fitted (section 5).
5. `qcms` against a reference conversion for Display P3 pictures (section 8).
6. Later, if a scene needs it: Wasm threads with isolation against workers (section 2); WebGL2 data textures
   (gpu-engine.md 11.1).

## Open questions

- **Safari's OPFS limits.** How much an origin may keep before Safari asks or clears it, and whether `persist()` is
  honoured; to measure on the Mac before baked frames are budgeted there.
- **Hub previews.** Web package imports use `/v1/builds/<hash>`. The web player still frames the chosen 0.x
  module in a local document. Moving playback to the engine is separate from retiring the
  [legacy Hub endpoint](hub.md#live-preview-the-hub-builds-each-packages-components-nothing-asked-of-the-publisher).
- **AAC on Linux and Firefox.** WebCodecs leaves AAC optional; if a browser has none, MP4 with Opus or a WebM file.
