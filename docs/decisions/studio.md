# Studio

Decisions about how the Studio shows a composition and takes a person's picks. Terms are in [GLOSSARY.md](../../GLOSSARY.md).

## 1. No timeline: elements and time are picked on the preview

<a id="no-timeline"></a>
_Accepted 2026-12-04 (#382)._

The Studio has no timeline panel. Its jobs moved onto the preview:

- **Picking elements.** A click picks what is drawn on top at that point; elements that cover nearly the whole frame (a ground, grain, a vignette) come after what else is drawn there, so a click on a title picks the title. A box or a lasso picks what it covers. The selection toolbar lists the elements drawn **nearest** the pick (附近): on the frame shown, by the edge-to-edge gap between each element's drawn box and the box around the picked ones (overlapping is 0, ties go to the smaller area), eight at most (`core/near.ts`). Grounds, grain and vignettes are listed too (_changed 2026-12-04, replacing "leave out what covers 90 % or more of the frame"_): they come after every other element (by gap alone, being 0 away from everything, they would crowd out the real neighbours). Each is a chip in its kind's colour and icon, a long name wrapped whole. Hovering one outlines it; pressing it adds it to the pick, and again takes it out ([selection model](#selection-model)). `elements_at { near, max }` answers the same ranking, so an agent sees what a person is offered.
- **The selection toolbar is always whole.** Its path, 附近, tags and dimensions show with the stretch, the words and the thumbs from the pick on, on every platform; there is no folded state and nothing opens on a hover (_changed 2026-12-04, replacing "folded to two rows, a pause over it opens the rest"_: on an iPad there is no hover, so 附近 and the path could not be reached). On a touch screen its controls are 44 pt each way (`studio/ui/touch.ts`), the 附近 chips aside ([selection model](#selection-model)). It is moved by its own empty surface and kept inside the window ([floating surfaces](#floating-surfaces)).
- **Picking time.** The selection toolbar's range bar sets the stretch a comment or a judgement is about.
- **Seeing what was said.** The play bar under the preview carries a tick over the moment of each comment and good/bad mark of the composition shown, coloured by kind (settled ones quiet); a press takes the playhead there and opens it in a card on the preview with its whole thread (_changed 2026-12-04, replacing "opens its row in 反馈与历史", whose comment list #379 removes_).
- **Feedback on what the tab shows.** 批注, at the play bar's right end, needs no pick: it is about what the tab shows, as one whole, at the playhead ([comment on what is previewed](#comment-previewed); _changed 2026-12-05, replacing "the playhead's frame and every element shown on it, none left out"_).
- **Moving time.** Besides the play bar and the wheel gestures over the frame, a held sideways drag on the empty space around the frame moves time (across the frame's width is the whole film; vertical travel ignored; a grab / grabbing cursor there), and a tap there (a press let go within 500 ms before it travels past a few points) plays or pauses as the play button does, leaving the selection alone, and a compare tab's frames take the same gestures around them through the same handler (the frames themselves keep their own: the wipe's line, the onion's mix); on the frame a press still picks and a drag still boxes or circles.
- **Closing a panel.** Besides its menu's 关闭, a panel closes from a resize handle dragged to within 48 pt of the part's smallest size and held a moment (_changed 2026-12-05, replacing "held at the smallest size for 450 ms"_, which few drags hit, above all with a finger; the hold is now 200 ms), or by moving it onto the logo at the rail's top, which turns into a close target while a panel is moved. Both warn in the error colours (the error container over the part or on the target, the error colour for the label and while a panel is over the target) before letting go does anything, and both close it as 关闭 does: its rail switch brings it back where it was.
- **Tabs.** The composition and asset tabs sit in a column down the preview's left side by default (or its right), each with its icon and name, under the tabs a person pinned (a grid that keeps them, as a browser's pinned tabs); the column is as wide as they drag it, and narrow it shows icons only. The column is the only place for them: a strip along the preview's header (tabs folded to their icons, a menu of three places) was dropped, since on an iPad its tabs could not be dragged without fighting the swipe that scrolled it, and two layouts doubled every tab feature; a person who wants the room narrows the column to icons. One button moves the column to the other side, without a menu. A tab is dragged as a rail switch is: pressed and moved a few points, at once, no long press; on a touch screen only up or down, so a sideways swipe stays a swipe. Resting on a tab shows a card with a picture of it. Under the open tabs, the column lists the elements of the composition in front, its own only: a press picks one as a click on the frame does, and a nested composition opens in its own tab rather than unfolding into a tree, so the list stays one level deep. The choices are kept on the device.

Why: the timeline was thin (a row per element) and picking one layer among many on it was awkward, while what a person points at is on the frame. With the preview as the one place to pick, the timeline's rows, lanes and zoom go, and so does a second scrub surface beside the play bar. A saved layout that still names the timeline opens without it (`RETIRED` in `studio/panels.tsx`).

Costs: an element that is not drawn at the playhead cannot be picked until the playhead is where it shows (seek there, or pick it from the history or the chat); the order of elements and their stretches are no longer seen at a glance in the Studio (`get_composition`, `look` at a stretch, or `motion` say them).

## 2. Space plays everywhere but in a field, a menu or a button the keyboard reached

<a id="space-plays"></a>
_Accepted 2026-12-04._

Space is play/pause wherever the person last clicked, as in an editor (NLEs, Figma), with three exceptions where Space is the focused thing's own key:

- **Typing.** A text field, the composer or any other editor keeps Space (`when: 'notEditing'`).
- **An open menu or dialog.** Space acts on its focused item.
- **A button the keyboard focused** (Tab, the arrows, `:focus-visible`): Space presses it, as accessibility expects.

A button a click focused does not keep Space: after a header's menu closes (the 工程 menu, a picker, an icon button's menu), its trigger has the focus back, and Space plays instead of opening the menu again. Return stays every button's own press, however it got the focus, so a keyboard user always has a key that activates the focused button.

A press on the preview (the frame, the empty space around it, the play bar) moves the keyboard focus to the preview itself, off the field or the button Tab had reached, so Space plays there too.

Enforced by: the play action's `overClicked` in `studio/shortcuts.ts`, bound with NSH's `keymap.bind(…, { overFocused: 'pointer' })` (one rule for every button, not one per trigger); the preview's focusable body in `studio/features/preview.tsx`, focused by `takeKeys` from the frame's, the empty space's and the play bar's press. `studio/test/space-play.test.tsx` (web target) and `space-play-around.test.tsx` (headless, a click at a point) hold each case.

## 3. Follow mode: the preview follows the agent, and the person wins

<a id="follow-mode"></a>
_Accepted 2026-12-04._

While an agent's reply runs, the preview goes where it changes and looks, as a press of that call's chip would: the composition's tab, the elements it changed picked (several, when one call changed several), the playhead at the start of the change, or at the moment a look asked for, playing from there. It is a toggle in the conversation's header, on by default and kept on the device.

- **Pace.** Each target stays at least 1.5 s. Targets that come faster are not replayed one by one: the preview goes to the latest once the dwell is over. A call is followed once it has landed (its answer is in, or something came after it), so the frame shows the change; a failed call changed nothing and is skipped.
- **What.** Edits and looks only. A lint, a search, a read of the document or a removal is not followed: they would move the preview without showing anything new.
- **The end of the reply.** The preview stops on its last change, paused at its start. It does not loop (the person's decision).
- **The person wins.** A pick, a scrub, a tab switch or a press of play while the agent works pauses following until their next message, a press of the toggle, or the 已暂停跟随 chip beside it. The setting itself stays on.
- **No preview, no following.** Follow never opens the preview: a person who closed it (the 仅对话 layout) wanted the room, and a panel that keeps opening fights that. The toggle's hint says so.

## 4. Hidden and shown alone are a tab's way of looking, never an edit

<a id="view-only-visibility"></a>
_Accepted 2026-12-05._

What the selection toolbar hides (H) or shows alone (F, 只看选中) is how the Studio looks at a composition, not part of it. It lives only in the Studio, per tab (`studio/features/visibility.tsx`), and reaches only the preview's stage, over the host channel's `solo` message. Nothing writes it to the document, the history or the server, so `lint`, `look`, `still`, `preview`, `render`, export and the agent's end-of-turn lint all see every element, whatever the person has hidden; an agent is never told what is hidden. Hidden and alone are two independent lists (an element can be both: the stage leaves it hidden, and the chip counts it in each).

- **Each tab its own.** The lists are kept by tab (`<kind>:<name>`). Hiding in one composition changes nothing in another tab; a tab closed and opened again keeps what it hid while the app is open. Nothing is kept across launches.
- **Said where time is.** With no timeline panel to turn them off from (§1), the play bar says what is in effect while anything is hidden or alone (隐藏 N · 只看 M, the elements named on a pause), never the preview's header. Where the tool row's free space before the frame's tools fits the whole chip, it sits there; where it does not (an iPad's narrow preview), a short chip (its icon and the counts) floats just above the play bar's right end, beside 批注, over the empty space under the frame. Neither takes room the row did not already leave free, so the chip coming or going moves no control and never wraps the row (_changed 2026-12-05, replacing "the space keeps a short chip's room", which on an iPad put the pick tools on a second line for good_).
- **Each element says so in the element list.** In the tab column's element list, an element's row ends with an icon while it is hidden (eye crossed out) or alone (the focus frame); the rest show nothing there, every row one line, and the icon sits at the row's end where a nested composition's open button does (only a long name gives way), so no row moves or grows. Pressed, that element shows again (with an undo step), the rest staying as they are. H and F act on a pick's tracks, so one element is shown again as an exception to its track (`unhidden`, `unsoloed`); a track every element of which was shown again is dropped, so H and F see it as shown. An element can be both hidden and alone (the two lists are independent); its row shows hidden, which wins on the stage, and a press shows it, leaving it alone.
- **One press shows everything.** The chip (or its ✕) clears both lists of the tab in front and nothing else. It is an undo step of the Studio's own, as a row's press is: the snack bar's 撤回 and Ctrl/⌘+Z put the lists back, until the project gets a newer version or the person hides or shows something again, after which Ctrl/⌘+Z undoes the project as before.

Why: a person who solos an element to judge it and then loses track of that has a preview that disagrees with the render; putting it in the document instead would make a way of looking a change the agent, lint and every export would have to undo.

Costs: the undo is not in the project history (it is not a change to the project), and it lasts one step.

## 5. Selection model: a press adds or takes out, everywhere, and nothing moves under the finger

<a id="selection-model"></a>
_Accepted 2026-12-05._

There is one pick (what is selected), and every place that shows elements shows it and changes it the same way:

- **A press toggles.** A press on an element adds it to the pick; a press on one already picked takes it out. The same on the frame (a click on what is drawn there), on its row in the tab column's element list, and on its chip under 附近 in the selection toolbar. A box or a lasso adds what it circles too. _Changed 2026-12-05, replacing "a click picks anew, Shift or ⌘ adds" and the 点击只选一个 / 点击追加选中 switch by the play bar (`moga.pickMode`), which is gone: with one rule there is nothing to switch, and on an iPad there is no Shift._
- **A press on nothing clears.** A press on empty space in the frame lets everything go, as Esc and the toolbar's ✕ do. A tap on the empty space around the frame is play/pause and leaves the pick alone ([moving time](#no-timeline), #462). Option (Alt) on the frame still picks the one element alone, and again the one beneath it; a double click still opens the element.
- **In sync both ways.** The element list lights every picked element, however it was picked (a click, a box, a chip), and the frame outlines every element picked from the list or a chip.
- **Nearby chips stay put.** The 附近 row is the one asked for when the pick was made. Pressing a chip changes only its look (the check in place of the kind's icon, the selected tone), never which chips are there or where they stand, so a finger can press the next one without aiming again. A pick changed anywhere else, or another frame, asks again. The chips are the chip component's small density (`size="sm"`) on every platform, as asked on an iPad, where they had been 44 pt.
- **The path stays on one line.** The toolbar's path (N 个组件 …, the group, the composition) keeps to one line, each level cut short with …, so a pick that grows never resizes the toolbar or pushes the chips down.

Why: picking several elements is the common case (a comment about a title and the card under it), and a pick that replaced itself on every click lost them; a chip that vanished on press moved the rest of the row under the finger. One rule everywhere is also the one a touch screen can use.

Costs: picking one element in place of several takes a clear first (Esc, ✕, a press on nothing) or Option-click; the 附近 chips are smaller than 44 pt on a touch screen, the one exception to the toolbar's touch size.

Enforced by: `toggleLayer` and `elementsOf` in `studio/features/feedback.ts` (the one way a press changes the pick), `studio/features/nearby.tsx`, `tab-elements.tsx` and `preview.tsx`; `studio/test/selection-model.test.tsx` (web target, desktop and iPad sizes, light and dark).

## 6. Floating surfaces are moved by their empty surface, and rise while they can be

<a id="floating-surfaces"></a>
_Accepted 2026-12-05._

What floats over the window and can be moved (the selection toolbar, a comment's card over the preview or over Before and After) has no grip. A press on any part of its own surface that no control takes (its background, a label that is only words) and a drag carry it, kept inside the place it floats in as before; a press that does not travel 3 pt is a tap, which moves nothing, changes no pick and focuses no field. A press that starts on a chip, a button, a field or a slider is that control's alone. _Changed 2026-12-05, replacing "moved by its grip" (the ⠿ beside the range row, and the one on the card): the grip was one more control to find, and on an iPad a small one._

- **It rises when it can be picked up.** Hovered (a pointer) or pressed (a finger), the surface goes from M3 elevation level 3 to level 5, and back when the pointer leaves or the finger lifts. The shadow is the M3 Expressive elevation tokens (`md.sys.elevation.level*`, in the Studio theme as `elevation-*`) and moves on the effects spring (`md.sys.motion.spring.expressive.effects.default`).
- **The pointer.** The open hand over the empty surface, closed while it is held; controls keep their own.
- **The keyboard.** Once a drag has moved it, the surface has the focus and the arrow keys nudge it on (Shift: further), as the grip's did.

How: a ground (`Ground` in `studio/ui/floating.tsx`) lies under the content and takes the drag; the views between it and the controls let presses through (`PASS`, `pointerEvents: box-none`) and labels that are only words take none (`LABEL`). NSH's buttons do not take the responder, so a handler on the surface itself would also hear a press on a button. NSH draws a shadow set in style, not one named by a class, so the level is read from the theme (`elevation()` in `studio/ui/shape.ts`).

Costs: a word on the surface is not a drag start unless it is marked `LABEL`; a new container inside a floating surface needs `PASS`, or presses on its gaps do nothing.

Enforced by: `studio/test/toolbar-drag.test.tsx` (web target: a drag from the surface moves it, drags that start on a button, the field, a chip do not, hover raises), `toolbar-press.test.tsx` (headless, a finger: held raises, a tap moves nothing), `said-card-drag.test.tsx`.

## 7. 批注 is about what the tab shows, whole, and never picks

<a id="comment-previewed"></a>
_Accepted 2026-12-05._

批注 (the button right of the play bar, C; 引用 Shift+C with nothing picked, and the preview menu's 批注这一帧 / 引用这一帧) is about the object the tab in front previews, as one whole, at the playhead:

- **The composition's tab:** the whole film (整段 teaser), at that moment.
- **A layer's tab** (a nested composition, inline or named, or one element opened alone): that nested composition (合成 intro) or element (组件 demo-card).

It is its own thing beside the pick (`subject` in `studio/features/feedback.ts`): the selection toolbar opens on it, its path the moment (画面 1.20 s, or a stretch once its end is pulled) and the object; nothing is picked, what was picked stays picked and outlined, and Esc or ✕ close the toolbar back to that pick. A pick made while it is open takes the toolbar back. The note records the object alone (`add_note` with `element` for a layer's tab, none at the root) at that moment on the composition's clock, as every note does; the agent's message adds where it falls on the element's own clock (`time-in-element`), and at the root lists what is on screen as what is here (`elements-here`), not as what the note is about. _Changed 2026-12-05, replacing "the playhead's frame with every element on it, none left out, which the note records": a comment on the whole film had picked eleven elements and named them all, which read as eleven things to fix._

Costs: a comment meant for two elements on the frame is made by picking them first (a click each); 批注 no longer gathers them.

Enforced by: `studio/test/comment-previewed.test.tsx` (web target, light and dark: the root with a pick kept, a nested composition's tab, an element's tab; each note's moment and object), `comment-frame.test.tsx`, `frame-keys.test.tsx`; `test/chat.test.ts` (`time-in-element`, and no element at the root).

## 8. Baked frames: the preview keeps the frames it has drawn (proposed)

<a id="baked-frames"></a>
_Proposed 2026-12-05; revised the same day after a review and a probe on a Mac (#499). Stored frames are visually
lossless (decided). Open: the iPad web serializer's cost on a real iPad._

**Need.** A film played or scrubbed once replays and scrubs at once, after a reload too, without ever showing a frame
the live stage would not draw, without slowing a scrub, and without pushing iPad Safari over its memory limit (the
reverted #465/#474/#484 likely got the PWA killed on the sample). **Above all, baking never makes the rest of the Studio
stutter**: if the bake or the preview itself is slow, panels, menus, the play bar and typing stay as fluid as they are
now. Baking is its own module; the export may be slow, the preview may not.

### What WeftCut does (MIT, read at 702e2ef)

- **Only Motifs are baked** (HTML graphics captured from offscreen windows). Their preview _is_ the captured raster, so
  a cached frame equals the live one by construction.
- **Codec:** zstd level 1 over straight-alpha RGBA, rows cut into up to 8 bands, one zstd frame each with its content
  checksum (`native/src/motif_frame.rs`, `WCMFRM03`, Rust and libzstd; no JS or wasm codec ships). It replaced LZ4
  (31–69 % smaller, same encode speed); PNG, zstd-3, deltas and BLAKE3 were measured and rejected (ADR 0078).
- **Key:** namespace + motif id + content hash + size + fps + duration + props + media and font keys. Placement, trim,
  transform and opacity are not in it, so a move reuses frames; any prop change is a new key for the whole content.
- **Tiers:** L0 a byte-bounded LRU of ImageBitmaps (512 MiB default, closed on eviction); L1 a 500 ms lookahead;
  L2 one file per frame, mtime LRU down to a 90 % low-water mark, 10 % of the disk clamped to 4–64 GiB, frames the
  session references never evicted, a bake that would overflow pauses instead of evicting.
- **Preview and bake:** every read goes through one queue with priorities current > ahead > background; a scrub is
  just `current` requests that outrank the bake; background baking pauses while playing and under memory pressure.
- **UI:** a status dot per layer and progress in the inspector; no band.

### Codec, measured here (sample stills, median of 5; Chromium 158 and Playwright WebKit with the iPad Pro 11 profile)

| frame (1080p → 960×540) | zstd-1 (wasm) size · enc · dec | PNG size · enc · dec   | WebP q1 size · enc · dec | lossless |
| ----------------------- | ------------------------------ | ---------------------- | ------------------------ | -------- |
| busy, 1080p, Chromium   | 860 K · 10 ms · 11 ms          | 857 K · 25 ms · 18 ms  | 716 K · 117 ms · 34 ms   | all      |
| busy, 1080p, WebKit     | 860 K · 11 ms · 9 ms           | 682 K · 159 ms · 37 ms | 716 K · 107 ms · 39 ms   | all      |
| busy, 960×540, WebKit   | 251 K · 3 ms · 2 ms            | 207 K · 42 ms · 10 ms  | 203 K · 20 ms · 11 ms    | all      |
| flat, 960×540, WebKit   | 14 K · 1 ms · 2 ms             | 22 K · 18 ms · 5 ms    | 142 K · 12 ms · 10 ms    | all      |

Lossy WebP q0.9 and JPEG q0.9 are 5–10× smaller but change pixels by up to 70 levels, so they cannot pass "a cached
frame equals the live one". `deflate-1` (fflate, pure JS) is zstd's size at 5–10× the time. Real iPad Safari does not
encode WebP from a canvas (Playwright's WebKit does), another reason not to lean on `convertToBlob`. **Choice: WeftCut's
format and level (banded zstd-1, checksummed), through a ~200 KB zstd wasm in a worker**, plus the ImageData →
ImageBitmap step (1–14 ms). The Rust file cannot be reused as code in a browser; the format and constants are ported
with WeftCut's MIT notice, as `core/eases.ts` carries Anime.js's.

### Isolation: the bake never holds the Studio's UI thread

- **Native Studio (nsh on macOS and Windows).** The panels are native controls and the stage is a web view in its own
  web process, so a slow stage does not hold them. The bake keeps it that way: its web view lives in **a helper process
  of its own** (WeftCut's capture hosts, ADR 0161), never in the app's process, because a snapshot's completion runs on
  the main thread of the process that owns the web view (measured below: up to 159 ms at 1080p, 1 s at 4K). Frames come
  back as files; the app's process only reads and shows them.
- **Web Studio (app.trymoga.app, the iPad PWA).** The stage is a same-origin iframe (`web/src/stage.ts`) on the page's
  main thread, so the live stage already holds the UI when it is slow (WebKit: 1.5 s p95 per frame on the sample). The
  page's main thread does no capture, ever. The read side runs in a worker: the store's reads, the zstd decode and the
  bitmap are the worker's, and it draws into an `OffscreenCanvas` over the stage (`transferControlToOffscreen`); the
  main thread posts the frame number and nothing else (budget: under 1 ms a frame). Playing and scrubbing a baked
  stretch then never touch the live stage, which paints only a paused frame and answers picks. On desktop Chromium the
  stage iframe moves to another site so it gets its own process; whether iPad Safari can split it out is to be measured.
  On the desktop, stored frames are shown by a native component over the stage, not by the web view (below).
- **Acceptance.** A bench plays and scrubs the sample with baking on and off: the count of long tasks (> 50 ms) and the
  input delay p95 of the Studio's own UI are the same. It runs on an iPad and on a desktop.

### Where the pixels come from (no screenshots)

WeftCut never bakes HTML in a browser: its compositor is its own (PixiJS, video decoded to YUV planes and converted in
its own shaders), and its HTML Motifs are leased paints of Electron's offscreen rendering, each proved by a marker row
(ADR 0159). MOGA's stage is DOM, so the first half maps only onto video layers (WebCodecs frames instead of seeking a
`<video>`); the second half maps onto what each platform's web view can give back of its own paint:

| Where                 | Source                                                                                  | State                         |
| --------------------- | --------------------------------------------------------------------------------------- | ----------------------------- |
| macOS desktop         | a WKWebView in the bake helper: `renderFrameIndex(n)`, a marker row, `takeSnapshot`     | measured, below               |
| Windows desktop       | WebView2 in composition mode, captured by Windows.Graphics.Capture as a D3D11 texture   | not measured                  |
| renders (any desktop) | `ops/frame-grab.ts` (HeadlessExperimental.beginFrame), already no screenshot            | only at scale 1: see below    |
| Chromium web          | HTML-in-Canvas in a hidden stage in a cross-site iframe (its own process), not the page | 0.5–0.9 s a frame, measured   |
| iPad web              | HTML-in-Canvas once WebKit ships it (in progress: WebKit bug 327282)                    | not shipped on iPadOS         |
| iPad web, until then  | an SVG the runtime writes from its own state (fonts inlined once), rasterized when idle | gate: < 30 ms a frame on iPad |

- **Measured on a MacBook Air (M3, macOS 27.2), `moga-promo`, every 24th frame (236), 1920×1080 pixels** (#499):
  paint p50 12 ms, p95 25 ms; `takeSnapshot` p50 10 ms, p95 190 ms; readback 1.7 ms; every marker matched, and the
  pictures are the film's frames. About 25 ms a frame: the whole film in about 2.5 minutes. At 3840×2160 the snapshot
  takes 40 ms p50, 0.9 s p95. The probe's window was visible; WebKit stops painting a view that is hidden or covered,
  so the helper either turns WebKit's window-occlusion detection off (private API) or keeps a small window on screen.
  Open.
- **No change to nsh is needed.** nsh 0.8 hands no web view of its own to native code, but an app registers its own
  native components (`#[native_components(macos)]` in the crate `nsh.json` `"rust"` names; `nativeComponent(name, …)`
  in TSX; `NativeComponent` in `nsh-platform-macos`). So the desktop gets two pieces of its own: the bake helper, a
  small executable the app starts, which hosts its WKWebView (or WebView2) and writes the files; and a native
  component `moga.baked` laid over the stage, whose layer shows a frame decoded on a background queue (the app's main
  thread only sets the layer's contents). Neither the stage's web view nor any JavaScript is on the way.
- **`ops/frame-grab.ts` only at scale 1**: below it, renders fall back to `page.screenshot` (`ops/render.ts`
  `grabberR`). Baking from the render pipeline grabs at 1:1 and scales down, so it never takes a screenshot.
- The old blocker stays true for the browser: an in-page picture of the stage (snapdom, Chromium's HTML-in-Canvas)
  differs from the live paint in 2–3 % of pixels, and in WebKit it takes 1.9–11.9 s of main thread a frame. That is why
  neither runs on the page's main thread.

### Accuracy

A stored frame is the frame the live stage of the same platform paints, proved by its marker row, and **visually
lossless**: the same frame, at least 45 dB PSNR against what was captured (decided 2026-12-05). So a second of film may
be stored as a video segment (H.264 or HEVC, all-intra or a one-second GOP, high bitrate), encoded and decoded by the
platform's hardware (VideoToolbox, Media Foundation, WebCodecs) straight to YUV frames shown by the GPU: 10–50× smaller
than zstd, which brings the whole film into the web budget and keeps the iPad's memory low. WeftCut's lossless zstd-1
bands stay the baseline the segments are measured against (size, encode and decode time, the time from request to
screen, PSNR); the faster one at the bar ships, per platform. Where two pipelines paint differently (the Mac's WKWebView
grades with an SVG approximation, a render with the real shader; see grading), one continuous play or scrub never
alternates between a stored frame and a live one: it switches by stretch, so a grade or a glyph never flickers.

### Unit: per composition, per frame

Frames are baked per composition and per frame, never per element, which would lose 3D, the camera and the z order.
The first version bakes the composition a tab shows; nested compositions are part of its pixels. A nested composition
opened in its own tab is that tab's composition and bakes under its own keys. A nested composition is baked apart, to
be reused across parents, only when it can be flattened into its parent, which it cannot when it shares the parent's
3D space, the parent's lens or aperture acts on it, it has a tilt, it uses a blend or reads its backdrop, its z order
interleaves with its siblings, or the scale it shows at differs from the bake's. That comes later, if ever.

### Key and invalidation

The key is `frameKeys()` (`ops/frame-keys.ts`, version 6 since #496) with `quality: 'bake'` and the bake size, asked
for through a read-only operation (`frame_keys`: composition, frame range, theme, lang, size → keys), so the browser
never re-derives it and an edit invalidates what the render cache invalidates.

- **Nested compositions are keyed per frame** (#496): a frame carries, for each nested composition drawn on it, the key
  of that composition's frame that shows there. Inside a composition the key still goes by group: an edit anywhere in
  a group re-keys every frame the group draws. In the sample's `moga-promo` every chapter stands in one depth space,
  held all film long, so an edit there still re-keys the whole film.
- **Two fixed bake sizes** (960 and 1920 pixels wide), not the pane's size: turning an iPad or resizing the pane
  scales the picture shown and keeps the keys.
- The stage code hash reads `runtime/` files from disk; the web build hashes the bundled stage instead. A file's stamp
  is its size and modification time; the web build checks that a reload keeps them, and keys by content if not.
- What the preview draws but the key does not cover is never served from the store: solo / hidden elements, picks
  and guides drawn on the stage, a code element without `seek` mid-replay, a video layer whose stills are not decoded.

### Codec and storage: files everywhere

- **Codec**: WeftCut's: straight-alpha RGBA in 8 row bands, each a zstd-1 frame with its content checksum. Native code
  uses libzstd (Rust, in `moga-native`); the web uses a zstd wasm in its worker, with WeftCut's MIT notice. On the Mac
  at 1920×1080: 60 KB p50, 207 KB p95 a frame; encode 1.9 ms, decode 2.6 ms (p95 3.3 and 6.2). The whole film is
  about 400 MB.
- **Files, one per second of film**: a file holds a second's frames and a header of their offsets. Measured against
  WeftCut's one file per frame: a read takes 0.02 ms against 0.09 ms, a write 0.03 against 0.28, and the film is 95
  files instead of 5,659; both are far under the decode, so the choice is for the file count and eviction.
- **Desktop**: the project's cache directory, beside the render cache. **Web**: the origin private file system (OPFS),
  written and read with a sync access handle in the worker, as `web/src/opfs-writer.ts` already writes on Safari; an
  IndexedDB store holds only the index (key → file, offset, length, last use). Whether OPFS beats IndexedDB for these
  sizes on a real iPad is measured before it ships.
- **Budget and eviction** (WeftCut's): least recently used, down to 90 % of the budget; the open composition's frames
  at their current keys go last; a bake that would overflow pauses instead of evicting what is in use. Desktop: 10 %
  of the disk, 4–64 GiB. Web: the smaller of 25 % of `navigator.storage.estimate().quota` and 1 GiB, with
  `navigator.storage.persist()` asked once the first frames are stored.

### Memory

Decoded frames are bounded by bytes, not by count: about 48 MB on an iPad (24 frames at 960×540), more on a desktop.
Frames behind the playhead go first; each `ImageBitmap` is closed when it leaves. A zstd wasm's memory never shrinks,
so under memory pressure the worker is ended and started again.

### Scheduling

One owner per platform (the worker on the web, the helper on the desktop) runs every read and every bake through one
queue: current > ahead > background (WeftCut's). A scrub's requests jump the queue and older ones are dropped (a
coalescer, as WeftCut's `ScrubCoalescer`). The bake starts after the preview has been still for 1 s, outward from the
playhead (2 s ahead, 1 s behind, then wider), pauses while playing or while a finger or the mouse is down, and resumes
1 s after the last interaction. Playing shows stored frames where the stretch ahead is stored, else live; it never
waits for the store.

### Picks

A stored picture covers the stage, and the live stage under it may stand at another frame. A pointer down seeks the
live stage to the shown frame before it answers a pick.

### In the UI

The Studio has no timeline ([1](#no-timeline)); the play bar is the place. A thin band along the play bar's track in
`bg-primary/25` (the existing ticks' tonal style, `studio/features/playbar-ticks.tsx`) marks baked stretches of the
composition shown; nothing else. Light and dark, iPad and desktop screenshots with the PR.

### The module

`bake/` is its own module with a narrow face: `want(range, priority)`, `show(n)`, `pause()`, and the band's stretches.
Behind it: the queue, the store, the codec and the decoded frames, in the web worker or the desktop helper. Producers
are plugged in (the Mac helper, the Windows capture, the render pipeline, the web serializer), and the module does not
know where a frame came from. The only stage change: its `frame` handler asks `bake.show(n)` before `drawSoon()` and
hides the picture on any live draw. Nothing in `runtime/runtime.ts`.
