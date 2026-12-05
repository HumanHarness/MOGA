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
_Proposed 2026-12-05; open question below decides the scope before any code._

**Need.** A film played or scrubbed once replays and scrubs at once, after a reload too, without ever showing a frame
the live stage would not draw, without slowing a scrub, and without pushing iPad Safari over its memory limit (the
reverted #465/#474/#484 likely got the PWA killed on the sample).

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

### The blocker: the browser cannot read back what the live stage drew

The stage is DOM. Measured on the sample's main film (`moga-promo`, 94 s at 60 fps):

|                                        | Chromium                                           | WebKit (iPad Pro 11)              |
| -------------------------------------- | -------------------------------------------------- | --------------------------------- |
| live: frame asked → painted, p50 / p95 | 59 ms / 150 ms                                     | 101 ms / 1 522 ms                 |
| picture of the stage in the page       | 0.5–0.9 s per frame                                | 1.9–11.9 s per frame              |
| that picture vs a screenshot           | 2–3 % of pixels differ, up to 0.8 % by > 16 levels | 2.5 % differ, up to 0.9 % by > 16 |

So a cache would help a lot (a decoded frame shows in under 15 ms where WebKit takes 0.1–1.5 s), but:

1. **No in-page capture is pixel-identical to the live paint**, in either engine (snapdom's SVG path or Chromium's
   HTML-in-Canvas; `drawElementImage` exists only in Chromium 157+). The "cached == live" test cannot pass as stated.
2. **On WebKit a capture costs 2–12 s of main thread per frame** and clones the whole stage DOM with its fonts inlined:
   baking around the playhead would block scrubbing and is exactly the memory spike that can get the PWA killed.

Where the pixels can come from instead:

- **The render** (`ops/render.ts` `renderToCache`: headless Chromium screenshots keyed by `ops/frame-keys.ts`). The
  rules already say "the preview is the render", and on macOS it is _more_ faithful than the WKWebView's live paint
  (adjustments get the real shader, not the SVG approximation). Desktop: the preview's cache is filled by the same
  pipeline at preview scale, stored lossless; "accurate" then means "equals what export writes for that frame", which
  is testable bit for bit. Web: no render pipeline but snapdom, see 2.
- **Chromium web only:** bake with HTML-in-Canvas in a hidden stage (0.5–0.9 s a frame), accurate to the export, not to
  the live paint.

**Recommendation (needs a yes before code):** redefine the accuracy bar as _a baked frame is bit-identical to the
render of that frame_ (the export's pixels), ship desktop first (render pipeline → project disk cache, served through an
operation), Chromium web second (HTML-in-Canvas bake into IndexedDB), and on WebKit/iPad only _read_ baked frames,
never capture: a project opened on the iPad gets baked frames only if they arrive from elsewhere (none today), so the
iPad gains nothing until a cloud or desktop bake exists. If the bar must stay "equals the live paint", no pixel cache
can meet it in a browser, and the speed must come from the live path (the preview-perf work).

### Key and invalidation

The key is `frameKeys()` (`ops/frame-keys.ts`, version 5 after #487) with `quality: 'bake'` and the preview's scale,
asked for through a new read-only operation (`frame_keys`: composition, frame range, theme, lang, scale → keys), so
the browser never re-derives it and an edit invalidates what the render cache invalidates. Two gaps found:

- **Nested compositions are in the global part of the key**: editing one nested composition re-keys every frame of
  the film, not only the frames it shows on. "An edit invalidates exactly the affected frames" needs the nested
  hash moved to the frames that draw it (also speeds renders; a `CACHE_VERSION` bump).
- The stage code hash reads `runtime/` files from disk; on the web build it must hash the bundled stage instead.

What the preview draws but the key does not cover is never served from the cache: solo / hidden elements, picks and
guides drawn on the stage, a code element without `seek` mid-replay, a video layer whose stills are not decoded.

### Memory, quota and eviction

- **Decoded ring:** at most 24 ImageBitmaps at preview size (960×540×4 ≈ 2 MB each, ≈ 50 MB), by distance from the
  playhead with frames behind given up first (WeftCut's FrameRing), closed on eviction. Never a whole film in memory.
- **Compressed store:** IndexedDB on the web (one object store: key → bytes, plus composition, frame and last-used),
  the project's cache directory on the desktop. Budget = min(25 % of `navigator.storage.estimate().quota`, 1 GiB)
  on the web, WeftCut's 10 % of disk clamped to 4–64 GiB on the desktop; LRU by last use down to 90 %; frames of the
  open composition at its current keys evicted last. `navigator.storage.persist()` asked once a bake has stored
  something. A failed write (quota) stops baking for the session.
- The main film at 960×540 is about 5 659 × 50–250 KB ≈ 0.3–1.4 GB: the budget holds a stretch, not always the film.

### Baking in the background

When the preview is still for 1 s and nothing is pending: bake outward from the playhead (2 s ahead, 1 s behind,
then wider), one frame at a time in an idle callback, the encode in a worker. Any pointer down on the stage, play-bar
drag or keyframe edit stops it at the next frame boundary; it resumes 1 s after the last interaction. Playing
paints from the ring when the frames ahead are decoded, else live (never waits for the cache).

### In the UI

The Studio has no timeline ([1](#no-timeline)); the play bar is the place. A thin band along the play bar's track in
`bg-primary/25` (the existing ticks' tonal style, `studio/features/playbar-ticks.tsx`) marks baked stretches of the
composition shown; nothing else. Light and dark, iPad and desktop screenshots with the PR.

### The narrow hook

New module `runtime/baked.ts` (ring, decode, show a picture over the stage, hit/miss counters) and
`studio/features/baked.ts` (keys, store, budget, the bake scheduler, the band). The only runtime change: the stage's
`frame` handler asks `baked.show(n)` before `drawSoon()` and hides the picture on any live draw. Nothing in
`runtime/runtime.ts`.
