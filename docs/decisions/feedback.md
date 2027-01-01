# Feedback

How feedback is tied to what it is about and to time, how it lives through edits, and how the Studio shows it. The
inbox, threads and handing a batch to an agent stay as [studio §17](studio.md#feedback-batch) and `ops/inbox.ts`
decide; picking stays as [studio §5](studio.md#selection-model). Terms are in [GLOSSARY.md](../../GLOSSARY.md).

_Proposed 2026-12-13. Settled with the requester in the project thread, against the
[prototype](https://claude.ai/artifact/CtCcy4RpHeeiVh7s1UHqie) (variant D). Element and keyframe identity was agreed with
the TSX format (`docs/decisions/tsx-format.md#ids` on `feature/wgpu`)._

## 1. Feedback hangs on time; its targets say what it is about

<a id="time-and-targets"></a>

Every piece of feedback has a moment or a stretch on its composition's clock, and none or several **targets**:

| Target            | Stored as                                              | What it means                                            |
| ----------------- | ------------------------------------------------------ | -------------------------------------------------------- |
| An element        | `{ element: "launch/hero" }`                           | that element (a nested composition: all of it)           |
| A node of a layer | `{ node: "launch/badge/ring" }`                        | one node inside a layer's graph                          |
| Keyframes         | `{ keys: "launch/hero", value: "size", at: [1.2, 2] }` | those keyframes of one value, on the element's own clock |
| A region          | `{ region: { x, y, w, h } }`                           | a part of the frame, in composition pixels               |

One piece of feedback may have targets of every kind at once (the title and the card's scale keys: "they should land
together"). It replaces the record's `layer`, `layers`, `track` and `region` with one list.

Why: whatever is picked, an element, a clip, keyframes, a stretch of the ruler, has a time, and a person reviewing a
film thinks along it. Feedback pinned to a layer or beside a keyframe moves and vanishes as they are edited, and a pin
on the frame cannot say a stretch. Rejected: pins on the frame (variants A, B), a lane of its own in the timeline
(variant C): neither shows one comment about several things over a stretch. They were rejected as the way to read
feedback; since 2026-12-31 a comment also shows on the frame at its own moment ([§10](#feedback-bar)).

## 2. Targets are named by path; nothing gets a hidden id

<a id="target-paths"></a>

An element is named by its path of ids from the composition (`launch/hero`), a node down to its node
(`launch/badge/ring`: a node's id is unique only in its layer), keyframes by their element's path, the value and the
`at` of each. Neither elements nor keyframes get an id the file does not already have.

Why: the ids of a TSX file are names people and agents write. A hidden `uid` on every element or keyframe would be
noise in every file an agent writes, and an agent copying an element would copy its uid. The TSX format keeps the same
rule. Cost: a rename or a move has to carry the feedback with it ([§4](#carried-by-edits)), and an edit made as text
outside MOGA cannot.

## 3. The time follows the target it was said about

<a id="time-follows"></a>

A piece of feedback names one of its targets as its anchor (`time.from`, the first by default):

- **Keyframes:** the time is the stretch from the first to the last of them, wherever they are now.
- **An element or a node:** the time is the element's start plus the `offset` it was said at (and a `length`, for a stretch).
- **No target, or only a region:** the time is a fixed moment or stretch on the composition's clock (`clock`).

The time is worked out each time it is shown and is not stored, apart from the last one worked out (`last`), which is
kept for when the anchor is gone. With the anchor gone, the time stays at `last` even if other targets are still there,
so the feedback never jumps to another target's time.

Why: moving a nested composition, a clip or its keyframes moves the feedback about it with no rewrite. Feedback about
"seconds 3 to 4 of the film" stays on those seconds.

## 4. Edits that rename or move carry the feedback in the same change

<a id="carried-by-edits"></a>

An operation that renames an element or a node, or moves keyframes, rewrites the targets that name them in the same
change, from the mapping it already has (`keepNotes(notes, { renamed, moved })`, the shape of `keepPlaces` in
`core/node-places.ts`). Undo takes both back together. An edit made as text outside MOGA carries nothing: targets it
renamed or moved are gone ([§5](#gone-and-lapsed)), and keyframes no longer at their `at` fall back to the value
(`{ keys, value }` with no `at`) at the last time.

Why: the operation knows the old and the new names; working them out again from a diff of the text guesses.

Enforced by (§4, §13): `carryFeedback` in `core/feedback-carry.ts` says what each edit does to a target; every
operation on a composition runs through `carried` in `ops/feedback-carry.ts`, which writes it when the change is made.
Feedback is outside the history, so what each change rewrote is kept in `history/feedback-carry.jsonl`, and undo and
redo put it back and forth from there. `test/feedback-carry.test.ts`. For now an edit inside a nested composition carries only the feedback whose home is
that composition.

## 5. Nothing deletes feedback; with every target gone it lapses

<a id="gone-and-lapsed"></a>

A target whose element, node or keyframes are no longer there is **gone**: it keeps its name and is shown struck
through, and it comes back by itself when an undo or a later edit brings the thing back. Open feedback whose every
target (other than a region) is gone has **lapsed**: it is hidden from the feedback bar and the frame, listed under 已失效
in the panel, resolved there with one press, and still read by agents, marked lapsed. Lapsed is worked out, never
stored.

Why: deleting it on a delete would lose it on an undo, and the history of what a person asked for teaches the agent.
Leaving lapsed feedback in view would fill the bar with comments about things that no longer exist.

## 6. A rebuilt element of the same kind is the same target

<a id="rebuilt"></a>

When an element is removed and an element with the same path is added again (an agent writing it anew), a target
naming that path is back if the new element is of the same kind (`Text` and `Text`), marked **rebuilt** on its card
(这个元素在批注之后重建过) until a person opens it; of another kind (`Text` then `Video`) it stays gone. Keyframes on a
rebuilt element that are not at their `at` fall back to the value ([§4](#carried-by-edits)).

Why: agents rewrite elements whole and keep their ids, and the feedback that asked for the rewrite still applies to
the result. Treating every rebuild as another element (as the room's `$born` does for sync) would drop the feedback
exactly when the agent acts on it, and would need an identity the file does not have. The kind check stops the common
wrong match (a card's name reused for a video). Cost: a name reused for an unrelated element of the same kind takes
the old feedback; the rebuilt mark says so.

Enforced by (§3, §5, §6): `placeFeedback` in `core/feedback-place.ts`, `test/feedback-place.test.ts`, and
`pnpm verify:feedback` (`formal/feedback/Feedback.tla`: any order of delete, add, rename and undo leaves the feedback
on the element it was said about while that is there, on another only when marked rebuilt, never on another kind; each
switch off breaks the rule it guards).

## 7. Resolved feedback is hidden, never deleted

<a id="resolved-hidden"></a>

Resolving hides feedback from the bar, the frame and the timeline and lists it under 已解决; it stays in the library
with its thread, and agents still read it (`status: resolved`). Opening it again shows it again. A thread holds the
turns of people and agents (`NoteReply`, each by `Who`), as today.

Enforced by (F9): `Settle` in `studio/features/feedback-panel.tsx` (each row's one press: resolve what is open or
lapsed, open again what is resolved, `set_note_status`); the rebuilt mark goes when a person opens the card
(`openSaid` in `studio/features/said-menu.ts` calls `seen_rebuilt`, which `ops/registry/notes.ts` runs only on targets
that are there again; the card keeps showing it until it closes, `rebuiltShown` in `studio/features/said-targets.tsx`).
`studio/test/feedback-panel-settle.test.tsx`, `test/feedback-carry.test.ts`.

## 8. Feedback is stored beside the source, never in it

<a id="stored-apart"></a>

Feedback stays a library record (`library/examples/<id>.json`), keyed by composition, and is never written into a
composition's TSX or JSON. The room never stores `$born` in it.

Why: an edit of the source outside MOGA can only make feedback lapse, never break the file, and an agent editing the
source does not churn the feedback.

## 9. A pick shows a small toolbar; writing feedback is one of its buttons

<a id="pick-toolbar"></a>

A pick (elements on the frame or the timeline, clips, keyframes, a stretch of time) shows a small floating toolbar with
the actions of that pick (调整, hide, crop; for keyframes the ease, 曲线, copy and delete; for a stretch alone, loop) and
then 批注 (C) and 引用 (⇧C). Nothing else opens on a pick.

- **A node** (_added 2026-12-19_, VeReach). A node pressed in the graph view is a pick too: the same toolbar shows
  under the hand with 批注 and 引用 only (hide, focus, crop and 调整 are its layer's), and the words say what they are
  about as `layer › node` in the node's icon and colour. What is sent is `add_note { element, node }`, kept as the
  layer's element target, whose time the note follows, then a node target (`<composition>/<layer>/<node>`), gone once
  the node is deleted. One mechanism with the frame and the timeline, never a panel of its own.
  Enforced by: `studio/features/node-pick.ts` (the TSX pick followed into the selection), `add_note`'s `node`,
  `core/tsx-world.ts` `node`; `test/feedback-targets.test.ts`, `studio/test/graph-node-note.test.tsx`.
- **Only this step** (_added 2026-12-19_, VeReach). A node's toolbar also has 只看这一步: the preview shows its layer
  up to that node and leaves every other layer out, two holds at once (the layer alone, and it only up to the step).
  The look holds while the graph shows that layer, whatever node of it is picked or let go with Esc, and lets go by
  itself once the graph turns to another layer, is hidden or closed, or another file comes in front: the graph is
  where a look is made, and one kept out of its sight would leave the preview missing layers with no reason on screen.
  While it holds, the graph's header and the preview's header name it (只看 title › shadow), the preview's chip saying
  on hover what it holds back, each with × to see the whole picture again; the boxes its picture does not use are
  dimmed, and the button on the node looked at turns it off. A layer soloed by hand is the person's own choice and
  gets no such chip. A node before Draw is drawn alone; Draw or an effect is what Output shows, with the effects after it left out. Nothing is written: the step is held over the
  file as written, as a held control mapping is, and a value tuned meanwhile keeps it. Particles have no picture of
  their own and are not shown alone.
  Enforced by: `core/node-edits.ts` `lookAt` and `lookShown`, `ops/engine-preview.ts` `lookOnly` (`$look`),
  `studio/features/held-mapping.ts` `lookingAt`, `studio/features/graph-look.tsx`; `test/node-edits.test.ts`,
  `test/engine-tune.test.ts`, `studio/test/graph-node-look.test.tsx`.
- **Where it sits** (_changed 2026-12-16_, #1653). Picked on the frame, it sits under the picked box (over it when there
  is no room below), never where the pointer let go, so it never covers a handle; it follows the box as the stage draws
  it, and hides while the box is moved, scaled or turned, coming back when the hand lets go. Picked anywhere else (the
  timeline, a keyframe row, the range bar), it sits under where the hand let go (over it when there is no room).
- **Keyframes** carry their ease, 曲线, copy and delete on this toolbar; there is no second toolbar over the lanes.
- **The words** (批注) open right by what they are about on the frame, a circled region or what is picked there: under
  it, else over it, else at its right or left, never over it, until the person moves them (_changed 2026-12-31_, #3226).
  They stay by where it was picked while the film moves on. About the whole frame, or with no side free, they open
  beside the frame (at its right, else under it, else at its left, over the panels there). Before, they always opened
  beside the frame, which with no room at its right was at its left, across the window from what had been circled;
  agents playing newcomers lost sight of them. Cost: they cover a part of the frame near what they are about.

- 批注 opens a small composer by the pick; sending keeps the feedback with the pick as its targets (held for the batch,
  [studio §17](studio.md#feedback-batch)).
- 引用 puts the same targets in the chat's composer as a quote, so a quote and feedback point at things the same way.
- C with nothing picked is about the frame at the playhead, as 批注 is today ([studio §7](studio.md#comment-previewed)).

The selection toolbar's card rows ([studio §5](studio.md#selection-model)) no longer open on a pick.

Why: a pick now moves things (the transform box, the motion path, dragging clips and keys), so opening a writing panel
on every pick got in the way of editing.

Enforced by: `PickToolbar` in `studio/features/pick-toolbar.tsx` (placed by the picked box on the frame,
`pickedOnFrame`, else where the hand let go when the pick changed, so a press on the toolbar itself never moves it;
hidden while `transforming`); the keyframes' actions are `KeyActions` in `studio/features/timeline-keys.tsx`; the
words (`studio/features/selection-toolbar.tsx`) show only once 批注 or C opens them; Esc closes the words and keeps the
pick. `studio/test/pick-toolbar.test.tsx`; other Studio tests open the words with `openWords` (`studio/test/words.ts`).
The words open by the pick or beside the frame until the person moves them (`byPick`, `besideFrame` in
`studio/features/toolbar-place.ts`, `test/toolbar-place.test.ts`); keyframes picked when they open are kept
as their targets (`add_note { keys }`, a keys target first so the time follows them).
`studio/test/key-note.test.tsx`, and `add_note` with keys in `test/feedback-carry.test.ts`.

### Picking on the frame

<a id="picking-on-the-frame"></a>

Where elements overlap, a click on the frame picks as After Effects and Figma do (#1649):

- **A click** lands on the topmost thing drawn under the pointer that a person can see there: a shape by its outline,
  a shape with no fill by its stroke, text and pictures by their box; what a mask draws, what is hidden or left out by
  solo, what is locked (itself, or by a locked group or track holding it) and what is fully transparent are not under
  it. A thing drawn below 25% opacity there (a grain, a grading veil
  over the whole frame) is a veil: the click passes it for what is clearer beneath, and lands on it only when nothing
  else is there.
- **Groups**: the click picks the outermost element holding what it landed on (a group whole). While something inside
  a group is picked, a click inside what is picked keeps it, and a click on something beside it in a group holding
  both picks at that level, as Figma keeps a selection's level. A **double click** goes one level in; on an element
  holding nothing there it opens it, as before. **Ctrl/⌘-click** picks the element drawn there directly (deep select);
  Shift adds and takes out as anywhere else.
- **Text is edited where it is drawn**, as in After Effects (Vain, #1720): a double click whose element (the one it
  picked or went into) is a `<Text>`, a layer whose text node drew there, or a placed component whose text comes from
  a string input opens a field beside the text's box with its words. Each key is tuned on the stage, so the frame shows
  the engine's own typesetting while typing; ⌘/Ctrl+Enter or a press elsewhere writes it once, as the tab column's field
  does (a keyframed text sets the keyframe at the playhead), and Escape lets it go. A text worked out by an expression,
  or written inside a component rather than by its input, is not edited there: the field says where to change it
  (`core/tsx-text.ts`, `studio/features/text-edit.tsx`). The field sits beside the box rather than over it, so a turned,
  scaled or per-unit animated text is always seen as the engine draws it.
- **Nested compositions** are picked whole, as After Effects picks a precomp: nothing a composition placed in the one
  shown draws is picked on its frame, by a click, Ctrl/⌘ or 选择图层; the element placing it stands for it, and a
  double click on it opens it in its own tab. That is what nesting is for (Vain, #1668). The engine marks what is
  inside one (`Under.nested`, from the compiler's `Comp::nested`), and a TSX timeline names the composition on its
  track (`ops/registry/tsx-read.ts`).
- **Right-click → 选择图层** lists everything stacked under the pointer, top first (what drew each thing, then the
  groups holding them), each with its icon; a row picks it. Hide (H) is offered for any element picked on the frame,
  the timeline's tracks or not, so a veil can be hidden and clicked through.

- **Preview selection uses the theme colour** (#2314). A moving marquee briefly tints its area and outlines
  the elements it touches. On release, the picked elements keep their transform box, with a handle above it for
  rotation. The region stays available to quote. An empty region, a region being annotated or covering a stretch,
  and a part circled on a picture keep a thin edge without a tint so the person can judge the colours. The lasso uses the same edge.
  The screenshot kept with a note and the frame shown to an agent still use the red annotation edge
  (`core/labels.ts` `ANNOTATION`, #1800).

- **A region circled on a code layer is about that code layer** (#3221). A page is one element however much it draws,
  and a drag on a page that fills the frame begins on it, so the marquee leaves it alone as it does a background, and the
  words went out with four numbers and no element. When a region picks nothing, the code layers it lies on are said with
  it (`Selection.codeLayers`): the note, the quote and the mark name them as they name a picked element, and the words' card shows each. They are not
  picked, so no transform box takes the next drag and a second circle on the same page works. What the page draws there is
  asked of the page and goes with the words as `inPage` (#3247). The pointer over a page outlines the part under it and a
  click picks that part, as for any element (#3256, [html-pages](html-pages.md#picking-what-a-page-draws)).

  Enforced by: `regionOf` in `runtime/region.ts` (`test/region.test.ts`), which both stages answer a region with.

- **A press on the frame is for a comment or for drawing, one at a time** (#3199). Opening 批注 puts the preview's tool
  back to Select, so a click says which element and a drag which area; choosing the shape or pen tool closes 批注's
  box, its words kept in the draft. Newcomers took the square in the preview's header for "circle this area" and drew a
  rectangle into the film, so its tip says it draws into the film and 批注's box says that a box can be dragged
  (`studio/features/start-words.ts`, `selectTool` in `studio/features/camera-tool.tsx`,
  `studio/test/comment-tool.test.tsx`).

The Alt-click cycle is gone. Pointing at a row of 选择图层 does not yet outline it on the frame: the desktop's own menu
reports no highlighted row (an NSH feature to ask for upstream).

Enforced by: the engine's `hit` (`engine/format/src/boxes.rs`: every thing under the point, front to back, the
elements holding each, innermost first, and its opacity there; `PreviewBox.within`), `core/pick-under.ts` (`landed`,
`clicked`, `entered`, `stacked`, `pickAnswer`), the engine stages' `pick` (`studio/features/native-stage.tsx`,
`runtime/engine-stage.ts`), the canvas in `studio/features/preview.tsx` and `studio/features/preview-menu.ts`.
`test/pick-under.test.ts`, and the `boxes` tests in `engine/format`. The DOM stage keeps its own pick (its topmost
element, a frame-covering one last: `core/near.ts` `groundsLast`) until it is removed.

## 10. The feedback bar, its cards and the panel

<a id="feedback-bar"></a>

- **The feedback bar** is the comment row above the play bar: each piece of feedback a dot (a moment) or a bar (a
  stretch) in its author's colour, at its worked-out time, all on one row like the keyframe row: bars may overlap, and icons too
  close to tell apart gather into a chip with their count, which parts as the play bar's window narrows. Lapsed and
  resolved feedback is not on it.
- **Pointing at one** lights every target at once: its region on the frame, else its elements there (an element named
  with a region can cover the whole frame, as a web page does, and would hide what was circled), its clips and keyframes
  on the timeline, and its stretch on the ruler, each by a deeper fill, never an outline.
- **Pressing one** moves the playhead to it and opens its card above it: the time and one chip per target (a gone one
  struck through, a rebuilt one marked), the thread, a reply field, resolve and 引用. A press on a chip picks that
  target.
- **The panel** (反馈's 批注 side, [§15](#feedback-panel)) lists the feedback in time order, filtered by 未解决 / 已解决 /
  已失效 / 全部, by author, and by "about the pick" (feedback with a target in the pick, or whose time meets a picked
  stretch). While it shows, a piece opens there instead of in a card over the frame.
- **On the frame** (_added 2026-12-31_, #3226), with the film paused at the moment of open feedback or inside its
  stretch, an icon in its author's colour sits by the upper right corner of what it is about: its circled region, whose
  edge is drawn too, else its elements where they are drawn now, else the frame. It is pointed at and pressed as its
  icon on the bar is. While the film plays none shows, and what is settled is gone from the frame as from the bar.
  Why: a comment just kept left no sign where it was made, so agents playing newcomers did not know it was there, and
  back at its moment nothing said which part it was about. The bar stays the way to read feedback over time.
- Rows and keyframes carry at most a count of the open feedback about them, never a pin.

Enforced by (F6): `Ticks` in `studio/features/playbar-ticks.tsx` (one row; `clusters` in
`studio/features/said-clusters.ts` gathers icons that would overlap into a chip with their count, which opens their
list, and parts as the window narrows, `test/said-clusters.test.ts`; a comment in its author's colour, `labelOf`, a mark in its
verdict's), `studio/features/said.ts` (the worked-out time, lapsed left out), `studio/features/feedback-lit.tsx` (what
is lit: the frame's fill over elements and regions, the clips not lit dimmed, the keyframes in the primary colour, the moment or stretch on the
ruler) and `studio/features/said-targets.tsx` (the card's chips). `studio/test/feedback-lit.test.tsx`,
`studio/test/playbar-ticks.test.tsx`. On the frame: `studio/features/notes-on-stage.tsx`, what shows at the playhead
`said-now.ts`, where the icons sit `said-spots.ts` (`test/toolbar-place.test.ts`); `studio/test/note-on-frame.test.tsx`.

Enforced by (F7): 反馈's 批注 side, `studio/features/feedback-panel.tsx` (author chips once two people or agents have
spoken; a row lights its targets and opens the piece in the panel), its rules in
`studio/features/feedback-filter.ts` (`test/feedback-filter.test.ts`), and `studio/test/feedback-panel.test.tsx`. A
good or bad mark is listed with its note's worked-out targets, so a mark whose element is gone lapses as a comment does.

## 11. Agents read and write the same targets

<a id="agent-targets"></a>

`add_note` takes `targets` and `time` as above (the old `element`, `elements`, `track` and `region` arguments still read
and become targets); what lists feedback answers each target with its path, whether it is gone, lapsed or rebuilt, and
the worked-out time; the prompt shows keyframes as `<keys element="…" value="…" at="…">`. An agent replies in the
thread and resolves as a person does.

Enforced by (F8): `add_note` `targets` and `time` (`core/note-rpc.ts`; `checkShape` in `core/feedback-targets.ts` refuses
a target naming nothing, a path outside the composition, or a time.from that is not an element or keys target);
`keysTags` gives each note's and quoted moment's keyframes to the agent; 引用 and ⇧C quote the picked keyframes
(`quoteSelection` in `studio/features/said-moment.ts`). `test/feedback-carry.test.ts`, `test/chat.test.ts`,
`studio/test/key-note.test.tsx`.

<a id="agent-tsx-cite"></a>

In a composition written in TSX, the prompt cites what was pointed at the way a code tool cites a selection: the file
and the lines that write each picked element (`compositions/teaser.tsx#L47-57`), with what the source does not say
(its time on the film's clock, the part of it inside the picked range, its own time). Only picked elements bring their
lines; the others on screen are listed one line each (name, tag, label, lines, time), folded to id and label when many.
The composition's source itself comes once per conversation: in full when the first message points at nothing (the
agent will build or edit from it), as its header alone when the first message points at something (the agent reads
more on demand); later turns get only what changed since the agent's last turn, so the prompt prefix stays cached.

A code layer is cited with the page that draws it (`page="pages/globe.html"`, `where.elements[].page` in `inbox` and
`list_notes`), since that file, not the element's lines, holds what the person sees (#3221). What the page draws under
the region follows it as `<in-page>`, a part a line (#3247).

Enforced by: `ops/tsx-where.ts`, `agent/tsx-pointed.ts`, `agent/composition-index.ts` (`indexFor`), the conversation's
`seen` index in `agent/chat.ts`. `test/note-where.test.ts`, `test/chat.test.ts`; measured with
`scripts/agent-pointed-ab.ts` and `scripts/agent-context-ab.ts` (issue #1749).

<a id="agent-nodes"></a>

A note or a quote about a node of a layer's graph names the node beside the layer (`nodes="title/title-shadow"`), and
the layer's cited block says which of its lines write it (`nodes="title-shadow (line 25)"`), so the agent edits that
node and not the layer around it (_added 2026-12-19_, VeReach). Nodes picked together in the graph go into one note
or quote. A graph is not on the clock, so a node pick has no time of its own: its note or quote is at the playhead
wherever it is then, or over the stretch I and O (or the words' ends) give it, and the node stays picked through them. Over a stretch, the keyframes of those nodes inside it follow the layer's block, in the layer's time
(`<keys node="title-shadow" value="opacity" at="1.5"/>`), since a node's values change over time as a layer's do. A
picked layer's own nodes are in its lines already and are not listed again among the others on screen.

<a id="agent-words-complete"></a>

Whatever a person can point at reaches the agent: every field `add_note`, a quote or an @-mention takes is either said
in the words the agent reads, brief and in full, or named with what carries it instead, and the chips show the same
words on hover (prompt_preview). A field added without either fails the check (_added 2026-12-19_, VeReach).

Enforced by: `nodePaths` and `nodesAttr` in `core/feedback-targets.ts`, `tsxPointed` in `agent/tsx-pointed.ts`,
`quoteSelection` in `studio/features/said-moment.ts`; `test/pointing-words.test.ts`, `test/chat-tsx.test.ts`.

<a id="attached-pictures"></a>

A picture added to a message or a note is there to be looked at, so it is kept small (_added 2026-12-23_, #1787): a PNG,
BMP or TIFF becomes WebP, with every pixel of a screen or a drawing and at quality 90 for a photo, told apart by how
many bits a pixel patches of it take losslessly. Its colour profile goes along. What WebP cannot hold and the kinds that
are small already stay as they came, and so do a picture past an 8K screen's pixels, one the memory pool has no room for
at that moment (docs/decisions/resources.md), and anything imported for use in a video. Enforced by: `import_file`'s
`attached` and `ops/attached-picture.ts`; `test/attached-picture.test.ts`.

<a id="quote-chips"></a>

A quoted moment is a group of chips over the words of the composer, one for each thing it is about: when, each element
(four, then +N), the circled region, and each value's keyframes. Taking one out takes exactly it out of what is sent;
taking the time out takes the group. The last element has no ✕, since a moment with none named means everything on
screen. Resting on a chip, or pressing it, says it in a line and shows the agent's own words for that part, cut from the
text the message carries, never written again (`agent/quote-parts.ts`). A fixed chip shows what every message carries
by itself. The words card on a pick shows the region and the keyframes the same way; its time and elements have their
own controls there. A note opened in 反馈 already lists its targets, read only (_added 2026-12-23_, #1722).

Enforced by: `studio/features/quote-parts.ts`, `studio/features/quote-group.tsx`; `test/quote-parts.test.ts` takes parts
out at random and reads each time what would be sent.

## 12. Every piece of feedback belongs to one composition, on that composition's own clock

<a id="home-composition"></a>
_Proposed 2026-12-13._

The composition a piece of feedback was said in is its **home**. Its paths start there (`launch/hero` is `hero` in
`launch`), and its clock time (`clock`) and an element's `offset` are seconds on the home's own clock and the element's
own clock, never on the clock of a film it is nested in. Feedback said while a nested composition is open (`intro`'s
tab) is at home in `intro`. Shown in a composition that nests its home, it is placed through each placement of the home,
as an element of the home is: moving or trimming `intro` inside `launch` moves it with `intro`, and with `intro` placed
twice it shows twice.

- **The home is deleted:** the feedback lapses, whatever its targets ([§5](#gone-and-lapsed)); an undo brings it back.
- **The home is renamed:** the rename carries it ([§4](#carried-by-edits)).
- **The home gets shorter,** or a placement of it is trimmed: the feedback keeps its time. Past the home's end, it sits
  at the end of the feedback bar and its card says 超出合成时长; outside what a placement shows, the parent's bar leaves
  it out and the panel lists it with 在 intro 未显示的部分. Neither lapses it.

An element's `offset` is on the element's own clock (its time from the start of what it plays, `t − start + in`), so
trimming its head keeps the feedback on the same frame of the picture, and slipping it moves the feedback with the
picture.

Why: compositions are defined on their own ([document model](document-model.md#independent-compositions)) and nested
by placement, so the composition is the one stable frame of reference a piece of feedback can hang on; the film's clock
changes with every move of what it nests.

## 13. What each edit does to feedback

<a id="edits-and-feedback"></a>
_Proposed 2026-12-13._

Every action of the timeline ([timeline §4](timeline.md#actions)) and the edits around it, with what happens to the
feedback about what it touches. "Follows" means the time is worked out again from the target ([§3](#time-follows)) and
nothing is written; "carried" means the operation rewrites the targets in its own change ([§4](#carried-by-edits)).

| Edit                                                                       | What happens to the feedback                                                                                                                                                                       |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `add_elements`, `paste_elements`, duplicate                                | none; copies are new things and get no feedback. An element added under a path that was removed is rebuilt ([§6](#rebuilt))                                                                        |
| `move_elements` (also to another track or row)                             | follows the element and its keyframes                                                                                                                                                              |
| `trim_elements` head or tail                                               | element targets stay on the same frame of the picture (own clock); keyframe `at` rewritten where the head moved them (carried); past the trimmed edge it is listed as outside the clip, not lapsed |
| `slip_elements`                                                            | follows the picture: the feedback moves with what it was said about                                                                                                                                |
| `split_element`                                                            | carried: a target on the element goes to the part its time falls in (`hero` or `hero-2`); a stretch over the cut targets both; keyframes go with the side they land on                             |
| `delete_elements`, `delete_track`                                          | those targets are gone; with every target gone it lapses ([§5](#gone-and-lapsed))                                                                                                                  |
| `delete_elements { ripple }`                                               | gone for the deleted ones; feedback on the later elements follows them; feedback on the clock alone stays on its seconds                                                                           |
| `edit_elements { name }` (rename)                                          | carried: paths rewritten                                                                                                                                                                           |
| `nest_elements` (预合成)                                                   | carried: `launch/hero` becomes `launch/intro/hero`, the home stays `launch`                                                                                                                        |
| `group_elements`, `ungroup_elements`, `set_group`                          | none: a group is a folder in the Studio and no part of a path                                                                                                                                      |
| `set_track`, `set_layers` (off, solo, lock, mute, label), `separate_audio` | none; feedback on a video stays on the video, not its new sound                                                                                                                                    |
| `set_param`, `transform_elements`, `ease_keyframes`, `paste_keyframes`     | none: changing a value is usually the fix, and the feedback stays for the person to judge it                                                                                                       |
| `move_keyframes`                                                           | carried: `at` rewritten                                                                                                                                                                            |
| `delete_keyframes`                                                         | those keyframes are gone; a keys target with none left falls back to its value                                                                                                                     |
| The home composition renamed, deleted, shortened                           | [§12](#home-composition)                                                                                                                                                                           |
| `undo`, `redo`                                                             | the feedback's rewrite is part of the change, so it goes back and forth with it                                                                                                                    |
| An edit of the source outside MOGA                                         | nothing carried: renamed or removed things are gone, moved keyframes fall back to their value                                                                                                      |

## 14. Closing a discussion and tagging feedback

Keep the two existing status values so older readers still hide closed feedback. A person closes with
`set_note_status { status: "resolved", reason: "resolved" | "not_planned" }`. Older closures mean resolved.
An agent reporting a fix still awaits the person's review. Only resolving accepts a waiting fix. Not planned ends
the discussion without judging the fix. Reopening with `status: "open"` clears the current reason and preserves
the discussion, including earlier reasons and accepted changes.

Feedback tags belong to the feedback record, alongside its targets and version. They keep their original spelling,
internal spaces and symbols. Editing tags never takes a turn in the discussion or changes a verdict, a version
choice or Taste. The project's feedback tags are the distinct tags on feedback the reader can see, including closed
discussions and library items. Removing the last occurrence removes the suggestion. A separate index would have
to follow undo, visibility and sync. `list_feedback_tags` uses the same reader rules as `list_notes`.

The Studio keeps personal favorites on the device, separate from the project. Only a person can star a tag.
The old per-project shortcuts included automatically saved words, so they stay local to that project. Its hidden
defaults stay hidden until explicitly restored. Removing a favorite never edits feedback. An agent can suggest
wording in its own message. Ordinary CLI messages keep their agent attribution. The documented CLI
`add-note --verdict` and `tag_note` are personal actions. MCP and chat callers cannot take them. Favorites stay
private to the Studio.

## 15. 反馈: one panel for 批注 and 对话

<a id="feedback-panel"></a>

批注 and the conversation do one job, telling the agent what to change, so they share one panel and one rail switch:
反馈 (Feedback), its icon a speech bubble with lines (`message-square-text`), the sign of review comments in the tools
people already know. It is not named 对话, since an agent outside MOGA has no conversation here, and not by a bot or ✨,
which say who works rather than what the person does here.

- The header holds the two sides as icons, their names in tooltips, and the agent the person works with as one more
  icon whose menu says what each choice means. No words sit in the header.
- 批注 is the more exact feedback: a piece names what it is about and when. A row, folded, says its words, when and
  what about, with its tags and the people in its thread (their pictures overlapping) at its foot and the split button
  that settles it. Pressed, it unfolds in place, one at a time: its latest three replies, the verdict on a fix, a field
  to answer and a press to the next piece, so most feedback is answered without leaving the list
  ([below](#thread-people)). Its whole thread opens as a page of its own: the panel shows the piece as a
  thread, as a group chat's thread reads: a line saying what it is about under a back button, then its messages, the
  piece itself first (who said it, its words and pictures, one chip per target: a press moves the playhead to it and
  picks it; a gone one is struck through and goes nowhere; its tags) and every reply after it, from people and agents.
  The messages are nsh's virtualized list: it opens at the latest, at the bottom, with the last ten made, and more
  come as it is scrolled to the top. What the person does with it (the verdict on a fix, 暂不处理, 标为已解决) sits
  above the field at the panel's foot; a settled piece has no field, only 重新打开, until it is opened again.
  标为已解决 and 暂不处理 are one M3 split button of icons, the same in a folded row and on the thread; more ways to
  close a piece would go to a ⋯ menu on its second half.
- The batch ([studio §17](studio.md#feedback-batch)) sits at 批注's foot, closed to one line while a piece is open.
- Above it, a field takes a note with nothing picked: about what the tab shows at the playhead, naming what it is about
  by @, a skill by / and a look by a reference picture, as the selection toolbar's words do
  ([below](#note-skill)). It waits in the batch like any note.
- A note still kept is reworded from the batch: its pencil puts its words back in that field, which says so over them
  and saves them in place (`edit_held_note`, the person's alone: no agent has seen the note). A note handed or deleted
  from the batch leaves the field empty again; a handed note keeps its words and is followed up instead.
- The header's controls look and act as the preview header's: small icon buttons, standard while off and tonal while on
  or open; the agent mode is a menu under its button, each choice with a line on what it means.
- The rail's figure counts what waits for the person: open feedback, fixes waiting for their look among it.

<a id="agent-mode"></a>

**The agent mode.** A person works with the built-in agent (批注 and 对话; the conversation shows first, as a person
working with it mostly talks) or with an agent outside MOGA over MCP or the CLI (批注 alone, its batch handed to the
agent waiting in `wait_feedback`). The first run asks, and the header's menu changes it at any time. It is the person's
own way of working, so it is kept per person and per project, never in the project: two people on one cloud project
each keep theirs, and every piece of feedback still says who handed it and to which agent. The first time an agent outside MOGA
waits in `wait_feedback` while the person works with the built-in agent, the panel asks once on this device whether to
show 批注 alone (`moga.mcp-switch-asked`); it never switches without asking. A link says who sent the person: `link` marks
the address an agent outside MOGA hands over (`by=agent`, `core/place-link.ts`), and what is opened from it, a page or a
project in the desktop app, has 批注 alone until the person chooses otherwise there. _Changed 2027-01-01: the link goes over
the choice kept on the device, and keeps nothing itself._ A person who works with the built-in agent in one project and an
outside one in another got the built-in agent's chat from the outside one's link. Any other page starts with the kept
choice, and at first the built-in one. What else such a page leaves out: [a page for looking](studio.md#review-page).
That address holds the key of this computer's serve, which does not change, so an agent answering in one of MOGA's own
conversations never gets it: what it says is kept in the project and synced to others.

The panel keeps the conversation's id (`chat`), so layouts, the rail's order and what a person took off the rail carry
over. 批注's own place in a saved layout goes, as any retired panel's does; nothing else of the old panel is read
(1.0 keeps compatibility only in the project and user-data migration).

Enforced by: `studio/features/feedback-hub.tsx` (the panel, its header), `Detail` in `studio/features/feedback-panel.tsx` (a piece as a thread), `NoteActions` in `studio/features/note-detail.tsx`, `studio/features/hub-view.ts` (the side
last turned to; quoting into the composer brings the conversation forward), `agentMode` in `studio/features/agent-mode.ts`,
`hubShown` and `switchAsked` in `studio/features/agent-access.tsx` (the choice per person and project, and the side it leaves showing), `Batch` in `studio/features/hand-feedback.tsx`, `RETIRED` in `studio/panels.tsx`. `studio/test/feedback-hub.test.tsx`, `studio/test/feedback-panel.test.tsx`.
Each person's choice is kept on the device for now; following it across their devices waits for account settings.

<a id="note-skill"></a>

**A note names a skill and brings reference pictures.** A note's words take what the composer's take: `/` opens the
library's skills and puts one in as a chip (the note keeps `skill:<name>`, its words say `/name`), and a picture pasted
into the words or picked with + comes into the library as the composer brings files in and goes into the note as a
chip (`media:<path>`). Both are mentions, so the note keeps one list of what it points at and every reader gets them
the same way: the built-in agent is handed the skill a note names when the message names none, with a line asking it
to `look` at each picture before it changes anything; an agent over MCP or the CLI reads the same meaning in the
mentions' description. A picture reaches an agent through `look`, as every picture does, since what a person says
reaches each engine as text. The note's page shows its pictures under its words. A follow-up on an opened note is written in the
same field, kept at the panel's foot where the new note's field is, and its reply keeps its own mentions, so a
follow-up can ask for a skill or bring a picture as the note did.

<a id="mention-node"></a>

**@ goes down into a layer** (_added 2026-12-19_, VeReach: progressive disclosure). @ lists layers first, never their
nodes. A layer of the composition in TSX open in front that has nodes says `→ 展开节点` on its card; → lists its nodes,
→ on a node its values, ← goes back up, and the path shows above the cards. A node or a value picked is a mention of
its layer that names it: `element:<composition>/<layer>#node/<node>`, or `#node/<node>/<value>`. A reader that does not
know the suffix still has the layer. In the chat, the same Ref (`node`, `param`) is said on the element the agent is
handed (`node="…" param="…"`).
Enforced by: `studio/features/palette-drill.tsx`, `mentionOf` in `studio/features/say-mentions.tsx`, `tsxElementRef` in
`agent/tsx-pointed.ts`; `studio/test/palette-drill.test.tsx`.

Enforced by: `NoteField` in `studio/features/note-field.tsx` (反馈's new note and follow-up), `mentionEditor` in
`studio/features/say-mentions.tsx` (those and the selection toolbar's words), `Pictures` in
`studio/features/thread-message.tsx`, `agent/note-asks.ts` (what the built-in agent is handed), `noteMentions` in
`core/note-rpc.ts` (what an outside agent reads). `test/chat.test.ts`, `studio/test/feedback-hub.test.tsx`.

<a id="thread-people"></a>

**Who says what in a thread.** Each message reads as a chat's: the speaker's picture in a column of its own, then
their name and how long ago, their words, what they point at as chips (a composition, an element, an asset, a picture
or a clip, a `/skill`: pressed, it opens; gone, it is struck through and its tooltip says so) and the pictures they
brought. A person shows their account's picture. An agent shows a shape of the M3 Expressive loading indicator, in a
colour of its own, named by the program its MCP client reports (Claude Code, Codex, Cursor) or as MOGA Agent for the
built-in one. The shape and colour follow from which agent it is, so it is the same one on every copy of a project
and to every person on it with nothing stored; MCP does not say which model runs an agent, so a thread names the
program. An agent's words are Markdown with `<mention/>`s in the line, as its chat replies are, whether it answered
in MOGA's chat or over MCP: `reply_note` and `review_note` describe the form, and the Studio draws each as a chip.

Enforced by: `ThreadMessage` in `studio/features/thread-message.tsx`, `studio/features/people.tsx`,
`NoteMentions` in `studio/features/note-mentions.tsx`, `said` in `core/note-rpc.ts`, `Row` and `Unfolded` in
`studio/features/feedback-panel.tsx`, `Settle` in `studio/features/note-detail.tsx`.
`studio/test/feedback-hub.test.tsx`.

## Migration

A record with `layer`, `layers` or `track` gets one element target per element (a track: each element on it), anchored
on the first with `offset` = its `t` minus that element's start; `region` becomes a region target; a record with none
gets `clock` from its `t` and `to`. The old fields are read until every project is migrated, as `migrate` does for
documents.

## Recalling what a person saw

With `add_note` on TSX, keep the opening composition, targets and time as they were. The discussion still follows
edits. A person can record a reason and tags or a choice (`use`, `keep`, `pass`) for another version with
`judge_feedback`. Each decision is a reply with its own id, author, time and sources. It neither closes the discussion
nor changes the tags on the discussion, adopts a branch or writes Taste. Neither closing nor tagging implies a choice.

An incoming copy has its own history. To make a saved version useful there, keep just its source files and imports in
the same private, content-addressed objects used by project branches. No branch is created. The discussion keeps
the hashes, never entire documents. Public links omit the objects even when they include feedback. A piece of feedback
can still report broken imports. When a source is missing or damaged, `recall_feedback` says it is unavailable and
keeps today's source separate. Older feedback and ordinary 0.x JSON discussions need the original local history.

Check with `test/feedback-recall.test.ts` on a fresh live copy without the writing copy's history.

## Tracer bullets

Each is one PR into `feat/timeline`, with its test, light and dark screenshots for UI, the monkey test, and a TLA+
model where noted.

| TB  | What                                                                                                                                                   | Checked by                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F1  | Targets, home and time in the record; migration of `layer`/`layers`/`track`/`region`; old fields still read                                            | `test/feedback-targets.test.ts`, migrate test                                                                                                                      |
| F2  | Worked-out time from the anchor, `last`, gone, lapsed and rebuilt (§3, §5, §6)                                                                         | unit tests; TLA+ model `formal/feedback`: any order of rename, move, delete, undo and rebuild leaves each target on the right thing or gone, never on another kind |
| F3  | `keepNotes` for every edit of [§13](#edits-and-feedback): rename, split, nest, trim, move keyframes, delete; the home ([§12](#home-composition)); undo | `test/feedback-carry.test.ts`, monkey                                                                                                                              |
| F4  | The pick toolbar near the hand on every pick, with 批注 and 引用; C / ⇧C; selection toolbar no longer opens on a pick                                  | web test, screenshots                                                                                                                                              |
| F5  | The composer by the pick; feedback saved with the pick's targets (keys, elements, clips, stretch, region)                                              | web test                                                                                                                                                           |
| F6  | The feedback bar: dots and bars stacked, pointing lights every target, the card with target chips                                                      | web test, screenshots                                                                                                                                              |
| F7  | The panel: time order, the four filters, author, about the pick                                                                                        | web test                                                                                                                                                           |
| F8  | 引用 with targets into the chat; the prompt's `<keys>`; `add_note { targets, time }` and lists over MCP                                                | `test/chat.test.ts`, MCP test                                                                                                                                      |
| F9  | Resolve and reopen hide and show; lapsed resolved in one press; the rebuilt mark cleared when opened                                                   | web test                                                                                                                                                           |

Later: region targets that follow an element.

## 16. Checks a person approves for TSX compositions

A comment stays feedback. When the person agrees on a measurable constraint, the agent can add it to
`lint/rules.json`. Start with one composition in `compositions`, inspect the findings with the person,
and remove that scope only after project-wide approval. The file travels in project history. The
[rule guide](../../skills/rule/SKILL.md) shows both forms.

- A numeric rule applies to an explicit attribute on a matching TSX tag in the composition source.
  Bounds use that attribute's units. Check each numeric key at its local time. An expression needs
  review. This cannot prove what an interpolated value does between keys.
- A pair rule samples two visible elements at chosen composition times in seconds. Its maximum is
  the intersection area of the screen-aligned bounds in square pixels. Text bounds are estimates.
  Use `look` for the actual painted frame. No common visible sample leaves the check open.
- A rule has a stable id, defaults to a warning and can be an error. A composition can override the
  bounds or severity, or give a reason for an exception. A malformed configuration is an error.

On a file edit the compiler runs first. Project checks are opt-in. The built-in editor compares the
previous and saved source and reports new findings, remaining errors and resolved findings within
a bounded reply. Editing an import also schedules its dependent compositions for checking.
`lint` includes the full list. Request `render: true` to sample frame bounds, as the turn-end check
does. A result whose source or rules changed during sampling needs a fresh check. The existing code
rules for JSON compositions continue to use their own document model.
