# Studio

Decisions about how the Studio shows a composition and takes a person's picks. Terms are in [GLOSSARY.md](../../GLOSSARY.md).

## 1. No timeline: elements and time are picked on the preview

<a id="no-timeline"></a>
_Accepted 2026-12-04 (#382). To be superseded by [22](#timeline) once that is accepted._

The Studio has no timeline panel. Its jobs moved onto the preview:

- **Picking elements.** A click picks what is drawn on top at that point; elements that cover nearly the whole frame (a ground, grain, a vignette) come after what else is drawn there, so a click on a title picks the title. A box or a lasso picks what it covers. The selection toolbar lists the elements drawn **nearest** the pick (附近): at the note's own time, by the edge-to-edge gap between each element's drawn box and the box around the picked ones (overlapping is 0, ties go to the smaller area), eight at most (`core/near.ts`). Grounds, grain and vignettes are listed too (_changed 2026-12-04, replacing "leave out what covers 90 % or more of the frame"_): they come after every other element (by gap alone, being 0 away from everything, they would crowd out the real neighbours). Each is a card in the toolbar's row ([selection model](#selection-model)). The note's own time is its start, or with an end its start's and its end's frames, where an element counts by the smaller gap it has on the two (_only the two ends: a stretch is chosen to judge the picked elements over all of it, so what is near them in between seldom needs adding, and drawing every frame of the stretch to measure it was too heavy_); never the playhead, which may play on or be moved while the note stays where it was made, so the row follows the start and end as they are dragged and nothing else (_changed 2026-12-08, replacing "on the frame shown": playing on to another scene emptied the row or offered elements the note was not about_; `nearestOver` in `core/near.ts`, the stage's `near` and `drawn` with `t` and `to`). Hovering one outlines it; pressing it adds it to the pick, and again takes it out ([selection model](#selection-model)). `elements_at { near, max }` answers the same ranking, so an agent sees what a person is offered.
- **The selection toolbar is always whole.** Its path and its row of element cards show with the stretch, the words and the thumbs from the pick on, on every platform; there is no folded state and nothing opens on a hover (_changed 2026-12-04, replacing "folded to two rows, a pause over it opens the rest"_: on an iPad there is no hover, so 附近 and the path could not be reached). On a touch screen its controls are 44 pt each way (`studio/ui/touch.ts`). It is moved by its own empty surface and kept inside the window ([floating surfaces](#floating-surfaces)).
- **Picking time.** The selection toolbar's time chips set when a comment or a judgement is about: a moment (its start) by default, since most feedback is about what is on screen now, and a stretch only once a person adds an end. The end stays a frame after the start and goes only by its ✕, so a drag never turns a stretch into a moment by accident. The stretch also shows on the play bar, where its ends are dragged against the film.
- **Seeing what was said.** The play bar under the preview carries a tick over the moment of each comment and good/bad mark of the composition shown, coloured by kind (settled ones quiet); a press takes the playhead there and opens it in a card on the preview with its whole thread (_changed 2026-12-04, replacing "opens its row in 反馈与历史", whose comment list #379 removes_).
- **Feedback on what the tab shows.** 批注, at the play bar's right end, needs no pick: it is about what the tab shows, as one whole, at the playhead ([comment on what is previewed](#comment-previewed); _changed 2026-12-05, replacing "the playhead's frame and every element shown on it, none left out"_).
- **Moving time.** Besides the play bar and the wheel gestures over the frame, a held sideways drag on the empty space around the frame moves time (across the frame's width is the whole film; vertical travel ignored; a grab / grabbing cursor there), and a tap there (a press let go within 500 ms before it travels past a few points) plays or pauses as the play button does, leaving the selection alone, and a compare tab's frames take the same gestures around them through the same handler (the frames themselves keep their own: the wipe's line, the onion's mix); on the frame a press still picks and a drag still boxes or circles.
- **Closing a panel.** Besides its menu's 关闭, a panel closes from a resize handle dragged to within 48 pt of the part's smallest size and held a moment (_changed 2026-12-05, replacing "held at the smallest size for 450 ms"_, which few drags hit, above all with a finger; the hold is now 200 ms), or by moving it onto the logo at the rail's top, which turns into a close target while a panel is moved. Both warn in the error colours (the error container over the part or on the target, the error colour for the label and while a panel is over the target) before letting go does anything, and both close it as 关闭 does: its rail switch brings it back where it was.
- **Tabs.** The composition and asset tabs sit in a column down the preview's right side by default (or its left; a side saved before the person chose one reads as the default), each with its icon and name, under the tabs a person pinned (a grid that keeps them, as a browser's pinned tabs); the column is as wide as they drag it, and narrow it shows icons only. The column is the only place for them: a strip along the preview's header (tabs folded to their icons, a menu of three places) was dropped, since on an iPad its tabs could not be dragged without fighting the swipe that scrolled it, and two layouts doubled every tab feature; a person who wants the room narrows the column to icons. One button moves the column to the other side, without a menu. A tab is dragged as a rail switch is: pressed and moved a few points, at once, no long press; on a touch screen only up or down, so a sideways swipe stays a swipe. Resting on a tab shows a card with a picture of it. Under the open tabs, the column lists the elements of the composition in front, its own only: a press picks one as a click on the frame does, and a nested composition opens in its own tab rather than unfolding into a tree, so the list stays one level deep. The choices are kept on the device.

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

Over a zoomed-in preview, Space is the hand, as in Figma: held, a drag anywhere on the frame moves the picture and picks nothing; a tap that moved nothing still plays or pauses, when it is let go. At 1× there is nothing to move and Space plays at once. A second press puts down a hand whose release was not heard (the focus moved away). `spaceOverPreview` and `spaceUp` in `studio/features/preview-zoom.tsx`.

Enforced by: the play action's `overClicked` in `studio/shortcuts.ts`, bound with NSH's `keymap.bind(…, { overFocused: 'pointer' })` (one rule for every button, not one per trigger); the preview's focusable body in `studio/features/preview.tsx`, focused by `takeKeys` from the frame's, the empty space's and the play bar's press. `studio/test/space-play.test.tsx` (web target) and `space-play-around.test.tsx` (headless, a click at a point) hold each case.

## 3. Follow mode: the preview follows the agent, and the person wins

<a id="follow-mode"></a>
_Accepted 2026-12-04; changed 2026-12-07 to follow any participant on the project, replacing "the open chat's agent, from the calls in its reply": an agent outside the Studio (Claude Code, Codex through `moga mcp`) could not be followed, and another window could not either._

The preview goes where a participant on the project is (see [presence](#presence)): the composition they have in front, the elements they picked or are changing, the moment they stopped at or a look asked for. Anyone can be followed from the list of who is here (跟随 on their row): a person's other window, an agent outside the Studio, a chat's agent. While a reply runs, the open chat's own agent is followed without asking; the toggle in the conversation's header turns that off on this device. While it follows, the preview's header says whom (正在跟随 Claude Code), with a ✕ that stops it.

- **Pace.** Each target stays at least 1.5 s. Targets that come faster are not replayed one by one: the preview goes to the latest once the dwell is over. An agent's change is followed once its call has answered (it says the same place again, as looking), so the frame shows the change and an element it added is there to pick.
- **What.** Where they are, from presence. An agent's call that names only a composition (a lint, a read of the document) is not followed: it would move the preview without showing anything new. A window that switched tabs is followed there.
- **How.** An agent's place plays from the change's start (or the look's moment); a person's is paused where they stopped.
- **The end of the reply.** Following the chat's agent, the preview stops on its last change, paused at its start. It does not loop (the person's decision).
- **The person wins.** A pick, a scrub, a tab switch or a press of play while following pauses it until their next message, a press of the toggle, or the 已暂停跟随 chip; taken up again, it goes where they are now. The setting itself stays on.
- **No preview, no following.** Follow never opens the preview: a person who closed it wanted the room, and a panel that keeps opening fights that. The toggle's hint says so.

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

- **Pick within the open composition.** The preview, element list and selection toolbar offer the direct elements of this composition. An inline or named composition is one target. Its row's open button and a double click enter it. A click selects one element, Shift selects the range from the last click in list order and Ctrl or Command toggles one. The preview retains its optional additive mode and the nearby cards toggle membership.
- **A press on nothing clears.** A press on empty space in the frame lets everything go, as Esc and the toolbar's ✕ do. A tap on the empty space around the frame is play/pause and leaves the pick alone ([moving time](#no-timeline), #462). Option (Alt) on the frame still picks the one element alone, and again the one beneath it; a double click still opens the element, or, when the element lies in a composition nested in the one shown, that composition, one level in as a group is entered in Figma. A double click is two presses within 500 ms of each other, counted from press to press as the systems count one, and near each other (8 pt with a mouse, 32 pt with a finger, whose tap may also drift 12 pt before it is a marquee); a touch screen reports every tap as one click, so the library and the element list count their presses the same way, and a double tap on a library item opens it in its tab as the open button does (`studio/features/double-press.ts`).
- **In sync both ways.** The element list lights every picked element, however it was picked (a click, a box, a card), and the frame outlines every element picked from the list or a card.
- **One row of element cards, picked first.** Under the path the toolbar shows one row of cards that scrolls sideways: every picked element first, then the elements drawn nearest the pick and not in it. Each card is the same height and as wide as its element's shape (a small element is fitted, a very wide or tall one is cut to fit), with a still of the element at the note's start (its icon when it is drawn only later in the stretch), its name and what it holds (its words, a video's length, an image's size). A picked card has the selected tone behind it and a card that could join has the surface tone; nothing else marks the difference. A press adds or takes out the element and the card stays where it is, so the next press lands where the finger already is; a pick changed anywhere else, or the note's start or end moved, asks for the row again, keeping the picked cards first. The last picked element's card does not take it out, since that would close the toolbar with its words. The path no longer names the picked elements: the cards do, so it shows only where they are (the group, the composition) or a frame or a stretch. Cards carry no tooltip, so Esc still closes the toolbar after a hover. _Changed 2026-12-07, replacing "已选 over 附近: a chip moves between them" (two rows of text chips): a name alone did not say which element on the frame it was, and a chip jumping between rows moved under the finger._
- **No path of levels.** The toolbar once had a breadcrumb over its cards (a frame or a stretch › the element › its asset › the nested composition › the film). It said again what the cards and the time chips already say, and its words (组件, 素材, 合成, 整段) are the document's, not a person's: someone giving feedback points at things and talks, and the agent widens the scope itself from what the note records. So there is none: when no element is picked (批注's subject, a frame, a nested composition, a track, the film) one chip in the icon the Studio draws it with says what it is about, and a pick that grows never resizes the toolbar.

Why: picking several elements is the common case (a comment about a title and the card under it), and a pick that replaced itself on every click lost them. A card shows the element itself, so the row says at a glance what is in the pick and what could join it without matching names to the frame. One rule everywhere is also the one a touch screen can use.

Costs: picking one element in place of several takes a clear first (Esc, ✕, a press on nothing) or Option-click; each card asks for a still of the frame (one per frame and theme, shared by the row); a long row has to be scrolled sideways to reach its last cards.

Enforced by: `toggleLayer` and `elementsOf` in `studio/features/feedback.ts` (the one way a press changes the pick), `studio/features/nearby.tsx`, `tab-elements.tsx` and `preview.tsx`; `studio/test/selection-model.test.tsx` (web target, desktop and iPad sizes, light and dark).

## 6. Floating surfaces are moved by their empty surface, and rise while they can be

<a id="floating-surfaces"></a>
_Accepted 2026-12-05._

What floats over the window and can be moved (the selection toolbar, a comment's card over the preview or over Before and After) has no grip. A press on any part of its own surface that no control takes (its background, a label that is only words) and a drag carry it, kept inside the place it floats in as before; a press that does not travel 3 pt is a tap, which moves nothing, changes no pick and focuses no field. A press that starts on a chip, a button, a field or a slider is that control's alone. _Changed 2026-12-05, replacing "moved by its grip" (the ⠿ beside the range row, and the one on the card): the grip was one more control to find, and on an iPad a small one._

- **It rises when it can be picked up.** Hovered (a pointer) or pressed (a finger), the surface goes from M3 elevation level 3 to level 5, and back when the pointer leaves or the finger lifts. The shadow is the M3 Expressive elevation tokens (`md.sys.elevation.level*`, in the Studio theme as `elevation-*`) and moves on the effects spring (`md.sys.motion.spring.expressive.effects.default`).
- **The pointer.** The open hand over the empty surface, closed while it is held; controls keep their own.
- **The keyboard.** Once a drag has moved it, the surface has the focus and the arrow keys nudge it on (Shift: further), as the grip's did.
- **The selection toolbar is sized by its corners.** _Added 2026-12-08._ Any of its four corners is dragged as a window's is (the diagonal resize arrows), the opposite corner staying put, kept inside the window, never narrower than 400 pt or shorter than one row of cards. A corner says it can be taken with a rounded bracket just outside it, following the toolbar's curve as a focus frame's corner does, shown only while the pointer is near that corner (or the corner is held; on a touch screen, all four while the surface is raised) (_changed 2026-12-08, replacing a dot in each corner while the surface was raised: four dots on every hover looked like noise and said nothing of resizing_). The extra height goes to the 已选/附近 cards: as many rows as fit, each card dealt to the row that is shortest so far so the nearest stay at the left, the rows still scrolling sideways together; let go, the height snaps to whole rows. The height dragged out is the most it takes: with fewer cards than rows it is shorter (no cards, no rows), with enough it is that tall, and it comes back to it on the next pick (_changed 2026-12-08: it was a fixed height, which the toolbar did not hold once the cards changed_). The size is kept on this device (`moga.toolbar-size`) and comes back the next time the toolbar opens; a double press on a corner forgets it. Until a person sizes it, it is a third of the window wide (480 to 720 pt) and shows two rows once the window is 1000 pt tall, so a big screen starts with a bigger toolbar. Why: one fixed 480 pt row showed three cards, and on a large screen the nearby elements were mostly out of sight. `studio/features/toolbar-size.tsx`.

How: a ground (`Ground` in `studio/ui/floating.tsx`) lies under the content and takes the drag; the views between it and the controls let presses through (`PASS`, `pointerEvents: box-none`) and labels that are only words take none (`LABEL`). NSH's buttons do not take the responder, so a handler on the surface itself would also hear a press on a button. NSH draws a shadow set in style, not one named by a class, so the level is read from the theme (`elevation()` in `studio/ui/shape.ts`).

Costs: a word on the surface is not a drag start unless it is marked `LABEL`; a new container inside a floating surface needs `PASS`, or presses on its gaps do nothing.

Enforced by: `studio/test/toolbar-drag.test.tsx` (web target: a drag from the surface moves it, drags that start on a button, the field, a card do not, hover raises), `toolbar-press.test.tsx` (headless, a finger: held raises, a tap moves nothing), `said-card-drag.test.tsx`.

## 7. 批注 is about what the tab shows, whole, and never picks

<a id="comment-previewed"></a>
_Accepted 2026-12-05._

批注 (the button right of the play bar, C; 引用 Shift+C with nothing picked, and the preview menu's 批注这一帧 / 引用这一帧) is about the object the tab in front previews, as one whole, at the playhead:

- **The composition's tab:** the whole film (整段 teaser), at that moment.
- **A layer's tab** (a nested composition, inline or named, or one element opened alone): that nested composition (合成 intro) or element (组件 demo-card).
- **Any other library item's tab** (_added 2026-12-08_): the item itself, recorded as `add_note { on: "<kind>:<name>" }` (`ops/note-on.ts`) and listed, read in the inbox, answered and handled as a composition's notes are. A reference video or an asset plays on the stage, so its note is at the playhead (or a stretch, or a circled region in the video's own pixels) and sits on its play bar's row; a sound has a clock too, so its tab is the preview a video's is (Vain, 2026-12-09: no sound-only UI): a card with its icon and name where the frame would be (`studio/features/sound-frame.tsx`), the same play bar with the comment row above it, play, volume and loop, the sound played in the app on the playhead's clock, and its timeline (`timeline { media }`, `ops/registry/clip-timeline.ts`) carrying its notes, so they are taken at the playhead or over a stretch and sit on the bar's row as a video's do; a picture has no clock, so a note on it is on it whole or on a part a box dragged over it circles (its own pixels, `studio/features/picture-region.tsx`), and a rule, a skill or a code file is commented on whole. What each kind can point at follows what a composition offers for the same thing: time where it has time, a region where it has pixels (Vain, 2026-12-09). A tab with no play bar (a picture, a text) has a row of its own under it with only what a video's row starts with, 批注 and 交给 Agent (Vain, 2026-12-09: the same feel on every tab); its comments are listed and opened from 交给 Agent, where a press on a row opens the comment over the item (`studio/features/item-notes.tsx`). Good and bad marks stay on what keeps a frame of what they judge (a composition, an asset, a video): the toolbar shows no thumbs on a picture, a sound or a text. Before, only a composition's tab had 批注, which left videos, pictures and skills with nothing to point an agent at.

It is its own thing beside the pick (`subject` in `studio/features/feedback.ts`): the selection toolbar opens on it, its path the moment (画面 1.20 s, or a stretch once its end is pulled) and the object; nothing is picked, what was picked stays picked and outlined, and Esc or ✕ close the toolbar back to that pick. A pick made while it is open takes the toolbar back. The note records the object alone (`add_note` with `element` for a layer's tab, none at the root) at that moment on the composition's clock, as every note does; the agent's message adds where it falls on the element's own clock (`time-in-element`), and at the root lists what is on screen as what is here (`elements-here`), not as what the note is about. _Changed 2026-12-05, replacing "the playhead's frame with every element on it, none left out, which the note records": a comment on the whole film had picked eleven elements and named them all, which read as eleven things to fix._

Costs: a comment meant for two elements on the frame is made by picking them first (a click each); 批注 no longer gathers them.

Enforced by: `studio/test/comment-previewed.test.tsx` (web target, light and dark: the root with a pick kept, a nested composition's tab, an element's tab; each note's moment and object), `comment-frame.test.tsx`, `frame-keys.test.tsx`; `test/chat.test.ts` (`time-in-element`, and no element at the root); `studio/test/item-notes.test.tsx` (a video at the playhead and over a stretch in a circled region, a picture whole and in a circled part, a sound at a moment and over a stretch) and `test/note-on.test.ts` (a note on any item: listed, in the inbox, answered, refused when the item is not there).

## 8. Baked frames: the whole film, made ahead on the device, heaviest and nearest first

<a id="baked-frames"></a>
_Proposed 2026-12-06; supersedes #490's draft (lossless zstd frames). Measured on a MacBook Air M3 and in the cloud
(no GPU), on `moga-promo` 42–46 s (240 frames, 1080p60) and five stress stretches (`scripts/stress-project.ts`)._

**Need.** The preview plays a film at its own frame rate (60 for a 1080p60 film), on the device, after the first time
everywhere, without the Studio's own UI ever waiting. Baking is never shipped in a project: each device makes its own,
in its own cache, when it is quiet (`studio/background.ts`), and drops it when an edit changes a frame's key.

### Preview transitions observed at a800903f

```mermaid
stateDiagram-v2
    [*] --> Checking: composition, revision or settings change
    Checking --> Available: matching file in bake_status
    Checking --> Queued: absent
    Queued --> Baking: scheduler starts one second
    Baking --> Queued: interrupted
    Baking --> Available: published or kept
    Baking --> LiveOnly: failed or skipped
    Available --> LiveOnly: evicted
    Available --> PlayingVideo: play and decoder returns a picture
    PlayingVideo --> PlayingVideo: late picture or brief hold
    PlayingVideo --> LivePaint: miss or hold times out
    Available --> LivePaint: pause or scrub (decoder only warmed)
    LiveOnly --> LivePaint: play or scrub
```

The wait counted both Available and LiveOnly. Its track drew Available plus the in-flight fraction, clipped to the visible
time range ahead of the handle. With four published seconds and eight skipped in a sixteen-second wait, the words
therefore read 12 / 16 s while four seconds of the track were filled. The screenshot alone does not identify which
individual attempts failed. A stage that stayed paused also had no notification when its requested frame became decodable.

### Frame selection and coverage

```mermaid
stateDiagram-v2
    [*] --> Live: play, pause or seek
    Live --> Decoding: current variant has a published segment
    Decoding --> Baked: exact requested frame arrives
    Decoding --> Live: missing file, decoder failure or new request
    Baked --> Baked: another exact hit, including a repeated request
    Baked --> Live: seek miss, edit, view change or eviction
    Live --> Decoding: segment published, retried or selected again
```

For each second, the editor checks the current variant's published files, queues what is missing, and associates each
attempt with a request ID. An interrupted attempt can run again. A completed, kept file adds coverage. A skipped or
failed attempt releases the wait to play that second live. Decoder failures and recoveries name the segment file so
a reply from another variant cannot change the current track. A missing or incomplete byte range removes that file
from usable coverage. A publication notification retries it under a stationary playhead, even with the same filename.

The wait's numerator is the duration covered by usable files **within the requested stretch**, including fractional
first and last seconds. The denominator is that stretch's duration. The same intervals draw the buffered track in
its visible time window. The current capture alone has an accent fill. Its frames enter the numerator after publication.

The opened inline composition has its own segment key and camera view. A solo, a hidden element, or a value being
tuned needs the live view. A view with a transparent ground also stays live because the segment codecs have no alpha.
A transparent overlay on an opaque composition is captured together with what shows through it. A paused decoder
redraws only the latest request. Inspection measures live layer geometry at the requested time, including over a
baked picture.

**Live or baked** (_proposed 2026-12-12, being built on `feature/live-or-bake`_). Only a second this device was seen
dropping frames on while playing it live is baked unasked: on a Mac mini every second of the five window-size scenarios
played live in time (95th percentile frame 3–10 ms, at most 19 ms), and baking them all filled 12.6 GiB
([numbers](../../bench/live-or-bake/README.md)). While the stage plays, it counts the frames it paints itself and those its clock skipped between them
(`runtime/frame-pace.ts`); a second that skipped more than a tenth is heavy and is baked at once, after what bake, then
play waits for. Not the gaps between frames: on a 144 Hz display a 60 fps film that keeps up still shows frames two
refreshes apart, so every second of the promo measured 28–32 ms at the 95th percentile, while the two that dropped
frames skipped 8–14 of 60 and the rest at most 3. A heavy second counts as light again only after two plays in a
row keep up (`studio/features/pace-book.ts`). A second not played yet plays live; bake, then play still bakes every
second it waits for. A trial paint in the bake helper cannot tell them apart (36–400 ms a frame, mostly reading the
picture back: 2.5–466× the live cost). Past the disk budget, the frames of a second seen playing live in time go
first, before any farther from the playhead (`frameRank`, `ops/bake-frames.ts`). Reading a baked frame back is decoded
on worker threads (`ops/frame-decode.ts`: one thread read 4K at 22 fps); the stage reads six at once and, while
playing, starts only reads that arrive before their frame is due. A frame is written as MOG2
(`ops/preview-rgba.ts`): eight chunks of rows, each its own Zstandard frame, so one frame decodes on eight threads at
once, behind an XXH3-128 instead of a SHA-256. Of the encodings tried on real bakes (bench/live-or-bake section F),
these two won: 6.4 ms instead of 34 for one 4K frame on free threads at 0.3 % more bytes, and 0.4 ms instead of 6.25
for its checksum, which only has to find a damaged file in a cache. Other zstd levels, the Paeth predictor and LZ4
lost on size or time. Frames written before stay readable.

**Order.** What goes first:

1. frames just ahead of the playhead that this device cannot paint live at the film's rate (a frame that took longer
   than 1000 / fps ms when it was last painted here);
2. the other stretches it cannot paint live, nearest the playhead first;
3. everything else, outward from the playhead, until the film is done.

**Store: hardware video segments.** One HEVC (H.264 where HEVC is missing) segment per second of film, 4:2:0, one GOP,
about 10–20 Mbit/s, encoded and decoded by the platform (VideoToolbox, Media Foundation, WebCodecs). Measured:

| per 1080p frame, worst frame against the captured one | size     | worst PSNR | encode  | decode   |
| ----------------------------------------------------- | -------- | ---------- | ------- | -------- |
| zstd-1 bands, lossless (WeftCut's L2)                 | 37–1956K | lossless   | 4–25 ms | 11–17 ms |
| JPEG q97 4:2:0 (#531's)                               | 58–581K  | 31.6 dB    |         | 10–47 ms |
| HEVC 4:2:0 20 Mbit/s, VideoToolbox (M3)               | 26K      | 47.3 dB    | 170 fps | 240 fps  |
| HEVC 4:2:0 10 Mbit/s, VideoToolbox (M3)               | 15K      | 45.3 dB    | 162 fps | 240 fps  |

- A frame's picture is "visually lossless" (decided 2026-12-06 on side-by-side crops): 4:2:0 is accepted, though
  saturated edges measure 41–42 dB and a 4K test pattern 31 dB. VideoToolbox on the M3 cannot encode 4:4:4 (its rext
  profile gives 4:2:2 10-bit, no better here).
- The whole 94 s film is about 85–150 MB, against 550–600 MB as JPEG or zstd.
- Jumping to any frame in the app's process (AVFoundation, a fresh decode from the keyframe): 20 ms p50, 27 ms p95.
  A player that keeps its decoder steps on without decoding again; to be measured in the real component.
- JPEG 4:2:0 at q97 misses 45 dB on colourful detail (41.4 dB on a depth-of-field wall); #531's frames move to the
  segments.

**Capture (desktop): WKWebView, one per helper process, no waiting for the screen.** Each frame is painted with
`renderFrameIndex(n)`, proved by a marker row and read back with `takeSnapshot` at full size (no screenshot):

| capture on a MacBook Air M3 | waiting 2 animation frames | not waiting |
| --------------------------- | -------------------------- | ----------- |
| 1 view                      | 28 fps                     | 62 fps      |
| 4 views in one process      | 59 fps                     | 98 fps      |
| 4 processes, one view each  | 104 fps                    | **119 fps** |
| 8 processes                 | 109 fps                    | 105 fps     |

Not waiting gives the same pixels (240 of 240 frames identical, largest channel difference 0). Views in one process
share its main thread (held up to 210 ms with four), so each view gets a process of its own; four is the M3's best.
The pipeline is about 2× real time end to end (the capture is the bottleneck): the sample's 94 s in under a minute.
The views must stay on screen (WebKit stops painting a covered view): small windows now, an occlusion switch to come.
Windows (WebView2 with Windows.Graphics.Capture) is not measured yet.

**The iPad (web).** No capture runs in the page (it would hold the UI), and WebKit has no HTML-in-Canvas yet, so the
iPad paints live (decision of 2026-12-05: drop frames, never crash) and plays baked segments only where a desktop made
them. Its WebKit plays 1080p60 HEVC and H.264 segments at 60 fps in Playwright's iPad profile (0 dropped frames).

**Key.** A frame's key is `bakeFrameKeyer` (`core/bake-key.ts`, the render cache's `frameKeyer`); a segment is valid
while every frame in it keeps its key. The segment also records its encoded scale and motion blur. Frames that draw
a code element include its drawing-buffer scale. Switching back to a preview setting can therefore reuse its completed
seconds. The Studio confirms each variant against the files on disk with `bake_status` before showing its coverage or queuing missing seconds.

The preview header shows the encoded dimensions. They follow the whole frame fitted in device pixels, capped at the
composition's size, multiplied by the chosen resolution and rounded up to a supported bake scale. Panel drags apply
the new scale on release. Zooming the time axis changes which part of the baked ranges is visible.

The stage fills the panel throughout a panel drag. Letting go leaves its displayed geometry in place. A zoomed
preview sends the zoom, centre and film aspect ratio. The stage fits the picture against both dimensions of its
actual viewport, so either axis can start limiting the fit between messages. The integer viewport includes the
fitted whole frame on both axes. This keeps a fractional pixel at its edge from becoming several pixels at 8×.

`pnpm verify:panel-resize` checks inner sizing, the presentation of the child surface and zoomed framing with TLC.
The zoom model compares image width, height and both offsets against the Studio's layout for landscape and portrait
films. The surface model checks that a settled final width survives release, and reproduces the former outer-scale
handoff. If a platform still has intermediate layouts queued during a fast reversal, they can arrive after release.

**Cache.** Files in the project's cache directory, beside the render cache; least recently used out, down to 90 % of a
budget (10 % of the disk, 4–64 GiB); the open composition's current segments go last.
Frame preview's lossless frames (_changed 2026-12-11_): past the budget (16 GiB on a computer) the frames folder drops
to 80 % at once, frames no current revision names first, then this revision's farthest from the playhead the Studio
sends with each bake. It never drops a frame nearer than the second being baked: when only those are left, the bake
stops and that second plays live. Such a second is baked again once the playhead arrives in it or within two seconds
before it (`retryNear` in `studio/features/bake-preview.ts`), once per arrival, since the frames the budget drops are
then the ones farther from the new playhead; a second that failed or that the bake skips is not.
Frame preview is on by default on macOS (_decided 2026-12-11_): at the window's bake size, 4K at 0.5 and the 1080p,
code and 60 s scenarios played as much from the cache as segments did, scrubbed 2–12× faster and showed an edited
frame baked 4–15× sooner, for up to 30 % longer cold bakes and 10–40× the disk
([numbers](../../bench/preview-frames/README.md#at-the-windows-bake-size-default-on)). 4K baked whole still plays
mostly live (the read-ahead cannot keep up with 33 MiB frames); the switch in Settings › General turns it off.

**The module.** One owner per platform runs the queue (current > ahead > background): `want(range, priority)`,
`show(n)`, `pause()`. On the desktop it is a helper process the app starts (the capture processes, the encoder, the
files), and a native component laid over the stage shows the decoded frame (nsh native components, no JavaScript on the
way). The stage only asks `show(n)` before it paints and hides the picture on any live draw.

Benches: `bench/bake-mac/run.ts` (capture modes, encode, PSNR, decode, seek; macOS), `scripts/stress-project.ts`.

## 9. No effects to sync state

<a id="no-effects"></a>
_Accepted 2026-12-06._

UI state is derived or set where its cause is, never synced after the fact by an effect. A value that follows others is a `computed` (React: computed during render, `useMemo` when it is costly); what a press, a key or an answer causes happens in that handler or the op's `.then`; state that starts over when something changes is keyed by it; an event is a function call, never a signal written for an effect to read and clear. An effect runs after the change, so the UI draws once with the old value and again with the new one, a chain of them redraws once per link, and a reader cannot see from a handler what it sets off. Effects stay for what lives outside the UI: a timer, a subscription, a native, editor or player handle, each returning its cleanup.

Costs: the Studio had 95 NSH `effect()` calls in 50 files and 47 `scopeEffect()` calls (`studio/scope.ts`, an effect per window) when the rule came in, many of them syncing state; they stay counted in `design/effects.json` and go as their files are touched, so for a while the code holds both ways. A real outside sync in a file with none needs its count raised in review, by hand.

Enforced by: `scripts/effects.ts` in the design lint (`effect/nsh`: `effect()` and `scopeEffect()`, no file past its count in `design/effects.json`, lowered by `pnpm design`; `effect/react`: React's effect hooks only in `packages/player/react.ts` and `remotion.ts`); `test/effects-lint.test.ts`.

## 10. What the Studio fetches and shows again is kept in one cache: TanStack Query's core

<a id="query-cache"></a>
_Accepted 2026-12-06._

The lists the Studio fetches and shows again and again (the start screen's 发现项目, the person's cloud projects and packages, the hot tags, the activity card) go through one cache, `studio/query.ts`, over `@tanstack/query-core`. An answer is kept by its key and shown at once the next time it is asked for; it is asked for again only once it is older than a minute (`FRESH`), when the screen shows again; asks for the same key at the same time share one request; a list read a page at a time keeps its pages together (`paged`). Each list says when its first answer is still on its way (`pending`), and draws its rows or cards in outline meanwhile (`studio/ui/skeleton.tsx`), so the page keeps its shape and nothing jumps when they come.

The Marketplace panel's searches and item lists, a package's page, favorites, organizations, one's published packages and the models a conversation can use read through the same cache (`ask`, `kept`): a page asked for again shows what was kept at once and refreshes behind it. Every successful operation that changes the Hub or the cloud (any `hub_` or `cloud_` operation but the reads, an import and the start of a sign-in: `afterOp`, called by `op()`) makes everything kept stale, so the lists on screen ask again at once and a change one just made never waits out the minute. A failed request is tried once more only when nothing answered; an error MOGA answered with is not asked again.

Why the core and not a cache of our own: dedupe, staleness, retries and pagination are what it is, tested by many, and it holds no UI. Why not `@tanstack/react-query` or NSH's `resource`: the Studio is NSH, not React, and a resource belongs to the component that made it, so a screen drawn again starts empty. The observer writes into a signal (`cached`, `paged`) and lives as long as the app, one per list, so no component subscribes and no effect is needed ([no effects](#no-effects)). Why still outlines and not a shimmer: a shimmer draws every frame on the main thread, on the screen that should open calm.

Switching the Marketplace panel between 工程 and 全部 twice asked the Hub 6 times before and 3 after (each list once). Measured with a Hub 600 ms away (`node scripts/hub-local.ts`, a delaying proxy): going back to the start screen from a project asked the Hub 6 times before (the sample, the orgs, 30 projects for 4 cards, the cloud projects, the packages, the hot tags) and once after (the orgs).

Enforced by: [recent projects](../../test/recent-groups.test.ts).

## 11. The curve area draws the engine's own curves, under the track

<a id="curve-area"></a>
_Accepted 2026-12-07._

An element's tab has a curve area under the play bar's track (`studio/features/curve-area.tsx`): the curve of the one value picked by its chip, its time lined up point for point with the track (`trackBox`, the same span as the bar). It opens from a button on the row of controls under the track and stays shut with 全部 or a value without a move; open or shut is kept on the device (`moga.params`). Its header is one row of fixed height: 数值曲线 / 速度曲线 (a colour only as speed), 二次 / 三次 and 曲线预设; no number fields and nothing that pops over the plot, so nothing moves while a handle is dragged.

The plot never reimplements easing: the Studio reads a value's keyframes through core's sampler (`core/sampler.ts`: core's `easeSpec`, `easeAt` and `mixValue` over core/params.ts's `segmentsOf`, compiled once per list of keyframes, giving what `keyedAt` gives; `studio/features/curve-maths.ts`), so what it draws is what the stage and the render play, a spring until it settles, a named curve, an ease token. Keyframes are points that are pressed (picked, the playhead taken there), never dragged: moving them in time is the keyframe row's. A handle, taken by its dot or anywhere on the line from its keyframe to it (a band 12 points wide, so one dragged out of sight or under another point can still be taken; it then moves by as much as the pointer), edits the speed curve into a keyframe, time kept within the move and the value free to swing past; let go it is one change, the same curve written into every picked speed curve (`set_param` `ts` with `ease`). A quadratic curve is the cubic `[⅔Qx, ⅔Qy, ⅓+⅔Qx, ⅓+⅔Qy]` of its one point Q, so the engine and every package read it as they read any speed curve.

A preset is an ease as `set_param` takes it. 存到工程 writes it as an ease token of the project (`put_token`): a speed curve as `cubicBezier`, a spring as `spring`, a named curve as `curve`, the last two without `dur`, so they span the keyframe's time where they are used. Collaborators and the packages made from the project carry them, and they show first in the popover.

存为我的预设 keeps an ease as one of the person's own, for every project: first on this computer (`curve-presets.json` in the MOGA home, `ops/curve-presets.ts`), so it works signed out and offline, and when signed in with their MOGA Hub account (`hub/curve-presets.ts`, kept in their space: [personal spaces](hub.md#personal-spaces)), as favorites are, so another computer signed in to it has them. A preset keeps a self-contained ease, never a token, which only means something in its project. Each preset has an id made where it was made and the time it last changed. A deletion is kept as a mark, and syncing is one request: the computer sends its whole list, and the Hub keeps the later copy of each id and answers with the whole list, which the computer keeps by the same rule (`merge`). So two computers that changed different presets offline both keep their changes, and the last change to one preset wins. Why not the Hub alone, as favorites: a curve is made mid-edit, often offline or signed out, and must not wait on the network. Why not a list kept in a project: the person wants their curves in every project, and a project's eases are already its tokens (存到工程).

<a id="dense-keyframes"></a>
**Dense keyframes are drawn as a long list is** (_added 2026-12-07_). A camera path baked to a keyframe every frame gives a value thousands of keyframes, and the keyframe row and the curve area made a view per keyframe and worked everything out again on every frame (8 fps playing at 7,500 keyframes, the page stuck at 20,000). Both now draw on canvases, and only what the window the bar shows holds (`viewRange` in `studio/features/preview-time.tsx`, the whole stretch until a zoom narrows it). What depends on the keyframes is worked out once per change of them: the value's keyframes compiled (`core/sampler.ts`: a read is a binary search; the curve is read once per pixel of the window and its scale taken from those reads) and the row's moments (`rowPlan` in `studio/features/param-looks.ts`). What follows the playhead is a lookup in them (the value followed, the moment at the playhead, the keyframe edited: binary searches), and the playhead, the moment at it and the box being drawn are on canvases of their own over the rest, which is drawn again only when what it shows changes. Each moment is drawn by the room it has: a diamond from 12 points from its neighbours (pressed, dragged), a tick from 3, and under that a band with the followed value's line in it; a press takes the nearest moment within reach, never its neighbour. Only diamonds, at most one per 12 points, get a view of their own (their words for screen readers, their testID); the row and the plot say how many keyframes they hold in their accessibility value. Why not a view per keyframe kept off screen: views cost the reactive runtime and layout per keyframe whether seen or not, and keyframes closer than a press can tell apart are one mark to a person anyway.

Enforced by: [curve maths](../../test/curve-maths.test.ts), [the sampler](../../test/sampler.test.ts), [the keyframe row](../../test/param-looks.test.ts), [params](../../test/params.test.ts), [tokens](../../test/tokens.test.ts), [my curve presets](../../test/curve-presets.test.ts), `studio/test/curve.test.tsx`, `studio/test/dense-keys.test.tsx`.

## 12. Compare is a mode of the tab, not a tab of its own

<a id="compare-mode"></a>
_Accepted 2026-12-07 (#586)._

A change before and after (a version from the history, a reply's change or one of its edits, a version chip in a reply, the history popover's diff against now) is shown in the tab of the composition it changed, as that tab's compare mode: its icon becomes the compare icon, the preview draws the two sides, the element list colours what changed, and the compare bar's ✕ takes the tab back to itself. Everything opens it through `openCompare` (`studio/features/review.tsx`): the tab in front when it shows that composition (for the diff against now, whatever is in front, a layer's tab too), else the composition's own tab, opened or brought forward. One tab compares at a time: opening a compare takes any other tab out of compare mode.

When the compare is an agent's turn, its edits are listed one by one over the element list (`studio/features/compare-edits.tsx`); the turn travels with the compare, so pressing an edit that changed another composition moves the compare to that composition's tab and the list stays.

Each row of the element list that the change touched has 撤回此改动 under it (`studio/features/element-revert.tsx`), never a ✕. It takes back that element's part of the compared change (for a nested composition, the changes inside it), and nothing else:

- It is a new version on top of the history, which stays as it was. Undo takes it back like any edit.
- Only the fields the change touched on that element are written, each set back to its value before the change. The element's other fields stay as they are now.
- An element the change created is taken out. An element it deleted comes back with its props, at its place.
- A field a later edit changed again (its value now is not the one the change set) is left as it is by default. Before anything is written, the person sees each such field with its value before the change and now, and chooses 撤回其余字段, 仍然覆盖 or 取消.
- Afterwards the change reloads and the row says 已撤回.

It is `review_change { decision: 'rollback', units }` (`ops/element-history.ts` rollback), the same operation the CLI and agents over MCP call to take back an element of a change. `force` overwrites the fields changed again. `changes` lists those fields per unit beforehand (`conflicts`), and the rollback answers with the ones it left. `restore` with an element is the other way back, and it is not used here: it puts the whole element back as it was in a version, later edits to it included.

Why so narrow: a person reviewing a change wants to take back one element's part of it and nothing else. Silently overwriting a later edit would lose work the person may not have seen, so those fields are left alone unless the person says otherwise. One operation for the Studio and agents keeps the semantics in one place.

Why: a separate compare tab was a second tab on the same composition, with the same element list and play bar, that closed and replaced itself; the person had two places for one thing, and the History popover (#593) already compared in place. _Replaces the one compare tab (the editor's preview tab way)._

Costs: the composition's tab cannot be played as it is now while it compares (✕ first); a change to an asset alone is shown on the composition open now, or the asset's tab when none is.

Enforced by: [compare mode](../../studio/test/history-tab.test.tsx), [the agent's edits](../../studio/test/compare-edits.test.tsx), [撤回此改动](../../studio/test/element-revert.test.tsx), [an element's part taken back](../../test/element-revert.test.ts).

## 13. An element's values are fetched once per version and worked out at the playhead in the Studio

<a id="params-sync"></a>
_Accepted 2026-12-07._

An element's tab asks `element_params` for its values and their keyframes once per element and document version (the files' `revision` and the values set here), never per frame. Fetching is one state machine, `studio/features/params-sync.ts`, built as live sync's link is (`ops/live-link.ts`): named states (idle, loading, ready, refreshing while the last answer still shows, error) and every move checked against its table, `SYNC`. Each request carries the number its state was given, and an answer or failure is heard only by the state still waiting for that number, so a slow answer for an element or version since left behind never overwrites a newer one.

The values at the playhead are worked out from the stops in the Studio (`studio/features/param-now.ts`) through core's sampler (`core/sampler.ts`, the one the keyframe row and the curve area read: core's own `easeSpec`, `easeAt` and `mixValue` over the segments `set_param` writes, each curve parsed once and a moment found by binary search), in the composition's theme with the tokens the stops name, which `element_params` now sends (`theme`, `tokens`). They match the operation's own `now` at every frame for speed curves, springs, named curves, linear moves, colours and holds (`test/params-sync.test.ts`). They follow the playhead's frame, not the playhead: a move within a frame recomputes nothing, and the list of values is not asked for again. `element_params` keeps `t` and `now` for agents and takes `stops: false` for a small answer.

A value with more than 200 keyframes (a baked path) unfolds to a list that makes only the rows near its window (nsh's `List`), opened at the playhead's keyframe, with a press back to it.

Why not a cache keyed by moment (as before): every frame the playhead rested on was a request carrying every stop of every value, 62–196 MB per 2.5 s scrub of a baked path. Why in the Studio and not a slimmer request per frame: the stops are already there, and a value at a moment is a halving and one ease, cheaper than any round trip.

On a scrub across the play bar (2.5 s, 150 moves): `element_params` requests went from 145 / 151 / 106 (baseline / 7.5k stops / 20k stops) to 0, and 0.3 / 77.5 / 153.8 MB to 0. The play bar's keyframe row, which then still blocked the main thread on a baked path, is drawn as a long list is (#634, [dense keyframes](#dense-keyframes)).

Enforced by: [params sync](../../test/params-sync.test.ts), `studio/test/params-sync.test.tsx`.

## 14. A value is written when the hand lets go, never while it moves

<a id="held-values"></a>
_Accepted 2026-12-07._

While a value is held (a slider or a number field dragged, a colour dragged on the picker's area or sliders, a keyframe moved along the play bar, a number or a name typed), it lives in memory only: its row shows the draft at once and the stage draws it through `tune` (`studio/features/preview-stage.ts`, the stage's `MOGA.tune`), once a display frame at most, so the picture follows the hand. Nothing reaches the project. One write follows as the hold ends (`onEnd` of `studio/ui/scrub.tsx`'s controls, `onChangeEnd` of the colour picker, a field left or submitted, the drag released): one commit in the history, one change sent to the room for [live sync](sync.md#room), one refreshed stage document; the stage keeps drawing what was tuned until that refresh has it (`untune(written)`), so the old value never shows in between. A press that sets a value at once (a preset colour, a switch, a choice) is its own end.

The same holds for the project's design tokens (`studio/features/tokens.tsx`): a dragged number or colour is held and written once as it is let go, and a token's name once as its field is left. Before, they were sent 400 or 600 ms after the last move, so a slow drag or a pause in typing wrote several times.

Why: the colour picker reported every pointer move (nsh's `ColorPicker` `onChange`) and the params panel wrote each one with `set_param`: a commit, a room message to every copy and a stage reload per move, with the stage a round trip behind the hand. What a person is still deciding is no change to the film; what they settle on is.

One module and one table (`studio/features/held-value.ts`, `HELD`): a held value is `idle`, `holding` (drawn, nothing written), `writing` (its one write on its way) or `settling` (written, the stage still drawing it until it has loaded the write), and every move is checked against the table. A kind of value plugs in with an adapter, the one place that knows how it is drawn and written (`held-param.ts` for the params panel); a new tunable value writes an adapter and gets the rest. The rules the module keeps, model-checked with TLC (`formal/held/Held.tla`, `pnpm verify:held`, with a config per rule taken out that must fail): one write per press (`OneWritePerRelease`); from the first move on, the row and the stage never show a value older than the hand's, or one another device set after it (`NoFlashBack`: the stage keeps the tune until it has loaded the write; a write coming back forgets the row's draft only while it is still that value; holding a value again over its write and cancelling goes back to that write); one value held at a time, holding another lets the first go (`AtMostOneHeld`); and once the hand and other devices stop, the row and the stage show the document (`Settles`). Letting go at what the document has now writes nothing, even when another device set it meanwhile. Every held value goes through it: the params panel (`held-param.ts`), a keyframe dragged along the play bar or its value open over it (`held-keys.ts`), a design token (`held-token.ts`) and a clip's head or tail dragged on the timeline panel, a value tuned in a keyframe row's number field (`held-timing.ts`, [held edits](timeline.md#held)). When the project may no longer change while a value is held (this copy became a reader: past its plan's device limit, or its organization unpaid; `live_sync_status` says `read`), every held value is let go as Escape would, writing nothing (`cancelHeld`); a write already on its way goes on, and the server takes or refuses it.

Enforced by: the design lint's `held/write` (`scripts/held-writes.ts`, `test/held-writes-lint.test.ts`). An `onChange` of a control that reports while it is held (`Slider`, `NumberField`, `ColorPicker`, `ColorArea`, `ColorSlider`, `ScrollBar`, `TextField`), a move handler (`onMove`, `onResponderMove`, `onPointerMove`, `onDragMove`, `onScrub`), and a component's prop that one of its own held handlers calls (`ColorValue`'s `onMove`, through any number of wrappers) may not reach an operation that `mutates`, through its own code, the file's functions or the Studio's exported ones. A call into the held-value module (`studio/features/held-*.ts`) is the way in and is not followed: it draws while held and writes once, as the hold ends. And `held/stage`: only those files call the stage's `tune` and `untune`, so what the stage draws and when it lets go stay with the table.

### The stage content has a separate lifetime

The stage page being ready is not the same as the next revision being visible. The content load has one current ticket, separate from play/pause: **preparing**, **prepared**, **replacing** (structural loads only), **waiting for first paint**, then **showing** or **failed**. The host invalidates its earlier ticket when it receives a newer load; runtime preparation may finish out of order, but only the latest may install or acknowledge its picture. Preparation leaves the old view alone.

On the same preview target, a saved code-parameter value or its keyframes can replace the compiled inputs of the view already on screen. This keeps the exact sandbox frame and does not start its WebGL scene again; the release still writes once through the held value. A change to the source or structure rebuilds instead. The old code page is retired before the new code page mounts, rather than running two heavy scenes at once. Retiring releases its message and load listeners, reply timeouts and any held picture. A structural load can still show the stage background while the next code page starts. The live first-paint wait is bounded for a slow or unavailable asset.

The stage protocol's hello/ready test is separate from the content model (`formal/stage/StageContent.tla`, `pnpm verify:stage`). The content model checks newest-only publication, compatible frame identity and retired resource release, with a counterexample for each removed guard. The browser tests also persist a keyframe through `set_param`, compare the before and after preview pixels, and exercise frame retirement and delayed document preparation.

## 15. Presence: who else is on the project on this computer, and what they are doing

<a id="presence"></a>
_Accepted 2026-12-07._

The preview's header shows who else is on the project, as a stack of faces: each other Studio window (a person, round) and each agent calling operations (a rounded square): a chat's own agent, Claude Code or Codex through `moga mcp`, a `moga` command. A ring in the participant's colour while it edits; faded while it is away. Pressed, the stack lists them with their state (在 here, 在看 looking, 在改 editing, 离开 away) and where they are (the composition, how many elements). Alone, nothing shows. It never lists each action: what changed stays with the chat's call chips and the history.

Built first for one computer (the person and their agents); a project in [live sync](sync.md#room) adds who is on it on its other devices, on the same list.

- **One table.** A participant's state moves only through `PRESENCE` (`ops/presence.ts`, on `core/machine.ts`): here, looking, editing, away; leaving is allowed from any state. Model-checked with TLC (`formal/presence/Presence.tla`): states move only by the table (`TableOnly`), one that is alive and beating is never shown away (`LiveShown`, which fails without heartbeats), one with a change in flight is shown editing even while its other calls run beside it (`EditShown`, which fails unless the changes in flight are counted), editing ends once no change is in flight (`EditingEnds`, which fails if a call never answers), and one that is gone is cleared (`Cleared`); `pnpm verify:presence`.
- **Agents say it as they call.** Every operation runs through `registry.run`, which reports the caller (`ops/presence-agent.ts`): editing at the composition and elements the call names while a change runs, looking otherwise, back to looking when it answers, and a heartbeat every 15 s between calls. A person's own calls from the Studio report nothing; the window says where it is itself (`presence_set`: the composition in front and the elements picked, said once a second at most when it changed; a heartbeat every 15 s that says its name and where again, so a server that started again has it all; gone when it closes, and said again on coming back from the page cache).
- **Memory, never the project.** The list is the serving process's memory (`moga serve`, or the web version's worker). An agent in another process writes one small file under the project's `out/presence/` (written whole, then moved in), outside history and live sync as `out/show.json` is; the server's watcher reads it and sends the whole list on `/api/events` whenever it changes. Nothing of it is versioned or synced.
- **Timeouts are the server's.** Silent 30 s: away (mid-edit too: a crashed agent). Away a minute more: gone, and a file left by a killed process is removed. Looking at nothing new for 30 s: here. A state counts only when said after the last one (`stateAt`, a clock that never repeats in a process), and a file read again unchanged is no news: it does not bring one back from away.
- **Other devices, through the room.** A live copy tells the others who is on the project on this computer (`ops/presence-live.ts`): its whole list as a `presence` message, when it changes (once a second at most), every 15 s while anyone is here, and as it joins or joins again (fresh: each other copy answers with its own, as it does for a list from a copy it did not know). The room passes lists on and keeps none (`hub/room.ts`); a reader's editing is passed on as looking, and as a copy's socket closes the room tells the others an empty list for it, unless the copy is back already on a new one. Another device's participants show on the list with its name (Desk · 在 Main), their ids after the copy's (`copy:window-…`); a list not heard again for 45 s goes, and a copy that leaves live (offline, stopped) drops them all. A viewer through a link tells nothing. Model-checked (`formal/presence/Remote.tla`): once nothing is on its way each device shows who is on the other (`Agree`, which fails without fresh, or when a late close is not checked), a copy gone is cleared, and a reader is never shown editing.
- **Where, on the work itself.** On the frame, each other's picked or changing elements are outlined in their colour under one name tab (小林 · 5; past 20 elements, one frame round them all), and their playhead stops are lines with their face on the play bar (`presence-stage.tsx`). In the lists, small faces end the row of an element they are on (a group's row when it is inside one), with 在改 while one edits, and the tab of a composition they have in front (`presence-rows.tsx`). Away participants are left out of all of these.
- **What just changed.** A version that lands from an agent or from another device shows on the frame for a moment: the elements it changed on the composition in front, outlined in its author's colour, with a tab that says who and what (Claude Code · 标题和副标题加粗). It holds about 1.6 s and fades (`presence-changed.ts`, drawn by `presence-stage.tsx`); with less motion asked for, it goes at once when `landed.ts` lets it go (4 s). While it shows, its author's own outline steps aside for it. A person's own change in this Studio shows nothing: they saw it as they made it. A version's author is named as presence names them, or by its program (`core/clients.ts`) once they have left.
- **Show in Studio.** `show_in_studio`, how an agent points the person's Studio at what it means, sits beside presence (`ops/registry/presence.ts`); the [follow mode](#follow-mode) follows any participant on this list.

## 16. A switch taken off the rail takes its panel off the screen

<a id="rail-hidden"></a>
_Accepted 2026-12-07._

A person who never uses a panel (the conversation, the library, the Marketplace) takes its switch off the Control Rail: from the switch's right-click menu (从控制栏隐藏), or from the rail's blank space, whose right-click menu lists every switch the rail can have, checked while it is on the rail, and puts one back.

- **Off the rail is off the screen.** Taking a switch off closes its panel wherever it shows, a window of its own included, as its menu's 关闭 does (it remembers where it was). A switch put back does not open its panel; pressing it does.
- **A view preference, not an edit.** The list is kept on the device (`moga.rail-off`; `moga.rail-hidden` before the [Agent panel](#agent-panel), read once, beside the rail's order) for every window, as the order is; no operation reads or writes it, as none does the layout. The palette and an agent can still open a panel whose switch is off; the rail does not grow it back.
- **Settings stays.** The switches pinned to the rail's foot (Settings), Search and the cloud are not listed.
- **The numbers count what shows.** Ctrl/⌘ 1 to 9 press the switches on the rail, top down; a switch taken off keeps its spot in the order for when it comes back.

## 17. Notes wait in a batch, handed to whoever listens

<a id="feedback-batch"></a>
_Accepted 2026-12-09 (#807)._

A person reviewing a film leaves many notes and wants them read together, as a code review's comments go together when it is sent. So every note the selection toolbar keeps is held (`held`): no agent sees it, in `inbox`, `wait_feedback`, `timeline` or `trail`. The toolbar has one way to keep a note, 批注, with the chat on the rail or not; there is no quote or send beside it, since handing the batch covers both.

交给 Agent · n, by 批注 under the play bar, counts what is held and opens the batch (it sends nothing by itself): each note can be sent alone or deleted, and the notes handed before are listed with whether an agent has read them. The built-in agent and agents outside MOGA are kept apart, each with its own button, never chosen for the person:

- 内置 Agent (a sparkle, `agent-spark`), to the built-in agent, only with it as the Agent panel's mode ([§24](#agent-panel)): the notes go to its conversation as one message that quotes them, and it starts on them (into its composer instead while a reply still runs). They are marked `toChat`, and no agent outside MOGA sees them. Changed 2026-12-19: they went into the composer as quotes, to add a line to; feedback and the chat are kept apart now, so handing feedback over is one press.
- 外部 Agent, to agents outside MOGA (over MCP or the CLI): one waiting in `wait_feedback` gets the batch at once (a green dot on the button says one waits; `wait_feedback` writes `library/waiting.json`, local to the computer, as `moga mcp` runs in a process of its own), else it waits for the next agent that reads its inbox. Neither button carries a count (交给 Agent · n does) or a line of words: each names its recipient directly and describes delivery on hover. 内置 Agent is a sparkle, 外部 Agent a plug (MCP): one shape each, never an icon with a badge, which was too small to tell apart (2026-12-19).

## 18. Setting up a model service says what it still needs, as the service named it

<a id="provider-setup"></a>One module and one table (`studio/features/provider-setup.ts`, `SETUP`): the setup under Settings' model service and the composer's 先接上一个模型 card is `editing`, `checking` (接上 pressed, `set_provider` on its way), `ready`, `missing` (one named piece) or `refused` (the service did not take the key or answer at the address). `set_provider` answers `need` (`key`, `url` or `model`, the first the api engine still lacks, from `active` in `agent/providers.ts`), and the card says that piece: it once said 还差一个 key for anything not ready, so a custom OpenAI-compatible service whose key was kept but which listed no models (its `/models` 404, as some ModelArts MaaS keys answer) said the key was missing. An answer counts only for the last ask while the service it was asked for is still picked; one about a service picked away from never lands on the one picked since. A model id a service takes but does not list is kept by hand (`ProviderSettings.added`, `add_model`, `remove_model`; `set_provider` keeps any model it was given that the service does not list) and listed first with the service's own models everywhere a model is picked (`list_models`, `list_agent_models`, the composer's model menu), so several typed for one service are switched between like any others. A custom service with none kept asks for the model ID in a field of its own in step 3 (no list to pick from); with some kept, the list shows them and the field adds another; Settings shows them as chips to pick or remove. A custom service's list is read at its chat path's `/models`, then at the host's `/v1/models` (ModelArts MaaS chats at `…/openai/v1` and lists at `/v1/models`), without models whose `status` is `disabled` (not opened for the key). Huawei Cloud ModelArts MaaS is also a service of its own (`modelarts`): chat at `https://api.modelarts-maas.com/openai/v1`, list at `/v1/models`, and in the web version through the relay like every service a page cannot call (its relay forwards to the host, `relayPath` says the chat path). A custom address the web version cannot reach (no CORS) is said as that, with the desktop app as the way out (`webBlocked`), instead of the browser's bare "Failed to fetch". `formal/provider-setup/Setup.tla` (`pnpm verify:provider-setup`) checks that what the card says is true of what is saved (`Truthful`), that every move is in the table (`Moves`), and that a person who fills every step is connected (`Connects`), with a config per guard taken out that must fail (`NoReason`, `NoStamp`, `NoTyped`) and `Before`, the code before.

## 19. Many shapes draw into one canvas while the preview plays, redrawn only when one of them changed

<a id="batched-shapes"></a>
_Decided 2026-12-09. Measured in the cloud (headless Chromium, no GPU) on the 1,349-shape poster `pnpm ui:heavy`
makes: 300 frames one after another (`renderFrameIndex(n)` then two animation frames), 10 s of play on the stage page
alone, and 6 s of play in the Studio (`play.stageFps`)._

**Need.** A poster of over a thousand animated shapes plays smoothly in the preview, and a frame of it costs about
the same whether 50 or 1,200 of its shapes move.

**What the time goes to.** Not to working out values: every element's props for a frame take 2 ms. Skipping the
elements whose props did not change since the frame before saves nothing (9.6 → 9.7 fps): an unchanged shape already
writes nothing (m3e-shape sets an attribute only when it changes), and in the busy seconds 1,100–1,200 of the 1,349
shapes do change every frame. What costs is each shape that changes: its path rebuilt as a string in JS (about a
quarter), then the browser restyling, repainting and compositing 1,350 SVG nodes, each its own compositing layer
(about 60 %).

| poster, 1,349 shapes                   | frame median / worst | busy second | frame by frame | play, stage alone | play, Studio  |
| -------------------------------------- | -------------------- | ----------- | -------------- | ----------------- | ------------- |
| an SVG node per shape, a layer each    | 80 / 337 ms          | ~190 ms     | 9.6 fps        | 15.1 fps          | 8.8–9 fps     |
| skip unchanged elements                | 77 / 310 ms          | ~190 ms     | 9.7 fps        |                   |               |
| no `will-change` (one painted stage)   | 50 / 237 ms          | ~130 ms     | 13.6 fps       | 17.8 fps          |               |
| one canvas per run, redrawn when dirty | 55 / 92 ms           | ~60 ms      | 18.4 fps       | 21–24 fps         | 12.6–13.9 fps |

The canvas picture matches the SVG one but for antialiased edges: 0.009 % of the frame's pixels differ by more than
60 of 255. On a GPU, canvas 2D is accelerated; to be measured on the Mac. What is left is the canvas's raster (about
half) and, in JS, the geometry and the key.

**How After Effects does it.** A layer is rasterized into a buffer and the comp is composited from buffers, never one
live node per layer; a layer whose inputs did not change keeps its buffer; RAM preview keeps whole frames (our baked
frames, [8](#baked-frames)).

**The decision.**

1. A component may also draw into a canvas the stage hands it: `paint(g, t, props, ctx)`, `g` a
   `CanvasRenderingContext2D` already placed at the element's box (its top left at 0,0, turned and scaled as the
   element is), its opacity set. It answers `false` when it cannot draw these props there (m3e-shape with an icon or a
   partly drawn outline). `renderAt` stays the contract every host keeps; `paint` is optional
   ([motion spec](../motion-spec.md)).
2. In each group's world, a run of at least 16 consecutive component elements (`RUN_MIN`; a nested group or any other
   element ends it) gets one canvas, placed where the run starts, so stacking order holds. Element order is the
   document's; an element in a depth space is ordered by its depth, so a run under a lens is always nodes.
3. Only while the preview plays (a live load, not an export with `flat`). Paused, scrubbed, rendered or checked, every
   element is its node, so a pick, the drawn boxes, inspect, the render rules and the frame cache see what they always
   did, and renders keep their pixels.
4. A run is drawn into its canvas only when every element of it on screen can be: its component has `paint`, it has
   a box (`w`, `h`) and none of what only the page draws (a clip, a blur, depth: `z`, tilt or the camera's aperture,
   motion blur, a card, an idle bob), it is not followed by the Studio (its outline reads its node), and `paint` does
   not answer `false`. Otherwise the whole run is nodes for that frame.
5. The canvas has as many pixels as it takes on screen: the device's pixel ratio, the host's fit of the stage and the
   camera's zoom (at most 8,192 a side). A canvas scaled down by the compositor loses its smooth edges.
6. An element shown alone or hidden in the Studio is left out of the canvas, as the same set leaves out its grade.

**A run's state, each frame.** The stage keeps, per run, the key its canvas was last drawn with: the theme, the
canvas's scale, and each element on screen with its props (numbers to 1/1000). m3e-shape keeps its outline (a
`Path2D`) and builds it again only when its shape, size or turn changed.

| state | when                                                                                          | this frame                                             |
| ----- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| nodes | not playing, or an element on screen cannot be drawn there                                    | every element its node; the canvas hidden, key cleared |
| clean | playing, all paintable, the key is the one the canvas holds                                   | nothing drawn; the nodes stay out of the page          |
| dirty | playing, all paintable, the key changed (a value, an element on or off, the theme, the scale) | cleared and drawn whole; nodes out of the page         |

`formal/batch/Batch.tla` (`pnpm verify:batch`) checks the promise: whatever changes between two frames (a value, an
element on or off, paintable or not, the theme, play and pause, what is followed), after the frame each element on
screen is shown once and as it is now, by its node or by the canvas, and one off by neither (`Shown`). A config per
guard taken out must fail: a key without the theme (`NoTheme`), a key of every element's value whether on or not
(`NoMembers`), a canvas left up when play stops (`NoHide`).

**Next.** A run redraws only the boxes of its dirty elements (dirty rectangles) when few of them changed; the stage
measured on the Mac's GPU; other components that draw many of themselves (texts, simple boxes) learn `paint`.

## 20. Only a composition opens

<a id="only-compositions-open"></a>
_Accepted 2026-12-09._

As in After Effects, where a shape, text or solid layer cannot be opened and a precomp opens as a composition, only a
composition opens in a preview tab of its own: a composition of the project, a composition element nested in the one in
front (it opens the composition it shows), or an inline one. A shape, a text, a picture, a video or a component element
does not: a double press on its row in the tab column's element list does nothing, and the preview's right-click menu
has no 打开 for it (`opensLayer` in `studio/features/feedback.ts`). It is looked at where it plays, in its composition,
and its values and keyframes are tuned there with 调整 ([21](#adjust-in-composition)). Animation made once to be used in
several places lives in a composition, nested where it is used; elements already placed move into one with 预合成
(`nest_elements`, [document model §8](document-model.md#nest-elements)). A library component does not open a tab of its
own either: it is seen in a composition.

- **Why.** An element's own tab showed one element on its own clock, so the same thing had two places to be tuned, and
  a component's tab had a timeline it does not own. With only compositions opening, every tab is a composition, every
  element has its time range in one, and what is reused is a composition.
- **Tabs already open.** An element's tab kept from before still shows (its values list stays at the column's foot);
  nothing opens a new one.

## 21. An element's values and keyframes are tuned in its composition (调整)

<a id="adjust-in-composition"></a>
_Accepted 2026-12-09._

An element’s disclosure button opens its values and keyframes under its row: the composition, then the element, then a value
(its chip), then a keyframe (its diamond, then its popover).

- **Under its row, not under the list.** Its values open right after its row in the tab column's element list
  (`ElementValues` in `studio/features/param-rows.tsx`), so with 25 elements the third one's values are under the third
  one, not a scroll away in a section after all of them. The column has no section of its own for them.
- **Over the play bar.** The values with keyframes are chips in one line that scrolls sideways, and their keyframes a row
  of diamonds, over the play bar's track on the composition's clock (`KeyChipLine`, `KeyRow`), as an element's tab
  showed them; a diamond opens its popover and the curve area.
- **Every value, the keyed ones first.** All of an element's values are listed: its own (a shape's, a component's
  props, a code element's params) and, on every element drawn in the frame, its place and look as an After Effects
  layer's transform: x, y, scale, rotation, opacity (`element_params`, group `transform`), and a nested composition's
  timing in the one it is placed in: in and speed (group `timing`, set where they rest). A composition element's own
  keyframes there are its own, apart from those inside the composition it shows. By default only the values with
  keyframes are listed while it has any; a chip shows all of them, and back. A value without keyframes changed sets
  where it rests; its ◇ starts its keyframes at the playhead. Editing a value or keyframe keeps the property order. Extra numeric tracks without a declared position follow the declared properties in property-name order.
- **Selection and disclosure.** Clicking a row selects it. Its chevron opens or closes its values independently. The toolbar's 调整 operates on the selected element. Start and end use the containing composition's clock. Each endpoint can be trimmed independently. Moving the time position shifts both endpoints by the same number of frames in one edit. Duration displays their difference in frames. The containing composition's document order gives the rows their stable order while trimming. Timing has no keyframes. A sequence places its parts consecutively, so the start of an unattached part follows the preceding part. In an inline composition, clearing the selection shows the composition's camera values and keyframes when it has a camera.
- Enforced by `studio/test/element-adjust.test.tsx`, `test/params.test.ts` and `test/shapes.test.ts`.

## 22. A timeline panel: tracks for a film, one row per element for a shot

<a id="timeline"></a>
_Proposed 2026-12-11. Supersedes [1](#no-timeline) once accepted. Explored in a clickable
[prototype](https://claude.ai/artifact/98g6NsWdBCHm88Y7UboKMj); every action, operation and check is in
[timeline](timeline.md)._

**Need.** [1](#no-timeline) named its own costs, and they are what people now hit: a trim is a number typed in the
tab's values instead of an edge dragged against the film, the order and length of elements cannot be seen, an element
not drawn at the playhead cannot be picked, and a stretch of time for a note is set with chips on the selection
toolbar. Once times are on screen, keyframes are too, and they can be picked like elements.

**Decision.** The timeline is a panel like the others: closed by default, opened from the rail (or the play bar), and
moved and docked wherever a person drags it, under the preview or beside it (`studio/panels.tsx`). The play bar stays
either way. Its panel id comes off `RETIRED`, so a layout saved before #382 that names it shows it again. How it lays a composition out is the composition's choice, saved in the document:

- **Tracks** (`timeline: "tracks"`, for a film), edited as in Premiere and DaVinci Resolve. Tracks are the
  composition's own (`tracks`: named, reordered by dragging, muted or turned off, locked, with sync), numbered from the
  bottom (a higher one draws on top), and hold anything, as CapCut's: a video, a picture, a text, a sound, a component,
  a composition ([timeline](timeline.md#any-track)). A video plays its own sound in its clip until it is separated
  ([timeline](timeline.md#own-sound)). Titles are pictures on a track; there is no title or caption track, because
  languages are already `locales/` over the same elements (a caption that must leave as a subtitle file can later be
  marked with a role, not a track). One element at a time per track.
- **One row per element** (the default, for a shot), as in After Effects: rows in draw order, the top row drawn on
  top; a row opens to its keyframed values with their keyframes. Rows are not packed together; a composition with too
  many rows is split with 预合成 (`nest_elements`).
- **Nesting goes both ways.** A composition element in a track composition is a shot of its own; a track composition
  nested in a shot is one element, one row. A double press opens it ([20](#only-compositions-open)).

**Times are always absolute.** Every element keeps its own `start` and `end` (and `track` in a track composition);
nothing in the document says "after the one before". An agent reads and writes one kind of time whatever the
composition, and two edits to different elements never rewrite each other ([document model](document-model.md#tracks)).

**Editing is operations.** Every gesture is an operation the CLI, MCP and the Studio share, so an agent does what a
person does with the same call:

| Gesture                                  | Operation                                                                                     |                          |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------ |
| Drag an edge                             | `edit_elements` (`start`/`end`; the head also moves `in`)                                     | exists                   |
| Drag an edge with ripple                 | `edit_elements { ripple }`                                                                    | new argument             |
| Move, or to another track                | `edit_elements` (`start`, `end`, `track`); stops at the clip it runs into, never covers it    | `track`, `overwrite` new |
| Slip (Alt-drag a video or a composition) | `edit_elements` (`in`)                                                                        | exists                   |
| Split at the playhead (B)                | `split_element { element, at }`: the second half's `in` moves on, keyframes divide at the cut | new                      |
| Delete / ripple delete                   | `delete_elements { ripple }`                                                                  | `ripple` new             |
| Move keyframes                           | `move_keyframes`                                                                              | new                      |
| Insert a shot and push the rest          | `insert_element { at, ripple }`                                                               | new                      |

`ripple` moves the tracks whose `sync` is on; sync, like a track's name, mute or output and lock, is the track's own,
in the document, so a person and an agent ripple the same tracks, and a track a person locked is one no agent edits. A code element or a component split in two needs a clock offset like `in` so its second half draws
what it drew before.

**The magnetic main track is a way of editing, not a kind of document.** A switch in the timeline's toolbar (and a
key) makes track 1 magnetic, as Final Cut's primary storyline: it takes only shots (composition, video, picture) end to end, and a trim,
delete or move on it is sent with `ripple`. What is written is still absolute times. Like hidden and shown alone
([4](#view-only-visibility)), the switch is kept per tab on this device and never reaches the document or an agent.

**On the frame.** The box around a picked element gains Figma's handles: drag to move, corners to scale, a knob to
rotate (Shift snaps 15°). A value with keyframes gets a keyframe at the playhead (`set_param { at }`), one without
moves where it rests (`set_props`), as After Effects does once a stopwatch is on; written when the hand lets go
([14](#held-values)). A keyed position shows its path.

**Frame cache.** Frames are cached by what they show (`core/frame-keyer.ts`), not where they sit (#929, #930; #952
stores each frame losslessly with no encode), so a ripple, a move or a reorder finds the frames it already has and
repaints only what changed. The timeline shows the same per-frame coverage as the play bar, under its ruler.

**Phases.**

1. The timeline: both layouts, the editing operations above, the magnetic main track and sync locks, handles on the frame.
2. Feedback from the timeline: a picked element, track, stretch, keyframe or cut becomes the note's subject (`layer`,
   `layers`, `track`, `t`/`to`, and new `keys` and `cut`), on the same selection toolbar; an agent asked about picked
   keyframes changes only those, and the timeline shows each changed keyframe before and after to keep or reject.
3. Effects: an effects panel beside the preview for the picked element or the whole composition, as nodes (as Caddis
   puts a graph per layer beside its timeline); the render pipeline comes with it.

**Why.** Premiere and Resolve's tracks are the editing model most people know, and one kind of track that holds
anything (as a composition does) is less to learn than picture and sound tracks.
Final Cut's magnetism is kept where it helps, reordering shots, without a second kind of time an agent must
understand. After Effects' rows stay for animation inside a shot, where draw order and keyframes matter more than
cuts. We compared one row per element everywhere (rows explode in a film), tracks everywhere (a shot's draw order and
keyframes get lost in lanes), CapCut's track per content type (text, stickers and effects are all pictures, so their
order becomes hard to control) and storing Final Cut's magnetic sequence in the document (an agent would need two time
models).

**Costs.** Studio UI the Studio did not have, against "the UI stays small": justified by trims and stretches a person
must judge by eye. A track composition and a shot lay out differently, so a person learns two layouts. Overwrite on
drop removes what it lands on (undoable). The timeline takes room from the preview on small screens, so it starts
closed.

**Names and old fields.** `track` already names, on a note and in `timeline_tracks`, every element showing the same
asset (or the same inline element id). That grouping is renamed first (a note's `track` becomes `asset`, read from the
old name by `migrate`; `timeline_tracks` becomes `asset_uses`), so `track` means only the timeline's row. `sequence: true`
and `attach` (`core/sequence.ts`) are migrated to absolute times: a track composition with track 1 for the parts in order
and the attached elements on the tracks above at the times compile already works out, and new documents
never write them; an agent that wants a shot pushed in uses `insert_element { ripple }` instead.

## 23. A tour an agent writes is played by the onboarding's own guide

<a id="tour"></a>
_Proposed 2026-12-18 (prototype)._

An agent can teach a person a part of the Studio they asked about by writing a [tour](../../GLOSSARY.md) on the spot: `show_in_studio { tour: { title, steps } }`, each step a control by its testID, its title and one or two sentences, and `do` point, press or type (`core/tour-rpc.ts`). It finds the controls with `studio_map` (`ops/registry/tour.ts`).

- **The guide we have, not Driver.js.** The Studio draws with nsh: native views on the desktop (AppKit, Win32, GTK) and HTML only on the web, so a DOM tour library such as Driver.js would only ever work in the web version, and would need a second set of selectors kept apart from the testIDs. The onboarding's guide (`studio/features/guide.tsx`) already does what such a library does, on every platform: it brings a panel to the front, dims the window round a control by its testID, scrolls it into view, shows a card and a stepper, and its pointer works the control through the control's own handlers (`ui/spot.ts`). A tour becomes one of its guides (`studio/features/agent-tour.ts`: one task per step), started with no card before it, never counted as the onboarding seen; what a step typed into a field is put back once the step is over.
- **The catalogue is read from the source, the map is written by hand, and lint keeps them together.** `scripts/guide-targets.ts` writes `ops/registry/guide-targets.json`: every literal or templated `testID` in the Studio's TSX (a template's run-time part is `*`), the words on the element (its own `label`, `title`, `placeholder` or `hint` key in `studio/locales/`, or the text it starts with), and its panel: the panels are what `registerPanel` names, and a control belongs to the one whose view reaches its file through the Studio's imports (not going on through another panel's view); a file several panels reach gives `panels`, none gives the window part it is in. Beside it, `studio/onboarding/features.yml` is the Studio's map in a person's words: what each panel is for, and each feature (what a person does, in English and Chinese, other words they might ask with) with the controls that do it. `pnpm lint` fails when the catalogue is stale, when a panel does not say what it is for, when a feature names a control the Studio no longer has, and when a control with words on it is in no feature: the controls that were in none when the map began are listed in `ops/registry/guide-undescribed.json`, which may only shrink. So a feature added to the Studio is described where an agent reads it. At run time a spot also knows its own panel (`InPanel`), which the guide prefers.
- **An agent answers questions about MOGA from the map.** `studio_map { q }` finds the features and controls that match a question in either language; the chat's own agent, an outside agent's MCP instructions and the prompt the Studio copies for one all say to answer from it and offer a tour. The empty conversation offers 了解 MOGA 能做什么, which puts that request in the composer for the person to send.
- **Checked before it is sent.** `show_in_studio` refuses a tour naming a control the catalogue does not have (with the close ones) and fills in each step's panel, so an agent learns of a wrong id in its call, not from a person watching a tour skip a step. A control that still does not show (a row this project lacks) is passed over as any guide's beat is.
- **Everywhere an agent reaches the Studio on the same computer.** An outside agent through `moga mcp` (the desktop app's server or `moga serve`, which watch `out/show.json`) and the desktop chat's agent have both operations; the web version's agent now has `show_in_studio` too (the tab's own event stream carries `out/show.json`). A cloud project open on trymoga.app with its agent on another computer, or through the remote MCP (`/mcp/projects`), has no way yet: `out/` is not synced. Carrying a show through the project's room, as presence is, is the next step.
- **Open.** `press` presses the real control, as the panels' guides do; a tour that presses what deletes or sends would do it. A person's own turn (`yours`: the guide waits for them to do it) is not offered to tours yet, since a tour cannot say what change proves it happened.

## 24. One Agent panel: the built-in agent's conversation with its feedback, or the feedback alone for an outside agent

<a id="agent-panel"></a>_Accepted 2026-12-19 (VeReach, in the project thread)._

The conversation and 批注 were two panels with two rail switches whose icons differed by the lines inside a square, and a
person working with an agent outside MOGA (Claude Code, Codex over MCP) still had a chat they could not use. Both are
the same thing, saying what to change to an agent, so they are one panel (`chat`, `studio/features/agent-pane.tsx`) whose
mode is which agent the person works with (`studio/features/agent-mode.ts`, kept on this computer):

- **Built-in agent**: the conversation, with 批注 beside it, switched in the panel's header (对话 | 批注 n). Its rail switch and header are 对话,
  a sparkle in a bubble (`chat-spark`).
- **Outside agent (MCP)**: 批注 alone, with a line over it saying whether one waits in `wait_feedback` now (a plug,
  green while one waits) or what is handed waits in its inbox. Its switch and header are 批注, a pin on a frame
  (`feedback-pin`), counting the open feedback.

The first card of the conversation (在 MOGA 里聊天 / 复制 MCP 提示词) sets the mode; after that it is switched only in the
panel header's agent menu (a sparkle or a plug). The first time an outside agent waits for feedback while the mode is
the built-in agent, the panel asks once whether to show 批注 alone; it never switches by itself.

批注 has words of its own at its foot (`studio/features/feedback-composer.tsx`): what is written there is kept as one note
for the batch, about what is picked, else what the preview shows at the playhead, as the toolbar's 批注 keeps it
(`keepNote` in `studio/features/feedback.ts`); @ names elements, compositions and 素材 as the toolbar's words do. Its send
key only keeps a note, never hands anything over: 批注 is said to the agent asynchronously, gathered first. Over them,
folded until opened, the notes kept and not handed yet, drawn as the rows of the list above (which leaves them out until
they are handed): each handed alone or deleted, and pressed, its words come back into the composer to be reworded in
place (`edit_held_note`, the person's alone: no agent has seen it, so nothing is rewritten under one). Beside them, the
one button that hands them to the mode's agent, with what is still typed kept first. A note's thread (replies, the agent's fixes) stays in its card, opened from its row.

A saved layout or rail that had the 批注 panel keeps the Agent panel where it was (`RETIRED` in `studio/panels.tsx`); a
rail that kept 批注 and took the conversation off starts in the outside agent's mode.

Enforced by: `studio/test/feedback-panel.test.tsx`, `feedback-panel-settle.test.tsx` and `feedback-settle.test.tsx`
(through `openFeedback` in `studio/test/place.ts`), `studio/test/hand-feedback.test.tsx` (the batch sent to the
conversation), `studio/test/feedback-composer.test.tsx` (kept, folded, reworded, sent alone, deleted, handed with what is
typed), `test/wait-feedback.test.ts` (a held note reworded, a handed one not).
