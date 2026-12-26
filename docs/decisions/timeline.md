# Timeline

The detailed design of the Studio's timeline: what it shows, every action a person (or an agent) takes on it, the
operations behind them, and the rules the monkey test and TLC check. The direction is [studio §22](studio.md#timeline);
the data is [document model: tracks](document-model.md#tracks). Terms are in [GLOSSARY.md](../../GLOSSARY.md).

_Proposed 2026-12-11. Settled question by question with the requester (Q1–Q42 in the project thread); phase 1 only.
Feedback from the timeline (phase 2) and effects (phase 3) come later._

## 1. Two kinds of composition

<a id="kinds"></a>

|                           | Track composition (`timeline: "tracks"`)                               | Layer composition (default)                               |
| ------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------- |
| Like                      | Premiere, DaVinci Resolve (editing); CapCut, 剪映 (what a track holds) | After Effects                                             |
| Rows                      | Tracks: numbered rows, any element on any track                        | One row per element, in draw order (top row drawn on top) |
| Several elements on a row | Yes, one at a time                                                     | No                                                        |
| Draw order                | Track order, then time                                                 | Element order                                             |
| Ripple, overwrite, insert | Yes                                                                    | No                                                        |
| Magnetic main track       | A Studio switch (N)                                                    | No                                                        |

Both nest either way: a composition element is one clip on a track or one row. A double press opens it
([studio §20](studio.md#only-compositions-open)).

<a id="boundary"></a>
**What stays in a layer composition** (_#1889, 2026-12-22_). A clip on a track keeps every element property a layer
has (place, scale, turn, opacity, crop, rate, volume, blend, keys). A camera and a grade do not belong on a track: a
track composition is cut in fixed 2D, so they go in a layer composition nested on a track. The Studio and the
operations refuse to add them there (`add_camera`, `add_null`, `add_adjustment`), and the compiler warns on one already
written (`track/compositing`, [TSX format](tsx-format.md#tracks)) and still draws it, so a project written before this
rule keeps its picture. Shared depth spaces, `card`, `on` and `groups` were JSON features; the TSX format has none of
them in any composition (`unknown-prop`). A layer composition nested on a track is one clip with a flat picture; a
track composition nested in a layer composition is one layer.

Why a warning, not an error: an error would leave a composition that already has one blank until someone moves it, and
the warning names the fix. If a camera on a track ever needs to be refused outright, the step is a migration that nests
it in a layer composition, then the warning becomes an error.

### Tracks hold anything

<a id="any-track"></a>
_Decided 2026-12-12._

A track has no type: a video, a picture, a text, a sound, a component, a nested composition (which holds videos and
sounds of its own) go on any track. Tracks are numbered from the bottom (track 1, 2, …); a higher one draws on top, and
sound draws nothing, so where a sound sits changes nothing but where a person finds it. Track 1 is the **main track**
that magnetic editing acts on. A track's `off` leaves its pictures out, `muted` its sound.

Why: a composition on a track already holds anything, so a type on the track only decided where a loose sound file may
go, and a person had to learn which track takes what (Premiere, Resolve and CapCut each refuse a sound on a picture
track). One kind of track is one thing to learn and one rule for an agent: put it on a track that is free over its time.
What it costs: picture and sound are not kept apart by the tracks, so the timeline marks a clip by what it is (its
stills, its waveform), and a person keeps sound on tracks of its own if they want to.

### A video's own sound stays in its clip

<a id="own-sound"></a>
_Decided 2026-12-12, after comparing three ways in a [prototype](https://claude.ai/artifact/1XVjVbFPgeunLbNYwPVkP5)._

A video (or a nested composition with sound) is one clip and plays its own sound, as in CapCut and 剪映, not split
into a linked sound clip as Premiere and Resolve do. Its waveform runs along the clip's foot. A track's `muted` turns
off the sound of every clip on it (关闭原声); one clip's `volume` or `muted` turns off its own. **Separate audio**
(`separate_audio`) puts the sound on a track as an element of its own, at the same times and `in`, and mutes the
video: from then on the two are separate elements and move apart.

Why: one element is one clip, so an agent never keeps two elements in step through a link, and no edit can push picture
and sound out of sync; it is how MOGA plays a video's sound already (lint `sound/twice`); and the timeline does not gain
a track per video. What it costs: a J/L cut (sound in before the picture, or out after it) needs a separate first.
Later, an FCP-style **expanded** clip makes that cut on the clip itself: its sound part drags out on its own, kept as
offsets on the element (`audioIn`, `audioOut`), still one element.

## 2. State

<a id="state"></a>

**In the document** (every field here is written only by the operations in [§5](#operations)):

- `timeline: "tracks"` on a track composition.
- `tracks: [{ id, name?, off?, solo?, muted?, locked?, sync? }]`, bottom first ([any track](#any-track)). Numbers are
  worked out from the order and never stored. `off` leaves the track's pictures and sound out of renders and exports
  (`solo`: while any track is solo, only the solo tracks are drawn and heard), `muted` its sound
  (a video's own sound too, [own sound](#own-sound)); `locked` refuses every edit to its elements; `sync` (default
  true) says whether a ripple moves it.
- On an element: `track` (a track's id, track compositions only), `start`, `end`, `in`, keyframes counted from `start`;
  in a layer composition its layer row switches `off`, `solo`, `locked`, `muted` ([§7.12](#row-header)), its `label`,
  and `group` ([§7.15](#group-layer)).
- `groups: [{ id, name, label? }]` on a layer composition.

**In the Studio, per tab on this device** (never sent to an agent): the pick and pick mode ([studio §5](studio.md#selection-model)),
picked keyframes, snapping (on), the magnetic main track (off), zoom and scroll, the time unit (`h:m:s:f`), the work area (in and
out), which rows and layer groups are open (and to which keyframe rows), the row header width, track heights, and the held gesture ([§6](#held)).

## 3. Invariants

<a id="invariants"></a>

Every composition, after every operation:

- `I1` `start < end` (a layer may start before 0, [§7.11](#beyond)); an element of a kind that plays a source (`video`, `audio`, `composition`) has `0 ≤ in` and,
  unless it loops or holds, `in + (end − start) × rate ≤` its source's length.
- `I2` Element ids are unique in the composition.
- `I3` Keyframes are kept outside `[0, end − start]` (a trim never deletes them) but only those inside play.

Track compositions:

- `I4` Every element names a track of the composition (any kind of element on any track).
- `I5` No two elements of one track overlap in time.
- `I6` A ripple keeps the order in time of the elements on every track it moves, and moves no track whose `sync` is false.
- `I7` No operation changes an element on a `locked` track.

Layer compositions: `I8` no element has `track`, and the composition has no `tracks`. `I9` the members of a layer group
are adjacent in element order. `I10` no timeline operation but `set_layers` changes a `locked` element; a track
composition's clip locked itself keeps it too, written in TSX as in JSON ([#1844](https://github.com/HumanHarness/MOGA/issues/1844);
`test/tsx-tracks-monkey.test.ts` and `test/tsx-ops-monkey.test.ts` check it after every step).

## 4. Actions

<a id="actions"></a>

Every action a person can take on the timeline, as the monkey's catalogue and TLC's actions take them: what it needs
(its precondition), the operation it sends when the hand lets go, and the values the monkey picks. `T` = track
compositions only, `L` = layer compositions only.

| Action                                                            | Where | Needs                                     | Operation                                                                                          | Monkey's values                                            |
| ----------------------------------------------------------------- | ----- | ----------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Drop library items (one or several)                               | both  | items of a droppable kind ([§7.3](#drop)) | `add_elements`                                                                                     | 1–3 media of the fixture, a drop time, a track or row, Alt |
| Drop files from the computer                                      | both  | an import that finished                   | file import, then `add_elements`                                                                   | as above                                                   |
| New text, shape, adjustment, empty composition                    | both  |                                           | `add_elements`                                                                                     | kind, playhead                                             |
| Move (and to another track or row)                                | both  | element not on a locked track             | `move_elements`                                                                                    | Δt in frames, target track or row, overwrite or insert (T) |
| Trim head / tail                                                  | both  | as above                                  | `trim_elements`                                                                                    | edge, Δt, ripple (T)                                       |
| Trim to playhead (Alt+[ / ])                                      | both  | playhead inside                           | `trim_elements`                                                                                    | edge                                                       |
| Slip (Alt-drag)                                                   | both  | plays a source                            | `slip_elements`                                                                                    | Δin                                                        |
| Split at playhead (B)                                             | both  | playhead strictly inside                  | `split_element`                                                                                    | element                                                    |
| Delete                                                            | both  |                                           | `delete_elements`                                                                                  | elements                                                   |
| Ripple delete                                                     | T     |                                           | `delete_elements { ripple }`                                                                       | elements                                                   |
| Close a gap (pick it, Delete), or every gap of a track (its menu) | T     | not on a locked track                     | `close_gaps { track, at? }`                                                                        | track, a time or none                                      |
| Duplicate (⌘D, Alt-drag)                                          | both  |                                           | `paste_elements`                                                                                   | elements, Δt                                               |
| Copy, paste (also to another composition)                         | both  |                                           | `paste_elements`                                                                                   | elements, target composition, playhead                     |
| Rename                                                            | both  |                                           | `edit_elements { name }`                                                                           | name                                                       |
| Add / move / delete a track                                       | T     | delete: confirmed                         | `add_track`, `move_track`, `delete_track`                                                          | position                                                   |
| Rename, mute (关闭原声) or turn off, lock, sync a track           | T     |                                           | `set_track`                                                                                        | field, value                                               |
| Turn a layer off, solo, lock, mute (layer row switches)           | L     |                                           | `set_layers { off \| solo \| locked \| muted }`                                                    | switch, value, rows                                        |
| Set a layer label colour                                          | L     |                                           | `set_layers { label }`                                                                             | label                                                      |
| Group, ungroup, rename a layer group                              | L     | group: layers picked                      | `group_elements`, `ungroup_elements`, `set_group`                                                  | elements, group                                            |
| Separate audio                                                    | both  | a video with its own sound                | `separate_audio`                                                                                   | 1 video, a track or row below it free or not               |
| Hold the frame at the playhead (定格当前帧)                       | L     | a TSX video, playhead over it             | `freeze_frame`                                                                                     | element, at, duration (2 s)                                |
| Mute a clip's own sound (关闭原声)                                | both  | a video or composition with sound         | `set_layers { muted }`                                                                             | value                                                      |
| Add a keyframe at the playhead (◇)                                | both  | value can be keyframed                    | `set_param { t }`                                                                                  | prop                                                       |
| Move keyframes (several, across values and elements)              | both  |                                           | `move_keyframes`                                                                                   | Δt                                                         |
| Delete keyframes                                                  | both  |                                           | `delete_keyframes`                                                                                 | keys                                                       |
| Change a keyframe's value                                         | both  |                                           | `set_param { t, value }`                                                                           | value                                                      |
| Change eases (several)                                            | both  |                                           | `ease_keyframes`                                                                                   | ease of the catalogue                                      |
| Copy, paste keyframes at the playhead                             | both  |                                           | `paste_keyframes`                                                                                  | keys, playhead                                             |
| Move, scale, rotate on the frame (one or several)                 | both  | element drawn at the playhead             | `transform_elements` (keyframe at the playhead where the value has keyframes, else where it rests) | Δx, Δy, scale, angle                                       |
| Undo, redo                                                        | both  |                                           | `undo`, `redo`                                                                                     |                                                            |

Nothing else on the timeline changes the document. Selection, snapping, zoom, scrolling, the time unit, the work area,
the magnetic main track, opening rows and opening a composition change only the Studio's state.

## 5. Operations

<a id="operations"></a>

Each is an operation of the registry (`mutates`), so the CLI, MCP and HTTP have it; its input schema lives in
`core/timeline-edit-rpc.ts`, joins `rpcInputs` in `core/operation-rpc.ts`, and the Studio calls it through the typed
Hono client (`requestOperation`). Every one takes `composition` and `base` (the version the gesture started from,
[§6](#held)), makes one commit, and over MCP answers only what an agent needs next (`commit`, ids added or removed).

The rows, and so `base`, are read again only after a write came back, so an edit made right after another one of the same
window (an element dragged twice on the canvas, a drag then a split) still starts from the version before the first. The
Studio's drags, nudges, splits, deletes (a sound's effect taken away too) and keyframe edits, and undo and redo, go one
after the other (`writeOnRows` and `stepHistory` in `studio/features/own-writes.ts`, checked by `formal/own-writes` and
`test/own-writes-monkey.test.ts`), and each write answers the `version` it made. A window closing waits for those still in
line and says when one was not saved; an undo with nothing to undo lost nothing. The
rest (a track's switches, a group, a gap closed, a parameter set, the camera) is sent at once. `transform_elements`,
and `split_element` and `delete_elements` in a layer composition, take the window's earlier ones of that line as `own`:
they compare only the stretches of history between those commits (`othersSince` in `ops/history.ts`), so what another
device, an agent, an undo or an edit sent outside that line changed in between still refuses them. A clip taken again
before the rows have its last move goes on from where that move was let go, and is written, once that move was, as far
from there (`aheadOf` in `studio/features/held-timing.ts`, [#2457](https://github.com/HumanHarness/MOGA/issues/2457)).
`move_elements` moves by an amount from where the rows have the clip, so it names as `own` only the moves of that clip it
goes on from: any other edit that moved it since (a trim of its head, an insert before it, a move of it that was refused)
still refuses it. The panel keeps a row's lane, each clip on it and each keyframe row under it while the row, the
element or the value is there, and draws what changed in them in place (`studio/features/timeline-lane.tsx`,
`timeline-key-rows.tsx`), its halves and trim grips with it: rows read again while a clip or its edge is held go on with
the hand, from where they have it now and against their version, and a value being typed keeps its field
([#2458](https://github.com/HumanHarness/MOGA/issues/2458)). A held move is drawn as far from where the rows have the clip
now as the hand is from where it started (`moveBy`), so rows that bring an earlier move of it in never draw it that far
again, and the stage does the same with the document it loads (`$timeline` `from`); an edge taken again goes on from where it is drawn. A clip whose row no longer has it (the first move took it to
another track) is drawn anew there, and the drag under way ends, said.
`delete_keyframes` compares everything since `base`, the window's own edits included: a keyframe is named by its time,
which an own move changed.

`Reads` is what the conflict check compares against `base`; `Writes` is what it changes. A refusal names the element
and why, in words the Studio shows as they are.

| Operation                                         | Input (besides `composition`, `base`)                                                                                                                        | Reads                                                                            | Writes                                                                                                                                                                                                                                                   | Refused when                                                                                         |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `add_elements`                                    | `items: [{ media \| composition \| component \| kind, track? \| new_track? \| row?, start, end? }]`, `layout: "after" \| "stack"`, `overwrite \| insert` (T) | the target tracks' elements in the span                                          | new elements; with overwrite, what lies under them; with insert, the times of later elements on sync tracks                                                                                                                                              | a locked track; a track busy there with neither overwrite nor insert                                 |
| `delete_elements`                                 | `elements`, `ripple?` (T)                                                                                                                                    | each element; with ripple, later elements on sync tracks                         | removes them; with ripple, those times                                                                                                                                                                                                                   | locked track; with ripple, a clip of a sync track left in the gap that what moves would pass (I6)    |
| `close_gaps`                                      | `track`, `at?`                                                                                                                                               | the track's clips; later elements on sync tracks                                 | with `at`, the gap there; without, every gap: later times on the track and the sync tracks                                                                                                                                                               | a locked clip that would move; a clip of a sync track the ripple would pass (I6); `at` outside a gap |
| `move_elements`                                   | `elements`, `by` (frames), `track?` / `new_track?` / `row?`, `overwrite \| insert`, `ripple?` (T)                                                            | the elements; the target span                                                    | their `start`, `end`, `track` or order; what they land on                                                                                                                                                                                                | locked track                                                                                         |
| `trim_elements`                                   | `elements`, `edge: "head" \| "tail"`, `by` or `to`, `ripple?` (T)                                                                                            | each element's `start`, `end`, `in`; with ripple, later elements                 | `start` or `end`, `in` for the head, keyframe times for the head; with ripple, later times                                                                                                                                                               | past the source's length (I1); onto a neighbour without ripple (T, I5)                               |
| `slip_elements`                                   | `elements`, `by`                                                                                                                                             | `in`                                                                             | `in`                                                                                                                                                                                                                                                     | past the source                                                                                      |
| `split_element`                                   | `element`, `at`                                                                                                                                              | `start`, `end`, `in`, keyframes                                                  | the element's `end`; a new element (id `<id>-2`), on the same track (T) or a new row right above (L), its `in` moved on, keyframes divided with a keyframe at the cut on each side for every keyed value                                                 | `at` not strictly inside                                                                             |
| `paste_elements`                                  | `elements` (from any composition), `at`, `track?` / `row?`, `free \| overwrite \| insert` (T)                                                                | the target span                                                                  | new elements (new ids), nested compositions and media referenced, never copied                                                                                                                                                                           | as `add_elements`                                                                                    |
| `add_track`, `move_track`, `delete_track`         | `at`, `name?`; `track`, `to`; `track`                                                                                                                        | the track list; delete: its elements                                             | `tracks`; delete removes its elements                                                                                                                                                                                                                    | deleting the last track, a locked track                                                              |
| `set_track`                                       | `tracks`, `name?` (one track), `off?`, `solo?`, `muted?`, `locked?`, `sync?`, `label?`                                                                       | the track                                                                        | the track                                                                                                                                                                                                                                                |                                                                                                      |
| `group_elements`, `ungroup_elements`, `set_group` | `elements`, `name?`; `group`; `group`, `name?`, `label?`                                                                                                     | element order; the group                                                         | `layer_groups`, members' `layer_group`; group moves its members together above the topmost                                                                                                                                                               | a locked member                                                                                      |
| `separate_audio`                                  | `elements`, `track?`                                                                                                                                         | each video's `start`, `end`, `in`, `volume`, fades                               | a new audio element per video (id `<id>-audio`) on the given track, or the first track below its own free over its time (a new one right under it when none is) (T), or a row right below (L), same times, `in`, `volume` and fades; the video's `muted` | not a video; a rate other than 1; already muted; a keyframed `in`; locked; inside a group            |
| `move_keyframes`                                  | `keys: [{ element, value, t }]`, `by`                                                                                                                        | those keyframes                                                                  | their `t`                                                                                                                                                                                                                                                | two keyframes of one value at one time; earlier than the start; locked                               |
| `delete_keyframes`                                | `keys`                                                                                                                                                       | those keyframes                                                                  | removes them                                                                                                                                                                                                                                             |                                                                                                      |
| `ease_keyframes`                                  | `keys`, `ease`                                                                                                                                               | those keyframes                                                                  | their eases                                                                                                                                                                                                                                              |                                                                                                      |
| `paste_keyframes`                                 | `keys` (with values and eases), `at`, `elements`                                                                                                             | target values' keyframes in the span                                             | keyframes, kept apart as copied, the first at `at`                                                                                                                                                                                                       | a value the target element has not                                                                   |
| `transform_elements`                              | `elements`, `at`, `move?`, `scale?`, `stretch?`, `rotate?`, `pivot?`, `spaces?`; or one element's `anchor`, `size?`                                          | each element's x, y, scale, scaleX, scaleY, rotate (and their keyframes at `at`) | a keyframe at `at` where the value has keyframes, else the resting value; `anchor` moves x and y to match                                                                                                                                                | not drawn at `at`; inside a group; a value a motion preset or a path moves; `anchor` with others     |

**In TSX** (`timeline="tracks"`, [format](tsx-format.md#tracks); issue 1863), the same operations edit the clips of the
`<Track>` elements, with the same inputs and answers (`ops/registry/tsx-tracks.ts`, `core/tsx-tracks.ts`). A track is
called by its id, so `name` renames it; `label` is its label colour. A new clip's id is unique in the composition (a
split's second part `<id>-2`). Every edit is made of the timeline's own tree edits (a move, a trim, a cut), so what a
clip shows at each time stays where it was. A ripple that closes a gap is refused where a clip of a track that syncs
sits in the gap: what comes after it would pass it. Any operation that would change what is on a locked track is
refused as a whole (I7), whatever it is (`set_param` too); setting the track's own switches is not such a change.

**Cutting by the source** (issue 1865; `core/tsx-cut.ts`, `core/quiet.ts`, `ops/registry/tsx-cut.ts`). Beside reading and editing the file, two
operations let an agent cut a talking head in a few calls: what the file cannot say, and a bulk cut that editing it
by hand gets wrong (each part's offset worked out anew). `cut` takes many
ranges of a clip's source out at once, in seconds of its file, so a transcript's word times (`<clip>.words.json`, issue 1871) and `find_silence`'s answer go in as they are. The ranges are cut to what the clip plays, touching or overlapping
ones joined, and one wholly outside skipped. Each becomes a span of whole frames, taken out of the clip's own track and
every track that syncs (its sound separated onto a track of its own goes with it), and the gap closed: the ripple delete
of a span of time, made of overwrite's `takeOut` and ripple's `shiftAfter`, so I4 to I7 hold as they do there. Spans are
worked earliest first, so the clip's parts are named in the order they play. `ripple: false` cuts only the clip and
keeps the gaps. `find_silence` reads the clip's sound again at 8 kHz and takes its level over 20 ms windows: the peaks a
file's info keeps (256 across the whole file) span seconds on a long file, longer than most pauses, and say how loud the
loudest sample was rather than how loud the stretch sounds. It answers the stretches below a level for at least a minimum
length, less a pad at each side. Without a level, the level is half way between the clip's noise floor and its speech
(the 10th and 90th percentile of its windows): recordings differ by tens of dB in both, so no fixed level fits them all.
The answer gives the level used, the noise floor and the speech level, to raise or lower it.

Existing operations kept: `set_param` (one value, one keyframe), `edit_elements` (batch and scripts, names),
`nest_elements`, `patch_composition`.

<a id="nest-clips"></a>

**Nesting clips** (issue 2210; `ops/registry/tsx-nest.ts` nestClips). On a track composition `nest_elements` takes
clips (`<clip>` or `<track>/<clip>`), from one track or several, or a track's id for all of its clips, none on a locked track (I7), and moves them into a new
track composition of the same size, frame rate and theme, as Resolve's compound clip and Premiere's nest. Each picked
track becomes a track of the same id there, in the same order (the lowest picked one is its track 1), keeping `off`,
`muted`, `label` and `volume` (its fader); the clips keep their keyframes, and their times shift so it starts at the first of them. One clip
of it, from the first start to the last end, takes their place on the highest picked track when that track is free
over that stretch once they are gone, else on a new track right above it (answered as `tracks`). Why the highest:
what was drawn over the picked clips (a logo, a caption on a higher track) stays over them; a new track on top of all
would cover it. What it costs: a clip of an unpicked track between the lowest and the highest picked one, at the same
time, was drawn between them and is now drawn under all of them. The answer adds `track`, the new clip's track. One
change, one undo. An effect or node on the new clip applies to everything in it, as on any composition clip. The clip
is placed by the middle of its frame (`x`, `y`, `anchorX` and `anchorY` are half its size), so nothing moves when it is
nested and it is scaled and turned about that middle, as a picture or a film is (#2727); `add_elements` places a
composition the same way. A placed composition written without them keeps the format's own rule, its top left corner. The
Studio offers it on a clip's right-click menu as 嵌套为轨道合成 (for the picked clips when the clip is among them, else
the clip alone) and on a track's (all of its clips), and as the key action `nest-clips`, unbound in every preset (Premiere's Nest and Resolve's compound
clip have no default key); the snack bar's 打开 opens the new composition. A migration turns `sequence: true` / `attach` into tracks
([document model](document-model.md#tracks)); `timeline_tracks` becomes `asset_uses` and a note's `track` becomes
`asset`.

## 6. Held gestures: memory, then one commit

<a id="held"></a>

Every drag on the timeline or the frame is one held value of [studio §14](studio.md#held-values) (`held-value.ts`),
through a new adapter `held-timing.ts`. The whole gesture (an edge, a move of several elements with what a ripple drags
along, keyframes across values) is one draft, so at most one value is held at a time.

- **idle → holding.** On the first move past the slop. The timeline draws the draft; the stage draws it through
  `tune`, which gains timing overrides: per element `start`, `end`, `in`, its track (for draw order) and hidden (what an
  overwrite would cover). Once a display frame at most; the stage document is not reloaded while held.
- **What the frame shows.** Moving or slipping: the playhead's frame with the draft (slipping adds a small still of the
  new in point in a corner). Trimming keeps the playhead still by default in both kinds of composition. The timeline
  header’s Move the playhead with the trim edge switch or a tap of R changes that preference on this device. Holding R
  or the switch temporarily reverses it, including during a drag. A press of 250 ms or more, or any press
  overlapping a trim, counts as a hold. Following shows the first frame at the head or the last before the tail.
  Releasing the hold or ending the drag restores the playhead if the preview moved it. A drop being dragged in shows only a ghost clip and the drop marker on the timeline; the
  frame changes once it is written.
- **holding → writing.** Letting go sends the one operation with `base`. Letting go where it started writes nothing.
- **holding → idle (cancel).** Escape, a pointer cancelled by the system, the window losing focus, or this copy
  becoming a reader: nothing is written, and the timeline and the frame show the document again. A clip's move, trim
  or slip hears Escape while it is held (`clipPress` in `studio/features/timeline-clip-press.ts`, [#2451](https://github.com/HumanHarness/MOGA/issues/2451)); the release after it is ignored.
- **writing → settling → idle.** As §14: the stage keeps the tuned picture until it has loaded the write, so the old
  times never flash. A moved clip is drawn from where the rows had it when it was let go: rows that have it on another
  row or at another start, the first rows read after the write is answered, or its refusal end that at once. Rows
  changed elsewhere leave it. A drag begun since is cleared only by its own end; put back or given up with Escape, it
  leaves the first move as it was let go. The keyframes of a moved clip go with it in the same batch, by as far as its
  row went, and their values are read after, so its rows do not wait for them (those of keyframes themselves let go
  do). A trimmed edge ends the same way, in the batch whose rows have the trim (with ripple, together with the values),
  not when the stage has loaded it: drawn over rows that have it, a head's ripple trim showed cut at both ends for a
  moment ([#2459](https://github.com/HumanHarness/MOGA/issues/2459)). The window knows which clips it moved, and what they hold: one with no duration written ends at the film's end
  wherever it starts, so its row alone looks trimmed. A move on tracks that inserts, overwrites or ripples also moves,
  trims or cuts other clips, which their rows do not tell apart: from its letting go until it landed, rows are shown
  together with the values, the clip staying where it was let go, for two seconds at most. After that, or
  when a read fails, the rows show without them: the moved clip's keyframes go with it, and those of every other clip
  not read are taken away, with their picks, until they are. What is read is what the panel shows: the open rows' values
  and those with a curve under the lanes, whatever is picked. A value set on one meanwhile is written only once the move
  landed and its keyframes' times have been read, never at a time worked out from where they were, though they still
  show until rows that have it are shown with their values: in a keyframe row and in the values panel alike, and a
  value set again meanwhile is written after it, so the file keeps the later one ([#2434](https://github.com/HumanHarness/MOGA/issues/2434)). Modelled in
  `formal/timeline-held/MoveHandover.tla`.
- **Conflict.** The server compares the operation's `Reads` ([§5](#operations)) at `base` with now. If another device or
  an agent changed one of them, it refuses; the Studio drops the hold, says 这段刚被别人改了, and shows the document.
  Fields the gesture did not read may have changed: it writes over them as usual.
- **What ships first.** The timeline panel (`studio/features/timeline-panel.tsx`, rows from `timeline_rows`) and a
  clip's head or tail dragged on it (`held-timing.ts`, one `edge` adapter). The draft and playhead preview have separate
  lifetimes. The draft can stay on screen while the write settles. The preview ends on release or cancellation.
  [EdgeFollow.tla](../../formal/edge-follow/EdgeFollow.tla) checks the preference and playhead in both layouts.
- **Then (TB3).** The timeline row header ([§7.12](#row-header)) with the type icon in the layer label colour, the name
  and the four layer row switches, written by `set_layers` and kept by renders (`core/layer-switches.ts`: compile marks a
  layer left out `off`, and `layerLive` leaves it out of the stage and the frame keys); the search field and the header
  gap ([§7.8](#anatomy)).
- **Then (TB4).** The rest of a layer's header but the chevron: its type icon pressed opens the eight labels in place of
  its name (and one back to its kind's), written by `set_layers { label }`; its name pressed twice is renamed in place
  (`edit_elements { name }`); names are cut in the middle (`studio/ui/middle-text.tsx`).
- **Then (TB5).** The time ruler over the lanes (`studio/features/timeline-ruler.tsx`): ticks in whole steps far enough
  apart for their labels, the playhead's head on it, and a press (and on along while held) putting the playhead on the
  frame under the pointer.
- **Then (TB6).** A layer opens (its chevron) to a keyframe row per value it can animate, or (its keyframe chip, counted
  by `timeline_rows`' `layer.keys`) to those with keyframes alone; a row's header has ‹, the keyframe toggle
  (`set_param { t, split }` puts one in with the value there, `{ t, remove }` takes it out) and ›, and its lane the
  value's keyframes as diamonds (`studio/features/timeline-keys.tsx`, values read with the rows by `element_params`).
  The rows scroll; a row's right-click menu renames it and picks its label as a double press and its icon do.
- **Then (TB7).** A key row's header has its value at the playhead as a number field (`studio/features/held-key.ts`,
  the `key` adapter of the held values: drawn in the row and on the stage while held, written once with `set_param`, on
  the keyframe at the playhead when the value has keyframes, where it rests when it has none).
- **Then (TB8).** Keyframes are picked on the lanes (`studio/features/key-pick.ts`: a press picks one alone and leaves
  the playhead, Shift/⌘/Ctrl adds it or takes it out, a press on an empty lane drops them); picked ones are drawn larger
  in the primary colour. Delete takes them out (`delete_keyframes`), a drag moves them all by whole frames
  (`move_keyframes`, the `picked` adapter of the held values in `studio/features/held-picked.ts`: drawn while held,
  written once against the rows' version, before the element's start or past its end too: §7.11). Both operations refuse a locked
  element and a keyframe that is not there, and `move_keyframes` one that would land on a keyframe of its value that
  stays. A composition written with a media path is now named by id as it is written, as it is on read
  (`ops/project.ts` put), so an undo that brings such a path back is not rewritten behind the history's back, which
  emptied what there was to redo.
- **Then (TB9).** A value's name pressed on its key row picks all its keyframes, as in After Effects. With two or more
  picked, the floating toolbar sits over the lanes above them: their ease (the Studio's named eases: smooth, emphasized,
  in, linear, spring; the one they share, else 自定义; a value's first keyframe has none) written with `ease_keyframes`,
  and delete.
- **Then (TB10).** Snapping ([§7.2](#snapping)): the playhead dragged on the ruler, a clip's edge trimmed and picked
  keyframes dragged are caught within 8 points by the playhead (as it was when the drag began; not when it is what is
  dragged), the other clips' edges, the open layers' keyframes (not those dragged) and whole seconds
  (`studio/features/timeline-snap.ts`, tested alone); several keyframes land by the one nearest a moment. A line down the
  panel in the tertiary colour shows where while held. The magnet in the panel header turns it off and on, one setting
  with the play bar's.
- **Then (TB11).** A drag down a switch column (claimed once the pointer has moved a few points up or down; a press
  still sets one row) sets that switch as the first row's press would on every layer row it passes, the keyframe rows
  skipped (`studio/features/switch-sweep.ts`, tested alone), drawn so while held and written once, `set_layers` on
  them all: one undo. S turns the magnet off and on.
- **Then (TB12).** The playhead's head is drawn as a short cap and a pentagon pointing down at its line (a canvas, in
  the primary colour).
- **Then (TB13).** A drag from a keyframe row's empty lane draws a box across the lanes (a faint primary fill) and, let
  go, picks every keyframe inside it, across values and layers (Shift, ⌘ or Ctrl adds them to those picked); a press
  there without a drag still lets the picked ones go. Picking writes nothing.
- **Then (TB14).** Resting on a keyframe for half a second opens its value popover under it: the value there as a
  number field, its ease (not for a value's first keyframe), and delete, each written on that keyframe's time
  (`set_param { t }`, `ease_keyframes`, `delete_keyframes` with that one key). It closes once the pointer has left
  both for a moment, unless it was pressed in; then it stays until a press elsewhere on the lanes or another
  keyframe's popover.
- **Then (TB15).** Alt held as the picked keyframes are dragged copies them: `move_keyframes { copy: true }` writes the
  copies where they are let go and keeps the ones dragged from, drawn faint there while held; the copies are picked
  after. A copy onto any keyframe of the same value is refused.
- **Then (TB16).** The floating toolbar's copy keeps the picked keyframes with their values and eases; ⌘V pastes them
  at the playhead, the earliest there and the rest as far after as they were (`paste_keyframes { keys, at }`, one
  change, over any keyframe on those frames), onto the elements they came from, and picks them; `elements` pastes them
  onto others instead (an agent's, for now). ⌘C is not bound: it stays the system's copy of selected text, so the
  toolbar's button copies.
- **Then (TB17).** The floating toolbar's 曲线 opens the curve area under the preview's play bar
  ([studio.md](studio.md#curve-area)) on the value most of the picked keyframes are on: that element's values open in
  the elements list, its chip on the value. Nothing is picked, so no card covers the timeline. Dimmed while no picked
  value has two keyframes. A curve area under the lanes for several values at once is still to settle.
- **Then (TB18–TB19).** The curve panel (`studio/features/curve-area.tsx`) reads its value and time and writes its
  changes through a `CurveSource` (`curve-source.ts`): the preview's follows its chip and its play bar; the timeline's
  follows one element's value and the lanes. The floating toolbar's 曲线 now opens a curve area under the lanes
  (`timeline-curves.tsx`) instead of the preview's: one panel per value of the picked keyframes (with two keyframes or
  more, most picked first), stacked, each named in its head (element · value) with a close of its own, its time point
  for point with the lanes, so each keyframe's point sits under its diamond. Each writes to its own element. It takes
  at most a little over half the panel's height and scrolls past that; the plots are lower than the preview's and have
  no height grip. A plot's time is the lanes' ([§7.16](#gestures)): zooming or scrolling either moves both; its values
  zoom as in the preview.
- **Then (TB20).** B splits the picked element at the playhead (`split_element { element, at }`,
  `studio/features/timeline-split.ts`): it ends there and a copy, `<id>-2` (a part of a part counts on from the first,
  so `a-2` split gives `a-3`), starts there, on the same track or as the row right above, a video's, sound's or nested
  composition's `in` moved on by as much. Each keyframed value gets a keyframe at the cut on both sides (as
  `set_param split`), and other moments on the copy move back by the cut, so no frame changes (`test/tsx-time.test.ts`). Refused at or outside its edges, on a locked track or
  element, in a sequence, or on a composition nested inline, with the operation's words. The monkey's trim entry cuts
  too, a quarter of the time.
- **Then (TB21).** Delete takes what is picked out through `delete_elements` (one change, one undo; the snack bar's
  undo as before) instead of a raw patch, so a locked element or track and a stale `base` are refused.
  Shift+Delete in a track composition is the ripple delete (`delete_elements { ripple }`): what comes after each on
  its track and the tracks that sync moves earlier by its length, latest first, refused when it would move a locked
  element or run two into each other; in a layer composition it deletes as Delete does. The monkey's trim entry
  deletes now and then while the composition keeps a few elements, and cuts only where both parts keep a quarter
  second.
- **Then (TB22).** A clip's body dragged sideways moves it (`move_elements { elements, by, track? }`, the `move`
  adapter in `studio/features/held-timing.ts`): claimed once the pointer has moved a few points, drawn that far over
  while held (the playhead stays), caught by a moment near either edge while the magnet is on, whole frames, never
  before the start; one write when let go, against the rows' version. A press that does not move still picks it. Its
  keyframes go with it (they are from its start). The operation also takes a track in a track composition and refuses
  a locked track or element, a part of a sequence, and a move that would run it into another on its track; dragging
  onto another track in the Studio, and overwrite or insert, are still to come. The monkey's move entry moves by
  frames this way half the time in a layer composition.
- **Then (TB23).** Alt+[ and Alt+] trim the picked element's head or tail to the playhead's frame
  (`trim_elements { edge, to }`, `studio/features/timeline-split.ts`), against the rows' version; a playhead past the
  other edge, or a locked element, is refused with the operation's words.
- **Then (TB24).** In a track composition a clip's body dragged up or down goes onto the track under the hand
  (`move_elements { track }`, with the drag along time as before, one write): drawn on that track's lane while held,
  over the other lanes; a locked track takes nothing (the clip stays on its own), and landing on another clip is refused
  with the operation's words (TB25 made it an overwrite). Rows in a layer composition are still to come. The seed's
  `--tracks` adds `cut`, a track composition, for the Studio's test (`studio/test/timeline-move-track.test.tsx`).
- **Then (TB25).** Landing on other clips (track compositions, one element): `move_elements { overwrite }` takes out
  what the moved element covers, trims what it covers at one end (a head trim keeps every frame it still shows) and cuts
  in two what it covers in the middle (the part after is `<id>-N`, as a split names it); `{ insert }` pushes what is at
  or after where it lands later by its length, on its track and every track that syncs, cutting in two what it lands
  inside. A locked element in the way refuses either, as does a composition nested inline that would lose its head.
  The Studio's clip drag overwrote by default until TB29 (see there); it inserts with Ctrl/⌘ held. `test/tsx-tracks-monkey.test.ts`
  checks what an overwrite leaves beside the span it lands on.
- **Then (TB26).** A clip on a track is drawn in its own colour with its kind's icon ([§7.4](#clips)), not its track's:
  `timeline_rows` gives each clip its `label` and the composition it shows. The track header's look is being chosen
  between the [E prototypes](https://claude.ai/artifact/6ghqdAobFnamyWCgmaTb3p).
- **Then (TB27).** The track header as E1 ([§7.12](#row-header)): number, name and five switches, written by
  `set_track { tracks, name?, off?, solo?, muted?, locked?, sync? }`; a track gains `solo`. Compile reads a track's
  switches onto what is on it (`withTrackSwitches` in `core/tracks.ts`: off or not solo, it is off; muted, it is muted),
  so the preview, renders and exports leave them out alike, while the document keeps each element's own switches.
- **Then (TB28).** Adding, moving and deleting a track, from a track header's right-click menu ([§7.12](#row-header)):
  `add_track { at, name? }` (at counted from the bottom; default on top), `move_track { track, to }` (what is on it goes
  with it, and draws in its new place), `delete_track { track }` (with what is on it; refuses a locked track and the
  last one). The ops live in `ops/registry/timeline-tracks-edit.ts` with `set_track`.
- **Then (TB29).** Copies (`ops/registry/timeline-paste.ts`, `studio/features/timeline-paste.ts`): ⌘D duplicates what is
  picked right after itself, ⌘C keeps it (or the picked keyframes) and ⌘V pastes it at the playhead, also into another
  composition: `paste_elements { elements, from?, at?, track?, free? | overwrite? }`. Copies keep their ids when the
  target has none such, else take the next part id (title → title-2), keep their keyframes and their times to each
  other, and reference media and nested compositions. In a track composition a copy goes on its own track; the Studio
  pastes with `free`: a copy that would land on a clip goes up to the nearest track free at its time, onto a new track
  on top when none is, so nothing is covered. A copy whose track the target lacks needs `track`. The same TB took the
  overwrite out of the Studio's clip drag ([§7.3](#drop), _decided 2026-12-12_): a dragged clip stops against the clip it
  runs into (`stopAtNeighbours` in `studio/features/timeline-snap.ts`) and stays where no gap near enough holds it.
- **Layer shortcuts (#2309).** Backspace and Delete follow the same selection priority. In a layer composition,
  Ctrl/⌘+Shift+D splits the selected layer at the playhead. The first part keeps its id and the second sits immediately
  above it. Both parts use their own clock, including the nodes inside a layer. A speed curve divides at the playhead.
  When an ease needs control points outside a part, those points stay on the same composition frames.
  The continuation reads `t` on the original clock in expressions. A split that cannot safely retime a keyframe
  lookup (`valueAt`, `loopIn` or `loopOut`) or the implicit clock of `wiggle` is refused before either part is written.
  Nodes keep their ids within each layer. The Studio and `element_params` read them by path, so each half supplies
  its own values. Overlapping copies have separate boxes for their nodes.
  Ctrl/⌘+C keeps the source version from `timeline_rows`. Ctrl/⌘+X runs `delete_elements { cut: true }` once and
  takes its `fromVersion` only on success. Ctrl/⌘+V passes that version to `paste_elements`, so later edits, a deletion
  or undo cannot change what gets pasted. The clipboard belongs to the Studio window. Text fields keep their own keys.
- **Then (TB30).** Slip (`ops/registry/timeline-slip.ts`): `slip_elements { elements, by }` (frames) moves the `in` of
  what plays a source (a video, a sound, a composition it shows) by as much times its rate, the element keeping its place
  and length; refused before the source starts or past its end (a media file measured, a composition's own length),
  on what plays no source, a keyframed `in`, and a locked element or track. The Studio slips on Alt-drag of such a clip
  (the `slip` adapter in `held-timing.ts`): it stays put and says how far its source moved (滑动 +0.50 秒), one write when
  let go. The small still of the new in point ([§6](#held)) and the slip cursor are still to come. The seed's `cut` gains
  `nest`, a stretch of teaser on track 3, and `studio/test/timeline-slip.test.tsx` runs headless, where Alt can be held.
  ⌘C passes the keys through, so text selected on the page still copies. Insert on paste is left for later.
- **Then (TB31).** A clip's own sound (`ops/registry/timeline-audio.ts`): `timeline_rows` says which clips make sound
  (`sound`, a video, a sound, a composition) and which are `muted`. A clip's right-click menu turns its own sound off or
  on (关闭原声 / 开启原声, `set_layers { muted }`), and a muted clip shows a crossed speaker at its right end. On a video
  it also offers 分离音频: `separate_audio` puts an audio element `<id>-audio` with its `src`, `in`, `volume`, fades and
  volume keyframes at the same times on the first free track below (a new one right under it when none is), or a row
  right below in a layer composition, and mutes the video; one undo. Only a video separates (a composition's sound is
  its own elements), at rate 1, not keyframed in its `in`. The menu is one per lane, for the clip under the pointer, so
  a clip redrawn while dragged keeps its view. The seed gains `street`, a track composition with one video, for
  `studio/test/timeline-clip-sound.test.tsx`. The waveform along a clip's foot came with [§7.4](#clips) (#2165).
- **Then (TB32).** A layer moved to another row: `move_elements { row }` (layer compositions, one element) puts it in the
  row of that element in draw order, drawn over it when moved up and under it when moved down, with `by` in the same
  change; refused with several elements, in a track composition, or inside a group. In the Studio a clip's body dragged
  up or down in a layer composition goes into the row under the hand (the same `trackAt` as tracks; a locked layer's
  row is passed, since it is not changed), one write when let go; `studio/test/timeline-move-row.test.tsx` drags the
  intro's kicker two rows up. A layer moved into a layer group's row joins it.
- **Then (TB33).** New elements (`ops/registry/timeline-add.ts`): `add_elements { items: [{ kind }], start, end?, text?,
  track? | row? }` adds a text (centred; in a TSX track composition, after another text on its track, in that text's look:
  #2438), a shape (a rectangle a quarter of the frame), an adjustment element or an empty
  composition (made at this one's size and frame rate, as long as the element, `<composition>-part`, and nested), 3 s
  from the playhead unless `end`; on `track` (default the top one), up to the nearest free track when it lands on a clip,
  a new one on top when none is (`liftFree`, shared with `paste_elements free`); in a layer composition just above `row`
  (default on top). One change, one undo, the made composition included. The panel's ＋ beside the magnet opens the four
  kinds, adds at the playhead on the picked clip's track or above the picked layer, and picks it. Media and compositions
  dropped from the library (`items` with `media` / `composition`) are still to come. A picked clip's note card covers
  the panel's header, so with a clip picked the ＋ is under it: the web test adds with nothing picked.
- **Then (TB34).** Library items dropped in: `add_elements` items also take `media` (a video or picture fitted in the
  frame and centred, or a sound; a video or sound its whole file, measured, a picture 3 s) and `composition` (nested, its
  own length; not itself), end to end from `start` (`layout: "after"`) or all at it (`"stack"`), each landing as a new
  element does (up to a free track, never covering). In the Studio a library row or card carried and let go over the
  timeline's lanes goes in at the time under the hand (whole frames) on the track under it, or above the layer under it
  (`studio/features/timeline-drop.ts`, beside the library's filing into folders); what the timeline cannot hold (a skill,
  a rule, a document) is said instead. The marker that shows the frame and track while carrying, Alt for `stack`, files
  from the computer and the drop on the frame are still to come; `studio/test/timeline-drop.test.tsx` drops the action
  composition on track 3 of `cut`.
- **Then (TB35).** The transform box on the frame ([§7.19](#transform-box)): `transform_elements` moves, scales and turns
  elements around a pivot on the frame (worked out in each element's own space, `spaces`), or moves one element's anchor
  without moving it; a keyframed value gets a keyframe at the playhead, one without changes where it rests. The box, its
  handles and anchor are drawn from the preview renderer's boxes (`core/preview-boxes.ts`, the WebView stage's for now,
  the wgpu engine's next), the gestures are pure (`core/transform-gesture.ts`), and the drag is a held value
  (`studio/features/held-transform.ts`). A motion path drawn on the frame is TB36; `studio/test/transform-box.test.tsx`
  moves the headline of `intro` on the frame and undoes it.
- **Then (TB36).** The motion path on the frame ([§7.20](#motion-path)): the one picked element whose x or y has
  keyframes shows the line its anchor travels, a dot per frame and a square per keyframe; a square dragged writes one
  `transform_elements` at that keyframe's time (its last moment, the element's end, counts as drawn so its last
  keyframe can move). `studio/features/motion-path.tsx`; `studio/test/motion-path.test.tsx` drags `intro-glow`'s second
  square and undoes it. Curved paths with their own handles wait for the wgpu position model.
- **Then.** Keyframe rows a little taller (34, from 28) so the number field has room above and below.
- **Then.** Keyframe shapes ([§7.13](#keyframe-rows)): the timeline's rows and the preview panel's keyframe row draw
  each keyframe by its ease (`core/key-shape.ts`, `test/key-shape.test.ts`).
- **Then.** Layer groups ([§7.15](#group-layer)), `ops/registry/timeline-group.ts`: `group_elements` makes the
  picked layers side by side where the topmost was (each keeps its place in time and on the frame), `ungroup_elements`
  leaves every layer where it is, `set_group` renames or colours the group. `I9` holds after any change
  (`core/group-layers.ts` `tidyGroups`, run by every composition edit): a layer moved into a group's row joins it, one
  moved out leaves it, a copy pasted away from its group is a layer of its own, a group left with no layers goes. In the
  Studio the group's row sits over its layers (indented under it), with its chevron (folded on this device), folder
  icon, name (pressed twice, renamed) and switches (mixed when its layers differ, setting them all); its bar spans its
  layers and moves them all when dragged (`move_elements`, the clip move's held value with `members`; each layer's start
  moves by as much and the group keeps no time of its own, #2427). ⌘ or Ctrl on a clip
  adds it to the pick; ⌘G groups the picked layers, ⌘⇧G ungroups theirs; `studio/test/timeline-group.test.tsx` groups
  two layers of `intro`, folds the group and takes it away. Still to come: dragging the group's row up or
  down (its layers together in element order), the label colour picked on the folder icon.
- **Then (#1864).** A track composition in TSX is drawn as its tracks (`timeline_rows` gives `layout: "tracks"`, its
  `<Track>`s top first, each clip named `<track>/<clip>` as the track operations take it), no longer as layer groups.
  Gaps and the magnetic main track. `close_gaps { track, at? }` closes the gap of a track at `at`, or
  every gap of the track without it, moving the later clips of the track and its sync tracks back (refused where a locked
  clip would move or a sync track's clip would be passed, I6). In the Studio a click on an empty stretch of a track
  between two clips (or before the first) picks that gap, shaded while picked; Delete (or Shift+Delete) closes it. A
  track's menu has Close every gap. The magnetic main track is a switch in the panel header (beside the magnet, tracks
  only) and N, off by default and kept on this device: while on, a clip moved or dropped onto track 1 inserts, a delete
  of clips on track 1 ripples, and an edge trimmed on track 1 ripples; Ctrl/⌘ does the same on any track. Gaps on the
  main track stay normal (a full-frame B-roll above needs one). Still to come: a clip moved off track 1 with the switch
  on leaves its gap (the move does not ripple yet), dropping between two tracks or above the top one to make a track,
  stills along a clip and waveforms. `test/tsx-track-ops.test.ts` reads the rows, closes a gap and is refused one that would pass a clip;
  `studio/test/timeline-gaps.test.tsx` picks and closes the gap of `engine/fixture/source/tracks.tsx` and deletes
  with the switch on.
- **Later: the pick's bar folded.** A pick on the frame or the timeline opens the feedback bar over the panels today
  (it covers the timeline's rows). It is to open folded instead: a small bar by the pick with feedback and a few
  everyday actions (hide, solo, crop, adjust, group…), opened into the full bar when asked. Prototype a few versions
  first.
- **Later: feedback to the agent on what is picked.** The main line beside the timeline: with several keyframes or
  layers picked, feedback names exactly those (`@` an element or a layer in the words, as precise as the pick), and
  the quote, reference or note a person attaches is designed down to the text the agent receives (which elements,
  layers, keyframes, times and values it carries, and how).
- **Later (with TB35): the preview as a canvas.** The person wants the frame's surroundings to work as in AE or Figma.
  The preview zooms out below 100% (today 100% is the least), so an element can be dragged off the frame and back
  while the frame is small. Two areas: (a) above the play bar, all canvas: zoom about the pointer, pan, and an element
  picked and dragged goes past the frame's edge without the drag turning into scrubbing; (b) the panel body's empty
  space keeps scrubbing (the hand, dragged left or right) when nothing is picked or held. The states to keep apart:
  dragging an element (never scrubs, may leave the frame) and grabbing empty space (scrubs in (b), pans in (a)). The
  canvas itself (zoom, pan, drawing outside the frame) is the wgpu preview's.

## 7. Interactions

<a id="interactions"></a>

### 7.1 Picking

One pick, shared with the frame, and the same pick mode switch (default one at a time):

- A click picks that element alone; Ctrl/⌘-click adds or takes out; Shift-click picks every element in the rectangle of
  time and tracks (or rows) from the last click to this one.
- A click on an empty lane lets the pick go and leaves the playhead where it is; time moves on the time ruler and the
  playhead ([§7.10](#playhead)).
- A drag on a layer or track lane's empty space boxes and replaces the pick: the elements whose clips the box touches,
  with its left and right edges, frame-exact, as the pick's stretch (the work area, [§7.5](#moving-around)), so 批注 is
  about those elements over that time. With Alt it picks only the stretch; a box that touches no clip picks the
  stretch too. On a keyframe row the box picks keyframes; with Shift or Ctrl/⌘ it adds them.
- A click on a track's head picks the track (to rename, mute, and for phase 2 feedback).
- A click on an empty stretch of a track between clips (or before the first) also picks that gap, shaded while
  picked; Delete closes it (`close_gaps`). A pick of elements lets it go.
- Keyframes are picked the same way, apart from elements: picking keyframes leaves the element pick as it was.
- In the add mode a plain click is Ctrl/⌘-click. Esc lets everything go.

### 7.2 Snapping

<a id="snapping"></a>

On by default, S toggles (also the magnet on the play bar, and on the canvas's zoom chip). Edges and the playhead snap
to the playhead, other elements' edges, keyframes and whole seconds; a vertical line shows where. The same switch governs
an element moved on the frame ([§7.19](#transform-box)).

### 7.3 Dropping things in

<a id="drop"></a>

- **What drops.** From the library: videos, pictures, sounds, compositions, project components. Not skills, rules,
  documents, colour looks or tokens (a colour look dropped on an element comes with effects, phase 3). A subtitle file
  (from the library or the computer) becomes captions (`add_captions { subtitles }`, [captions](media.md#captions)):
  let go on a clip that is heard, its lines follow that clip's cut; elsewhere they start at the drop time.
- **Where.** On a track or row: at the drop time, with a marker showing the exact frame and track while dragging. On
  the frame: at the playhead, placed where it was dropped.
- **Several at once.** Track composition: end to end on the target track, in the order they were picked; with Alt, all
  at the drop time on the tracks above, one each. Layer composition: all at the drop time, each a new row on top, in
  order.
- **Landing on clips (tracks).** Never covered by default (_decided 2026-12-12_: a drag that runs on too far would cover
  part of a clip unseen): a dropped or dragged clip stops against the clip it runs into, and does not land where no gap
  near enough holds it; to make room, cut, ripple delete or trim the other first. With Ctrl/⌘, insert and ripple the sync
  tracks. Overwrite stays an operation option (`overwrite`, for agents and scripts), not a gesture. The magnetic main
  track always inserts.
- **A new track** (_issue 2166_). On a track composition, a clip, a library item or a file carried to the line between
  two tracks (within 6 px of it) or above the top track shows a line there; let go, a track is added at that place and
  takes it, in the same change (`new_track` on `move_elements` or `add_elements`, one undo). With Alt and several
  library items, one new track each. A track left empty is kept. A clip moved off the magnetic main track closes the gap
  it leaves there (`move_elements { ripple }`, TSX).
- **Lengths.** Video and sound: the whole file; a composition: its own length; picture, component, text: 3 s (a project
  setting).
- **Files from the computer.** Imported into `media/` by the file import RPC first, then added, as one action. While a
  file comes in, the timeline shows a placeholder with its progress (Studio only, nothing in the document); a failed
  import removes it and says why. Undo removes the element and keeps the media in the library.
- **New elements.** The timeline's ＋ adds a text, shape, adjustment element or an empty composition at the playhead on
  the picked track or row, 3 s, picked at once so it can be edited on the frame.

### 7.4 How clips are drawn

<a id="clips"></a>

- **Video:** a strip of stills (from the frame cache or the proxy), and along its foot the waveform of its own sound
  ([own sound](#own-sound)), faded when muted; **sound:** its waveform, worked out once on import;
  **composition:** its name and a still of its first frame; **text:** its words. Too narrow: its colour and name only.
  Stills and waveforms come in the background, flat colour until then.
- **A track's clip: title strip (_decided 2026-12-19 from the [clip style prototypes](https://claude.ai/artifact/UAGLaDgthESjGyXcKLVatx): A_).**
  On a track composition a clip has a 16 px strip of its colour along its top with its kind's icon, its name and its
  small marks (muted, slipped), and under the strip what it shows, at the height left: a video's stills, an image's
  picture repeated along it (16:9 tiles), a text's words (a literal `text` only) in its colour; a sound's waveform
  goes there too. Picked, the strip and what is under it are the label's solid colour together (#2998), so the words
  and the waveform, in the background colour, read on it. Each track height draws its own way, as in the prototype: small (24 px) is all strip, medium (32 px)
  a thin line of stills under it, large (64 px, a track's own unless sized) stills 44 px high, where they read
  (_decided 2026-12-19_). Stills are made in two sizes, 56 px high for a body up to 28 px and 112 px above (twice, for
  a Retina screen), so dragging a track's height asks again for few. A layer row's clip keeps its flat bar with the
  stills behind its name.
- **Waveforms (#2165).** A file's sound is kept as a pyramid of peaks (`ops/waveform.ts`), as audio editors keep one:
  the finest level one bin each 10 ms (8 kHz mono, 80 samples), each level above one bin each four of the level below,
  up to a level of at most 512 bins; a bin keeps its lowest and highest sample and its loudness (root mean square, half
  dB), three bytes, so an hour of sound takes about 1.4 MB. It is worked out once per file by streaming the sound
  (`sampleChunks`: memory stays the same however long the file is), kept in `out/footage/peaks-v1-<content hash>-<bytes>/`
  (the file's fingerprint, so the same file under another name or linked twice is worked out once) in the footage
  cache's share of the disk, and goes with it, used longest ago first. It is a job in the heavy-job queue
  (`holdPlace`, [resources](resources.md#classes)): `later` on import, `asked` when a clip of it is drawn without one or
  an agent looks for silence (one waiting as `later` moves up). The `waveform` operation answers its levels' sizes and a
  level's tiles of 2048 bins; the timeline draws from the level whose bins are just finer than a point at its zoom
  (at most four bins a point), only over the part of the clip the lanes show, so a long file at fit and one frame at
  32 points a frame both draw from a few thousand bins. On a track a sound's waveform fills its clip's body (under the
  title strip), a video's own sound runs along the body's foot (40 % of its height) over its stills; on a layer row
  across the whole clip; it is faded when the clip, its track or its layer row is muted, scaled by the
  clip's `volume` (straight between its keys) and stretched by its `speed` (a keyed speed or `time` draws none).
  `timeline_rows` gives each sound and video clip its `wave` (file, offset, speed, volume). `find_silence` reads its
  windows' loudness from the same peaks ([core/quiet.ts](../../core/quiet.ts)), and the Marketplace's 256 peaks of a
  sound are its pyramid summed up (`ops/media-info.ts`).
- **Layer compositions (After Effects).** A composition or video element shows its whole source: the part it plays in
  solid colour, the rest before and after in the same colour translucent, and its edges drag out into it. Past the end
  of what it shows (a nested composition shorter than the element) the bar is clear with hatching: nothing is drawn
  there, or 定格 with `hold`, or a mark at each repeat with `loop`.
  _Decided 2026-12-26 (#2981):_ a nested composition's edge stops at its first and last frame, as in After Effects, on
  a layer and on a track, by hand and through `trim_elements`, which refuses to go further (`core/tsx-source.ts`). One
  whose `speed` or `time` is keyed is not held. A film that already runs past the end draws as before, and its edge can
  only come back.
- **Track compositions (Premiere).** Only the part played; while an edge is dragged, the rest of the source shows
  translucent to say how far it can go.
- **Colour and icon.** A layer's bar is its row's layer label colour, with its type icon before its name, as on the row
  header (_Vain, 2026-12-17_). A clip on a
  track is its own: its `label`, else its kind's (or the composition it shows), with its kind's icon before its name,
  whatever track it is on, since any kind goes on any track; the track's header has no type icon.
- **Shades (the person chose D, no borders).** A layer row's lane is a quiet track of its own, 4 px from the next ([§7.12](#row-header)); keyframe rows have no colour behind them; colour is on
  the bars and the picked row's name only, in four shades of the label: the part of a nested composition it does not
  show palest (container at 30%), a bar at rest (container at 70%), under the pointer (its container), picked (the
  label's own solid colour, its words in the background colour, which reads on it in light and dark). A row header's
  name has no colour at rest, its container at 70% under the pointer and its container when picked. Never an outline
  or border for a pick. The row headers sit on a panel of their own colour (`surface-container`), apart from the
  lanes.
- **Keyframes.** A row (layer) or a track's picked clip (tracks) opens with its chevron to one row per value ([§7.13](#keyframe-rows)). Keyframes
  belong to the clip and travel with it. A picked clip that lands on another track, by a drag, an undo or anyone else's
  edit, stays picked there, and that track opens its keyframe rows as its old one had them
  (`studio/features/timeline-follow.ts`, #2460). Closed, a clip shows small diamonds along its foot. Keyframes left
  outside a trimmed clip are drawn faded outside it.
- **Agent changes.** When an agent's turn ends, the elements and stretches it changed light up for a few seconds
  (`turn-stretches`, `change-ranges`) and keep a small dot that opens that change, to undo it. Compared before and
  after, a change is drawn along time ([§7.21](#compare)).

### 7.4.1 A video clip's stills

<a id="stills"></a>

_Accepted (#2164)._

- **Slots.** A video clip's bar is cut into slots about as wide as a still at the lane's height, counted from the bar's
  left (`core/clip-stills.ts`), so a scroll moves them with the bar. Each shows a still of its file, drawn over the
  bar's colour behind its icon and name; until it comes the bar is its flat colour.
- **A ladder of times per file.** A slot's middle goes to the nearest point of a grid of the file's time that doubles
  per zoom level (1/8 s × 2^level, the smallest step at least as long as the slot shows), then to the key frame of the
  file nearest that point when one lies within half a slot. A grid point of one level is one of every finer level and
  slots lie closer together than the grid, so zooming in asks again for every time zooming out made; a scroll asks for
  the same times. The key frames come from the container's index (the probe cache stills and proxies share,
  `ops/references.ts keyFramesAsync`): nothing is decoded to find them. Every frame of an intra-only file is one.
- **Fast frames first.** A key frame is decoded alone: the decoder skips every frame that is not one and its loop
  filter, the demuxer seeks straight to it, and the frame is scaled to the lane's height (twice, for a Retina screen)
  in the decoder's process and handed back as pixels, nothing full size written. The Studio asks for the key frames on
  screen first, nearest the playhead, then the grid points that had none near (long-GOP camera files), decoded exactly;
  meanwhile such a slot shows the nearest still made within its span. An ask holds key frames alone while any are owed,
  since a batch answers once all its stills are made and one grid point costs several key frames; then the grid points
  after one key frame, decoded together in one pass from it, each kept as its frame goes by: decoding to a grid point
  costs every frame from its key frame, so one pass costs the farthest, not their sum (#2920).
- **Kept.** Each still is a small WebP in `out/strips/` named by the file's fingerprint (size, first and last MiB), its
  colour interpretation, the height and the time (`ops/clip-stills.ts`): never stale, and one still serves every clip of
  the file at any in-point, every composition and every window. The folder keeps to its share of the cache disk (1 %,
  256 MiB–2 GiB, `MOGA_STRIP_CACHE_MB`) and is the first to give back when the caches' total runs short
  ([resources](resources.md#disk)).
- **Never ahead of playing.** The stills are `later` work ([classes](resources.md#classes)): one ask at a time for the
  whole Studio (`clip_stills`, a batch of at most 12 stills of one file), and on the server one place in the heavy-job
  queue (`holdPlace { class: 'later' }`) that starts only with no other heavy work running, not while a window plays
  late, and borrows its memory as `later`, giving it back (the batch stops) when something more pressing needs it. A
  slot scrolled away before its turn is never asked for. Its decoder runs one thread, below the drawing thread.
- **The cheapest decoder.** Where the file has an H.264 proxy (any size, whatever the playback setting), the still is
  decoded from it, exactly at the asked time: its key frames lie half a second apart, so a still costs 40–55 ms on the
  Mac mini (M2 Pro, ffmpeg 9.1) and 80–100 ms on BEAR-PC (i5-12600KF, RTX 3090), against 170–360 and 260–560 ms for a
  key frame of a 4K source (#2164). Without one, an HEVC file is decoded in hardware, its frame handed back to memory
  and scaled on the CPU: VideoToolbox on macOS (half the time, about 60 % less CPU with the system's decoder service
  counted), Direct3D 11 on Windows (a third less time; NVIDIA's CUDA halves it but only there). Other codecs stay in
  software, where opening a hardware decoder for one small frame costs as much as the frame or more (H.264 the same or
  50 % slower, ProRes slower or not decoded in hardware at all, a proxy two to four times slower), and VideoToolbox's
  own scaler is about 30 ms slower than scaling the decoded frame.
- **Not yet.** Hardware decoding on Linux (measured first, as above) and shrinking frames the preview already decoded
  (#2094) into the strip.

### 7.5 Moving around

<a id="moving-around"></a>

- Time shows as `h:m:s:f`; the switch beside the timecode field shows seconds or frames (this device).
- Trackpad and mouse: [§7.16](#gestures). While playing the view pages with the playhead until the person scrolls.
- iPad: one finger on empty space scrolls, pinch zooms, a long press on a clip then a drag moves it.
- **The work area** (_changed 2026-12-16_, #1654) is the pick's stretch: one value, the same as the words' start and
  end ([feedback §9](feedback.md#pick-toolbar)), never a second band. I and O set it; so does a drag on the **range
  bar**, a strip 10 px high under the time ruler, which picks the stretch alone (the composition
  is what it is about); a drag of either end of it moves that end, a drag inside it moves it whole, keeping what is
  picked, and a press that does not move lets it go. Ends snap as the playhead does, to whole frames. It is drawn on the
  ruler and behind the lanes as a band. With loop on, playing loops it; export can take only it. It is the device's,
  not the document's. The ruler's own press still moves the playhead ([§7.10](#playhead)).

### 7.6 Keys

<a id="keys"></a>

| Key                   | Does                                                      |
| --------------------- | --------------------------------------------------------- |
| Space                 | Play, pause                                               |
| ← → / Shift           | One frame / ten                                           |
| ↑ ↓                   | Previous, next edit point                                 |
| J K L                 | Back, stop, forward                                       |
| B                     | Split at the playhead                                     |
| Delete / Shift+Delete | Delete / ripple delete (tracks)                           |
| ⌘/Ctrl+D, C, V        | Duplicate, copy, paste                                    |
| ⌘/Ctrl+Z, Shift+Z     | Undo, redo                                                |
| ⌘/Ctrl+G, Shift+G     | Group, ungroup layers                                     |
| S                     | Snapping                                                  |
| N                     | Magnetic main track (tracks)                              |
| I, O                  | Work area in, out                                         |
| = - \                 | Zoom in, out, fit                                         |
| Alt+[ / ]             | Trim the picked elements' head / tail to the playhead     |
| [ / ]                 | Move the picked elements' start / end to the playhead     |
| Esc                   | Cancel the gesture, then let the pick go                  |
| A / Shift+A           | Pick everything from the playhead on / on this track      |
| Alt+← → / Shift       | Nudge what is picked a frame / ten                        |
| ⌘/Ctrl+Shift+[ / ]    | Ripple trim the picked clip's head / tail (tracks)        |
| ⌘/Ctrl+Shift+V        | Paste and insert at the playhead (tracks)                 |
| E / X / T             | Select, Blade, Ripple trim tool (tracks, [§7.8](#tools))  |
| ⌘/Ctrl+← →            | Pick the clip before / after on its track (tracks)        |
| Alt+↑ ↓               | Pick the nearest clip on the track above / below (tracks) |

Whoever has the focus keeps its own keys (`studio/shortcuts.ts`). The table is MOGA's own preset; on track
compositions 剪映's is the default ([below](#key-scopes)).

<a id="keyboard-reach"></a>
**Every clip by keyboard, and said** (_#2439, 2026-12-22_). The pick steps one clip at a time: to the clip before or
after on its track, or to the nearest clip (by the picked one's start) on the next track up or down that has one; with
nothing picked it starts from the playhead on track 1. The playhead goes to the newly picked clip's start, so the preview
shows it, and a locked track is passed over (`studio/features/timeline-step.ts`). MOGA's preset and 剪映's bind them to
⌘/Ctrl+← → and Alt+↑ ↓. 剪映 has no key to pick one clip, but its preset is where track compositions start, so it keeps
MOGA's keys here (said in its `notes`), the one place it takes a key 剪映 does not have: without them a person on the
keyboard could not reach a clip at all. Premiere Pro, DaVinci Resolve and Final Cut Pro leave them unbound: Premiere moves the picked clip to the track
above or below on Alt+↑ ↓, and the other two were not confirmed to leave these keys free, so a person coming from them
keeps what their hands expect and sets the keys in Settings. For a screen
reader each clip is named by its name, track and time, with what is off about it (hidden, own sound off, locked), and is
`selected` while picked (`clipWords`, `timeline-looks.ts`). A key that changes what a person cannot otherwise hear says
it, through NSH's `announce` and only while a screen reader runs: the clip it picked, snapping on or off, the tool it
chose (the magnetic main track already tells it). Each timeline edit that succeeds is said by its operation's word, the
one the history shows (`op.<name>`; `studio/features/timeline-say.ts`). The work is done where the change is made, not
in an effect watching signals (design lint `effect/nsh`).

<a id="key-scopes"></a>

**Scopes and presets** (_#2167, 2026-12-19_). Each key applies in one scope: everywhere (play, undo, panels, the
preview's tools), on a track composition, on a layer composition, or over the graph view (`studio/key-presets.ts`). An
editing action has a key in each kind of composition, so the same key can do one thing on tracks and another on layers.
When a key is pressed, the graph view (when it is here) decides first, then the open composition's kind, then
everywhere. J goes backward a frame each frame's time while paused (the stage plays forward only), K stops, L plays.

- Settings › 快捷键 lists 通用, 轨道合成, 图层合成 and 节点图, with a search and a reset per action. A key may be bound
  once per scope, and a key set by hand is refused when another action has it in the same scope or everywhere.
- Presets are data, one file each under `studio/presets/keys/`: 轨道合成 picks MOGA, DaVinci Resolve, Premiere Pro,
  Final Cut Pro or 剪映 (CapCut), 图层合成 picks MOGA or After Effects, each read from the product's own keyboard reference for the actions MOGA has (an
  action the product has no key for stays unbound). A preset may take a key from everywhere in its scope, saying so in
  `over` (Premiere's Ctrl/⌘+K splits on tracks, where elsewhere it opens the palette); Settings says so under that key.
- A person's own keys (`moga.keys`, `scope:action`) sit on top of the chosen preset (`moga.keys.presets`), both on this
  device, and survive switching preset; 恢复为预设 clears them for that scope. Keys set before scopes apply in every
  scope of their action.
- Quick track edits from the playhead (_#1890_, `studio/features/timeline-quick.ts`): pick forward (on every track, or
  the picked clip's), pick what is under the playhead, nudge, ripple trim to the playhead, paste with insert, and
  Insert gap, which opens one second at the playhead on the picked clip's track (else the bottom one) and every track
  that syncs, a clip it falls inside cut there (`insert_gap`, one change). Each is a key action; Insert gap has no key
  in MOGA's preset and is the timeline's button. Trimming to the playhead comes in the two kinds editors have, on
  their keys: a plain trim leaves a gap (Alt+[ / ] as in After Effects, Shift+[ / ] in DaVinci Resolve, Ctrl+Alt+Q / W
  or Option+Q / W in Premiere Pro), a ripple trim closes it, what follows moving with the edge (⌘/Ctrl+Shift+[ / ] as in
  Resolve, Q / W in Premiere). MOGA's preset keeps both on Resolve's and After Effects' keys, so no key a person knows
  from one of them closes a gap they expected to stay. Final Cut Pro trims on Option+[ / ] and 剪映 on Q / W (向左 /
  向右裁剪), both plain.
- 轨道合成 starts on 剪映's preset until a person picks one (the editor most of them come from, so no key they press
  there is one MOGA made up); 图层合成 starts on MOGA's. An action 剪映 has no key for (J K L, I / O, ripple delete,
  nudge) is unbound there until set in Settings or another preset is picked. Choosing the default again stores nothing.
- 剪映's preset is its own default panel (A select, B blade, ⌘/Ctrl+B split, Q / W trim, N snapping, P main track
  magnet), not a key MOGA made up. Setup's 「沿用你熟悉的剪辑软件的快捷键」 offers MOGA, 剪映, Premiere Pro, DaVinci Resolve,
  Final Cut Pro and After Effects, sets both scopes from it, and sends the answer as `editor_chosen` only when the
  person agreed to share usage data.
- `test/key-presets.test.ts` checks every preset: only MOGA's actions, all of a scope's listed, keys the keymap reads,
  and no clash where scopes meet on any platform.

### 7.7 Across compositions

Copy and paste work across compositions. Dragging clips onto another tab's name opens it after a moment and drops them
there (a copy; Alt moves). Last in phase 1.

### 7.8 The panel's parts

<a id="anatomy"></a>
_Decided 2026-12-12, from the requester's notes on prototypes A–D; the look is D (A's layout, M3E, C's colours)._

Everything from here to [§7.17](#middle-ellipsis) holds for both kinds of composition unless it names one: a track's
header renames with a double press and cuts its name in the middle as a layer's does, and both have the same playhead, gestures and number fields.

```text
┌ panel header ─────────────────────────────────────────────────────────────┐
│ [icon] 时间线   [timecode field] [s|f]                      [snap] [＋]     │
├ search field ────────────┬╎┬ time ruler ───────────────────────────────────┤
│ timeline row header      │╎│ lane                     ▼ playhead head      │
│ ▸ [type icon] name  [◆2] 👁 ◎ 🔒 🔊 │╎│ ▓▓▓▓ layer bar ▓▓▓▓      │ playhead line │
│   ‹ ◇ ›  Position                     │╎│      ◆      ◆            │               │
├ bottom bar: [👁] [▣] ─────┼╎┼ [══ time scrollbar ══]   [−] ━━●━━ [＋] [⛶] ──┤
└──────────────────────────┴╎┴───────────────────────────────────────────────┘
                            └ header gap
```

- **Panel header.** First the panel's icon and its name, as on every panel; then the **timecode field**: the playhead's
  time, which a press turns into a field (`1:05`, `35f` or `35` in the shown unit; Enter goes there, Esc puts it back), and
  beside it the switch between seconds and frames (this device). Then snapping and ＋. No words that explain.
- **Search field.** In the panel header, right after its title; the magnet and the add button sit at the header's right
  end (_Vain, 2026-12-17_). It filters rows by name as it is typed (a layer group stays while one of its layers
  matches); on a track composition it dims the clips that do not match instead.
- **Column heads.** Above the row headers, left of the time ruler: each switch column's icon over it, the state
  switches at the left and a TSX composition's 3D, motion blur and parent at the right ([§7.12](#row-header)).
- **Time ruler** (时间标尺). The strip of times along the top of the lanes ([§7.10](#playhead)).
- **Header gap.** The 8 px between the row headers and the lanes. Dragged sideways it sizes the row headers (200–520 px,
  this device).
- **Bottom bar** (_Vain, 2026-12-17_, #1827). Fixed along the panel's bottom, as After Effects has it. Under the row
  headers, a button with its icon and name for the switch columns (visible, solo, lock, sound, a track's sync) and one
  for a TSX composition's property columns (3D, motion blur, parent); each opens a list to tick the columns that show,
  one by one, their heads with them. By default only visible and sound show (and a track's sync): most people use no
  other (this device). Under the lanes, a
  scrollbar over the composition's time whose thumb is the stretch shown (dragged, it scrolls; a press beside it
  centres the shown stretch there), then zoom out, the zoom slider (fit to 32 px a frame, each step the same factor),
  zoom in and fit ([§7.16](#gestures)).
- **Look.** Corners 2 px or none; no borders: parts are told apart by their surface tone; a bar is its layer label
  colour's container tone with the ink for its name.
- **Self-explaining.** No line on the panel says what a gesture does (松手写入 and the like). A control says what it is
  by its icon and its tooltip, and what it does by doing it; anything more opens on hover or press (progressive disclosure).

<a id="tools"></a>
**Editing tools** (_2026-12-19_, #2169). On a track composition the panel header holds, after the search field, the
tools and then the actions (`studio/features/timeline-tools.tsx`); a layer composition keeps its own header. One tool is
on; it says what a press or a drag on a clip does, and the pointer over a clip shows it ([§7.9](#cursors)):

| Tool         | A press or drag on a clip                                                                   | MOGA | Premiere Pro | DaVinci Resolve |
| ------------ | ------------------------------------------------------------------------------------------- | ---- | ------------ | --------------- |
| Select       | moves and trims, as before; a held Alt slips, Ctrl/⌘ inserts or ripples, for that drag only | E    | V            | A               |
| Blade        | splits the clip where it is pressed (`split_element`)                                       | X    | C            | B               |
| Ripple trim  | an edge drag ripples what comes after on the tracks that sync                               | T    | B            | T               |
| Slip         | a sideways drag moves the clip's source under it                                            | —    | Y            | —               |
| Pick forward | picks every clip from where it is pressed on; Shift: that track only                        | —    | A            | —               |

The actions after them work on the picked clips or at the playhead: split, ripple delete and insert a gap
(`insert_gap`, [§7.6](#keys)). The header keeps to these common tools and edits (_VeReach, 2026-12-20_): Slip and Pick
forward show there only while one is on (its key turned it on), and splitting a video's sound off stays in the clip's
menu and its key action. Each tool and action says on hover what it does and its keys: a tool's are the keys that switch
to it, and one without keys says where to set some. MOGA's preset gives the three common tools letters no other action
uses there (A and B already pick forward and split). When the header is narrow the actions fold into More first, then
the tools. Roll and slide are left out: they move the cut between two clips, an edit few people reach for.

### 7.9 Pointer shapes

<a id="cursors"></a>

Every shape comes from `studio/ui/cursors.ts`, by its rule there; the timeline adds the trim edges.

| Under the pointer                                    | Shape                                                                               | Press and drag                                                 |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Header gap                                           | column resize (`DIVIDER`)                                                           | sizes the row headers                                          |
| A layer bar's or clip's head or tail (6 px grip)     | trim edge: `[` or `]` with arrows (new `trimCursor(edge)`, `ew-resize` until drawn) | trims that edge ([§6](#held))                                  |
| A layer bar's or clip's body                         | open hand, closed while held (`dragCursor`)                                         | a click picks it; a drag moves it                              |
| The same with Alt, on an element that plays a source | slip                                                                                | slips it                                                       |
| A keyframe                                           | open hand (`dragCursor`)                                                            | a click picks it; a drag moves the picked keyframes            |
| The playhead's head or line                          | column resize (`DIVIDER`)                                                           | moves the playhead                                             |
| Time ruler                                           | open hand, closed while held (`scrubCursor`)                                        | a press puts the playhead there; held, it scrubs               |
| A track's foot (track compositions)                  | row resize (`ROW_DIVIDER`)                                                          | sizes that track's height                                      |
| Empty lane                                           | arrow                                                                               | a click lets the pick go; a drag boxes ([§7.1](#interactions)) |
| A locked layer or track                              | arrow; the grips do not show                                                        | nothing                                                        |

Grips win over the body, the playhead's line wins over a bar, and a keyframe wins over the bar it lies on.

<a id="halves"></a>
**A clip's halves** (_VeReach, 2026-12-19_, after Avid Media Composer's Smart Tool: red over, yellow in). On a track
composition with the Select tool, a clip on a lane at least 28 points high says by where it is pressed what a drag does
(`studio/features/timeline-halves.tsx`):

| Pressed in            | Tint under the pointer | A drag                                                                                | Operation                   |
| --------------------- | ---------------------- | ------------------------------------------------------------------------------------- | --------------------------- |
| The body's upper half | label red              | moves it over what it lands on, trimming or taking that out; the gap it leaves stays  | `move_elements` `overwrite` |
| The body's lower half | label amber            | moves it plainly: it stops against the clip it runs into, and the gap it leaves stays | `move_elements`             |
| An edge's upper half  | label red              | trims the clip alone, stopping at its neighbour                                       | `trim_elements`             |
| An edge's lower half  | label amber            | ripples: what comes after moves with the edge                                         | `trim_elements` `ripple`    |

Ctrl/⌘ held inserts a body drag where it lands, from either half, pushing what is there later; on an edge it turns the
trim into the other half's. Onto the magnetic main track a drag always inserts. The gap a move leaves closes only when
it leaves the magnetic main track (track 1 with N on); everywhere else it stays, and a plain move or an overwrite moves
no other track. Tracks that sync move only with a ripple edit (an insert, a ripple delete, closing gaps, a ripple trim);
one that would make them run into a clip is refused, saying which clip on which track is in the way
(`timeline/ripple_blocked`). Alt still slips, and the Ripple trim tool ripples at both halves. Where an insert lands is
read on the track as it was: dropped past its own end, a clip taken out of the magnetic main track lands its length
earlier, so the drop point the person sees is the edit point it goes to. _Changed 2026-12-23 (Vain, #2461)_: the lower
half inserted and closed its gap on every track that syncs, like Avid's yellow Extract/Splice-in, so a drop into an
empty place was refused when a syncing track could not close up. Avid keeps sync there by leaving filler rather than
moving other tracks, and DaVinci Resolve's plain drag overwrites; a plain move that stops at its neighbours is the
simplest rule that never refuses a drop into empty space. Halves start on under MOGA's and 剪映's track keys, including when no preset is chosen. They start off under
Premiere's, Resolve's and Final Cut Pro's. An explicit choice in Settings › 快捷键 stays on this device across preset
changes, even when it matches the current default. With them off, a drag stops
against its neighbours and Ctrl/⌘ inserts or ripples, as before. The pointer keeps its shapes: NSH has no coloured
cursors yet, so the half says what it does by its tint before the press. Roll (Avid's dual roller at the cut between two
clips) stays out, as for the tools ([§7.8](#tools)).

On the frame the pointer keeps the arrow, except over a picked element's transform box ([§7.19](#transform-box)): a
scale handle shows the resize arrows the way it pulls as the box is turned (`resizeCursor`), and the turn handle or the
ring just outside a corner shows the open hand, closed while turning (`turnCursor`), until NSH has a turning shape.

### 7.10 Playhead and time ruler

<a id="playhead"></a>

- **Drawn** as WeftCut draws it (MIT): a head (a short cap and a pentagon) on the time ruler and a line one device pixel
  wide down the lanes, both snapped to device pixels at the start of the shown frame. Only the line: no band or
  tint beside it, however far in it is zoomed.
- **Moved** by dragging its head or its line, by a press on the time ruler (it goes there, frame-exact, the frame under the
  pointer) and on along while held, by the timecode field, and by the keys of [§7.6](#keys). It snaps to keyframes and
  edges while snapping is on. A press on an empty lane does not move it ([§7.1](#interactions)).
- While playing, the view pages with it until the person scrolls ([§7.5](#moving-around)).

<a id="cache-bar"></a>

**Cache bar** (缓存条, _added 2026-12-12, removed 2026-12-17_). It showed which frames the DOM stage had baked. The
desktop preview is now drawn natively by the engine, so the bar went with the DOM stage's
[baked frames](studio.md#baked-frames); the engine's own frame cache (#2094) shows no bar yet.

### 7.11 Beyond the composition's time

<a id="beyond"></a>

- **A layer may start before 0 and end after the composition's end.** A 10 s layer at `start: -2s` shows its own 2 s at
  the composition's 0. `I1` becomes `start < end` (with `0 ≤ in`); what lies outside `[0, duration)` is never drawn or
  heard. The lanes scroll a little past both ends so such a bar is seen, and its part outside is drawn on the lane's
  outside tone. Past the end, the lanes and the ruler run on to the last clip's end, so a clip moved or trimmed
  wholly past the end is still seen and dragged back: the zoom that fits the composition stays (it does not jump as a
  clip goes out there), and the scrollbar shows and scrolls to the rest; what lies past the end is drawn under the
  outside tone (`PastEndBand`), and the playhead and the work area stay in the composition. At minimum zoom a scroll
  away from zero still leaves Fit the whole composition available. Playback follows an offscreen playhead again on the
  next play, including at that zoom.
- **Source range.** Unchanged from [§7.4](#interactions): a composition, video or sound layer shows its whole source,
  the part it plays solid and the rest translucent (a nested composition B of 0–10 s used for its 2–3 s at A's 4–5 s
  shows 2–3 s solid at 4–5 s, and B's 0–2 s and 3–10 s translucent either side).
- **Keyframes outside the layer.** Allowed, before its start and after its end, and at negative times of the
  composition: they shape the curve into what plays (as in After Effects) and `I3` keeps them. They are drawn faded
  and are moved, pasted and picked like any other, on a layer as on a track's clip (`move_keyframes` and
  `paste_keyframes` take them there; no keyframe is added at a cut or at the start for them).
- **Sticky name.** When a bar's head is scrolled off the left of the lane, its name (and type icon) stays at the lane's
  left edge, inside the bar, until the bar's tail pushes it out (as Notion's timeline does).

### 7.12 Timeline row header

<a id="row-header"></a>

One per row, left of the lanes, from left to right (_decided 2026-12-17 by Vain, prototype A of #1814, as After
Effects lays it out_). Rows are 4 px apart: each row's header and lane take 32 px with 2 px above and below, its lane a
track of its own (`surface-container` at 60%), so neighbouring bars never touch.

- **Layer row switches**, four fixed columns at the row's left so they line up down the panel: visible (eye), solo,
  lock, sound. A layer without sound leaves the last one empty. They are written in the document and act on renders
  and exports as on the preview (what is seen is what is exported):
  - `off`: not drawn, not heard. `solo`: while any layer of the composition is solo, only solo layers are drawn and heard.
  - `locked`: refuses every edit to the layer (`I7` for layers), and does not change the picture.
  - `muted`: its sound is not heard ([own sound](#own-sound)).
  - A drag down one column sets the same switch on every row it passes, as in After Effects.
- The row's step in for each element it is in (a composition in TSX), then the **chevron** (`chevron-right`,
  `chevron-down` when open; every collapsible in the Studio uses the chevron). Opens the layer to a keyframe row for
  each value it can animate ([§7.13](#keyframe-rows)), and a group to its rows.
- **Type icon** in its **layer label colour**: the icon of the element's kind (as on the preview's tabs), its ink the
  element's `label`, else its kind's (`KIND_LABEL` in `core/labels.ts`; a composition in TSX names its kind by tag,
  `TAG_KIND`, and a group, a camera, a null and a layer's Draw and Output are drawn neutral, `NEUTRAL_TAGS`, in the
  secondary container). A press opens the eight labels to pick from (`set_layers { label }`). No coloured square and
  no type in words.
- **Name.** One line, always; too long, it is cut in the middle (`intro-title…final.mp4`) so its start and end both show
  ([§7.17](#middle-ellipsis)). A double press renames it in place (Enter keeps, Esc puts it back), as `edit_elements { name }`.
- **Keyframe chip.** Shown only when the layer has keyframes: the keyframe icon and how many of its values have keyframes;
  its tooltip says both counts (2 个属性 · 8 个关键帧). A press opens the layer to those values' keyframe rows only (After
  Effects' U); a second press closes them. The chevron still opens every value.
- **Property switches** of a layer in a composition in TSX, right-aligned in fixed columns: 3D, motion blur, parent
  ([camera](camera.md)). A group has none: it is a folder of rows
  ([tsx-expressions](tsx-expressions.md#layers-and-nodes)). Its bar, open or folded alike, carries its members' spans as
  thin stripes in their colours, and a double press on it folds or opens it, as its chevron does.

A track's header (track compositions) has no type icon, since a track holds anything (_decided 2026-12-12 from the
[E prototypes](https://claude.ai/artifact/6ghqdAobFnamyWCgmaTb3p): E1_): its **number** (from the bottom) in a chip,
its **name** (untitled: 轨道, dimmed; renamed in place by a double press, `set_track { name }`), and five switch columns
with the track's own fields: visible (`off`), solo, lock, sound (`muted`, every track has it: any track may hold sound),
and **sync** (link / unlink: whether ripples and inserts move it). A drag down a column sets every track it passes in one
`set_track`. All five show by default on a track composition, always in view as Resolve and Premiere keep them (a layer
composition shows visible and sound by default); each kind of composition keeps its own column picks on the device.
A track tall enough for a second line (the large size) shows its **volume** there: a number in decibels from silent
(−∞) to +6 dB, dragged across or typed in, with a button back to 0 dB while it is set elsewhere, written when let go as `set_track { volume }`, a gain from 0 to 2
that every sound on the track is multiplied by after its own volume, keyed or still (`<Track volume>`, TSX only), so the export hears it too. It is a number and not a fader, and that line
holds no speaker: the mute is the switch above it, and beside it is the track's **level meter**, as Resolve's mixer and
Fairlight show beside their faders: how loud the track is at the playhead in dBFS (green, amber from −12, red from
−3, the last second's highest marked), playing, paused or scrubbed. It reads the peaks the waveforms draw, each clip's
over the moment before the playhead at its own volume and the track's, the clips summed as uncorrelated sounds, and
nothing when the track is muted or another track's solo silences it. It does not listen to the sound played: the
preview's sound is mixed into one output in the stage, the app or the desktop's player, and none of them can say what
one track adds. Its right-click menu adds a track above or below it, moves it up or down (what is on it goes with it), and
deletes it: at once when empty, after asking (saying how many clips go with it) when not; a locked track and the last
track cannot be deleted.

A track composition has the layer timeline's tools too (issue 2168). A press on a track's name picks the track (shaded
`secondary-container`; picking a clip lets it go). A track's height is small, medium or large (24, 32 or 64 px; large
unless set), from its menu or by dragging its header's bottom edge; it is a view setting kept on this device per
composition and track, not in the project. A clip's right-click menu has split at the playhead, trim the head or tail
to the playhead, copy, duplicate, rename, a label, hide or show, open its composition (a nested one), freeze, its
sound entries, ripple delete and delete, each acting on that clip as the matching key does. With several clips picked
and the menu opened on one of them, what does the same to each acts on all of them in one change: copy, duplicate, the
label, hide or show, its own sound off or on, separate audio, ripple delete and delete (#2998); a locked clip among them
keeps its label and switches. The label pressed on a layer's own row goes to the picked layers the same way, and to that
row's layer even when it is locked. Search keeps every track
and dims the clips it does not find, as it dims hidden clips; a clip's source span shows only while its edge is
dragged.

### 7.13 Keyframe rows

<a id="keyframe-rows"></a>

- **What they are.** Under an open layer, one row per value it can animate (position, scale, rotation, opacity, its
  params…), in the order of its tab; values with keyframes first when opened by the keyframe chip. The lane draws the
  value's keyframes, and a faint line between two keyframes.
- **On a track.** A track opens the clip picked on it (its chevron and keyframe chip appear with the clip's name once
  one is), keyed by the clip's element, so another clip picked there shows its own rows and none picked shows none.
  The rows' lanes move with the clip while it is dragged. A keyed clip carries its own keyframe chip at its bottom
  right (`RowClip.keys`, hidden on a clip too short to hold it): pressed, the clip is picked and its track opens the
  values with keyframes. Its keyframes are not drawn on the closed clip: diamonds along every clip told little and
  crowded the lanes. Everything else here works on them as on a layer's. The nodes written inside the clip (a
  layer's shapes and effects, a sound's effects) follow its own values, each a group under its name and icon with the
  values it has to show (`RowClip.nodes`); a group is open when only keyframed values are shown, closed until pressed
  when every value is, and the clip's chips count its nodes' keyframes with its own.
- **Their shape.** As in After Effects, a keyframe is drawn in two halves: the left one for how the value moves into
  it, the right one for how it moves out of it (`core/key-shape.ts`). Each half is a point where the curve meets it at
  speed (linear), a notch where the curve comes to rest there (eased: an ease-in, an ease-out at that end, a spring, the
  default), a flat side for hold and a round side for smooth (auto Bézier); whether a curve is flat at an end decides,
  so an ease-in leaves its first keyframe eased and reaches its second at speed. A first or last keyframe, with one
  curve, has it on both sides. The left half is drawn in full and the right one lighter, every corner a little rounded
  (M3E), in the timeline's rows and on the preview panel's keyframe row alike; the person picked this from the
  prototypes.
- **Their header.** Indented under the layer, the value's name and its current value as a number field, then, instead
  of layer row switches: `‹` (previous keyframe of this value), the **keyframe toggle** (filled when a keyframe sits at
  the playhead, hollow otherwise) and `›` (next). An arrow with nothing that way is dimmed.
- **Add.** The keyframe toggle at the playhead (`set_param { t }` with the value there); changing the number field, or
  the value on the frame, while the value has keyframes (a keyframe at the playhead, as `transform_elements`); a first
  keyframe needs the toggle, so a value without keyframes is changed as a whole.
- **Delete.** The filled toggle; Delete with keyframes picked; the popover's delete (`delete_keyframes`).
- **Move.** Drag the picked keyframes (`move_keyframes`), snapping to the playhead, edges and other keyframes; Alt+drag
  copies them (`move_keyframes { copy: true }`).
- **Pick.** On the timeline a click picks a keyframe and does not move the playhead; Shift/Ctrl/⌘ add to it; a box on
  the lanes picks the keyframes inside, across values and layers; a value's name picks all its keyframes. On the preview's play bar a press on a keyframe goes
  to its time.
- **Value popover.** Resting on a keyframe opens, after a moment, a small popover over it: the value as a number field
  (typed or scrubbed, [§7.14](#number-field)), its ease, and delete. It writes on the keyframe's time, whatever the
  playhead. Moving the pointer away closes it unless it has the focus.
- **Their actions on the pick toolbar** (_changed 2026-12-16_, #1653). With keyframes picked, the pick toolbar
  ([feedback §9](feedback.md#pick-toolbar)) carries their actions before 批注 and 引用: eases of the catalogue
  (`ease_keyframes`), the curve area (opens the [curve area](studio.md#curve-area) for the picked values under the
  lanes), copy, delete. The toolbar that floated over the lanes for two or more is gone: one toolbar for every pick.

### 7.14 Number fields

<a id="number-field"></a>

One number field everywhere (keyframe rows, the value popover, the panels): `NumberField` in `studio/ui/scrub.tsx`.
A drag across it steps the value (the sideways arrows), a press types into it, Shift steps ten times, Alt a tenth; held
as [§6](#held) and written once.

### 7.15 Layer group

<a id="group-layer"></a>

- **Layer group (图层组).** A `<Group>` is a row of the composition's tree: its layers are under it while it is
  open, and closing it changes only this device's view. Each layer keeps its own timing, keyframes and stacking
  position. A [node section](graph-view.md#node-sections) organizes the graph view.
- **Time and switches.** Its clip spans the earliest member start to the latest end; its header has a row's switches.
- **TSX contract.** A `<Group>` can hold layers and other layer groups. Its own fields are `id`, `label` and the
  switches `off`, `solo`, `locked` and `muted`. It contributes no time, transform, effect or place in the stack.
  See [layers and nodes](tsx-expressions.md#layers-and-nodes) for what older visual uses became.
- **Operations.** `group_elements { elements, name? }` makes the selected layers adjacent above the topmost
  selection. `ungroup_elements { group }` keeps each layer where it was. `set_group { group, name?, label? }`
  edits the folder. Use ⌘/Ctrl+G to group layers and ⌘/Ctrl+Shift+G to ungroup them.

### 7.16 Trackpad and mouse

<a id="gestures"></a>

| Gesture                             | Does                                                    |
| ----------------------------------- | ------------------------------------------------------- |
| Trackpad pinch, Ctrl/⌘ + wheel      | zooms time about the pointer (the frame under it stays) |
| Two fingers sideways, Shift + wheel | scrolls time                                            |
| Two fingers up and down, wheel      | scrolls the rows                                        |
| Alt + wheel                         | sizes the rows (track compositions: the track under it) |
| `=` `-` `\`                         | zoom in, out, fit                                       |

Zoom is limited from the whole composition to 32 px a frame (_changed 2026-12-17_, #1827: no margins, so nothing
outside the composition shows). One view (`studio/features/timeline-view.ts`) holds it for this device: the ruler, the
range bar, the lanes and the curve plots under them all draw time from it. A wheel only listens around
the rows' scroll, so up and down still scrolls the rows natively.

### 7.17 Names cut in the middle

<a id="middle-ellipsis"></a>

Names of rows, bars and files cut in the middle, keeping the start and the end (a file's extension and a numbered
take both show). The name is measured once, laid out unseen beside the row with the panel's font, and the row's room on
every layout; cutting is arithmetic on the two at the name's mean character width (`studio/ui/middle-text.tsx`), so it
needs no canvas and works on every target the Studio runs on. [Pretext](https://github.com/chenglou/pretext) measures
per character and would cut closer, but it needs a canvas the desktop targets do not have. The full name is the
tooltip.

### 7.18 Interpolation still to settle

<a id="interpolation"></a>

Checked against an analysis of another editor's keyframes (hold, linear, smooth, bezier; auto, clamped and free
handles; spatial position paths; presets that overshoot). What MOGA has today and what the keyframe tracer bullet
settles first:

| There                    | MOGA now                                                                               | To settle                                                                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Linear                   | `{ linear }`                                                                           |                                                                                                                                                                                |
| Bezier, free handles     | `{ bezier }` per stretch ([speed curve](../../GLOSSARY.md)), handles in the curve area |                                                                                                                                                                                |
| Presets that overshoot   | springs and named curves (`outBack(1.4)`), checked by lint `motion/overshoot`          |                                                                                                                                                                                |
| Hold                     | none (`steps(1)` jumps at the stretch's middle, not at its end)                        | an ease `hold`: the value stays until the next keyframe, its diamond drawn square                                                                                              |
| Smooth, auto and clamped | none: each stretch eases on its own, so speed can jump at a keyframe                   | an ease `auto` whose handles come from the neighbouring keyframes as After Effects works them out (continuous speed), and `clamped`, which never passes the values either side |
| Spatial position paths   | `x` and `y` keyframed apart, so a move between two points is straight                  | a curved path for position with its own handles on the frame, kept apart from the speed along it                                                                               |

The keyframe value popover ([§7.13](#keyframe-rows)) and the floating toolbar offer the eases this table ends with.

### 7.19 The transform box on the frame

<a id="transform-box"></a>

The picked elements are changed on the frame as After Effects' selection tool changes layers. One picked element shows
its own box as drawn (turned and scaled with it, through a camera too), eight scale handles and its anchor; several
share one box around them all, with their own boxes drawn thin inside. A drag on an element moves it, snapping its
edges and middle to the frame's and to the other elements' (a dashed line shows each) while snapping is on
([§7.2](#snapping), one switch for time and space as in After Effects), ⌘ or Ctrl held as the move begins doing the other
for that drag (After Effects and Photoshop flip snapping with it), Shift keeping to one axis; a
corner handle scales evenly from the one across from it (`scale`; Alt: from the middle), Shift on it freely (both
stretches, `scaleX` and `scaleY`), and a side handle stretches that one axis (`scaleX` or `scaleY`), along the element's
own axes (several picked: each along its own); the turn handle (a ring on a stem 24 pt above the middle of the top edge,
square to it, as Figma and Keynote draw it) or just
outside a corner turns it around its anchor, several around their box's middle (Shift: steps of 15°); ⌘ or Ctrl on the
anchor moves the anchor alone (Pan Behind), so nothing moves on the frame. A thin box (a line of text) drops the handles
too near its middle, so a drag on it still moves it. While dragging, the stage draws the change tuned, not written
([§6](#held)); letting go writes one `transform_elements` at the playhead, one undo.

The picked elements go back to the frame's middle with ⌘ / Ctrl + Home (After Effects' Center In View) or the pick
toolbar's crosshair, across alone with Alt + H and down alone with Alt + V (Figma's align, which with one element picked
aligns to the frame). Their box as drawn is centred, so a turned or scaled element looks centred, and it is written as a
drag would be: one `transform_elements` move at the playhead (`centreMove`), one undo.

<a id="fit-to-frame"></a>

Each picked element is sized to the frame and centred with After Effects' three Fit to Comp keys, which MOGA's keys
keep (everywhere, so a track composition's clip fits too): ⌘ / Ctrl + Alt + F stretches it to fill the frame, its x and
y scaled apart (`scaleX`, `scaleY`); ⌘ / Ctrl + Alt + Shift + H and + G scale it evenly until it is as wide or as tall
as the frame, its shape kept (`scale`). Each element is fitted by its own size as drawn, along its own axes (a turned
element's own width, as After Effects does), about its box's middle, which goes to the frame's (`fitChange`). Picked
together, each gets its own change, so `transform_elements` takes `each` (by element, its own move, scale, stretch and
pivot): still one change, one undo. A JSON composition has no `scaleX`, so stretching to fill is a TSX composition's.

What the box is drawn from is the preview renderer's, behind one interface (`core/preview-boxes.ts`): `boxes(t, ids)`
answers each element's local box, anchor, `matrix` (local pixels to frame pixels; only the best fit under perspective,
`flat` says which), `quad` (the corners, exact) and `parent` (the space its x and y are in, a camera's at its depth, to
the frame), and `hit(t, x, y)` the elements under a point as drawn. The engine answers it (`Comp::boxes`,
`Comp::hit`); the gestures (`core/transform-gesture.ts`) and the box (`studio/features/transform-box.tsx`) ask only it.

### 7.20 The motion path on the frame

<a id="motion-path"></a>

As in After Effects: for the one picked element whose `x` or `y` has keyframes, the frame shows the path its anchor
travels from its first keyframe to its last, a dot at every frame (close together where it moves slowly, apart where
fast) and a square at each keyframe, filled when the playhead is on it. A square pressed (before the transform box takes
the press) and dragged moves that keyframe's place: the path bends to it while dragged, and letting go writes one
`transform_elements` at the keyframe's time, one undo. A value with keyframes gets its keyframe there moved; one without
(only `x` keyed, say) moves where it rests, so the whole path shifts on that axis.

The path is worked out from the element's values over time, mapped into the frame by the renderer's box at the playhead
(its parent space and where its anchor is drawn): a parent or camera that moves over time is taken as it is at the
playhead. Not yet: a path for a value moved by a preset, several picked elements at once, and curved paths with their
own handles (spatial tangents, [§7.18](#interpolation)), which come with the wgpu position model (`position` keys with
`path: { in, out }`).

### 7.21 Comparing two versions

<a id="compare"></a>
_Accepted 2026-12-26 (#2983)._

While its tab compares two versions ([studio §12](studio.md#compare-mode)), the panel shows the rows of the version
after the change, with what the change took out at its old place (`timeline_rows` at both versions,
`studio/features/compare-rows.ts`). It only reads: no lane drag, switch or add, and a key that edits says why it does
not. Leaving the comparison brings the project's rows back.

- **What is marked.** Each layer row or clip has a badge, its icon and colour the kind of change: 改动, 新增, 删除 or 顺延.
  The bar keeps its label colour, so a change never hides which element it is, and says after its name what changed
  (`入点 −0.6s`, `字号 120→168`, `里面 3 处改动`, `轨道 文字→标识`). What was taken out is red, hatched and struck through. A
  clip put on another track is one change, though the file has it deleted on one track and added on the other.
- **Shifted (顺延).** Time put in or cut out moves everything after it. Those clips did not change by themselves, so they
  are counted apart, are not stepped through and are not marked until 顺延 is pressed. The shifts are read off the two
  versions' clips (`core/time-shift.ts`): what stands after a moment moved by one amount, no later clip on the same tracks stayed, and something accounts for the
  amount: a clip added, taken out or trimmed there, the composition's length, or on tracks two clips that moved together. `changes` says them too (`shifts`, and `follows` on a
  unit), so an agent tells the same story.
- **Two drawings**, picked in the header and kept for each kind of composition on the device: one row, with the old place
  as a thin rail over the bar (layers at first: they are many rows), or two rows, before over after (tracks at first:
  a track holds several clips, whose old places would run into each other on a rail).
- **Only changes (只看改动)**, on at first. Layers leave the other rows out and say how many; tracks stay whole and dim the
  other clips, as a search does, since a clip is read by its neighbours.
- **Stepping.** ‹ and › (and the keys that go from clip to clip) go through the changes in time order. The playhead
  goes where the two sides differ, and playing can repeat that stretch.
- **By content (按内容对齐)**, on when time was put in or cut out. The before frame waits while the after frame plays what was
  put in, and skips what was cut out, so both sides show the same content under one playhead; old places are drawn
  where that content is now. Off, both sides play at the same clock time. _Replaces 对齐改动段, which moved the whole before
  side by one amount and lined up only one place._
- **Both ways.** The row under the pointer or picked is outlined on both frames, a shifted or unchanged one too. A press on
  something drawn on either frame picks its row and scrolls to it.
- **Values.** A row's chevron lists only the values that changed, before struck through and after, with the keyframes of
  both sides (hollow before, solid after). 撤回此改动 at its end takes back that change alone. A composition placed here
  whose inside changed opens in its own tab under the same comparison.

Why the panel and not a list beside the frames: when a change moves things in time, where it was and where it is can only be
seen on the clock both frames play by.

Enforced by: [the panel](../../studio/test/compare-timeline.test.tsx), [the marks](../../test/compare-marks.test.ts),
[the shifts](../../test/time-shift.test.ts).

## 8. Checking it

<a id="checks"></a>

- **Monkey (document level).** `test/monkey/catalogue.ts` gains the actions of [§4](#actions), enabled by kind of
  composition, with their values; after every step, `I1`–`I8` hold, frame keys equal a cold project's, and one key never
  shows two pictures. The catalogue test fails when a timeline operation has no entry.
- **Oracles per operation.** Written expectations where the effect is exact: a split leaves every frame's picture as
  it was; a ripple delete moves later frames' pictures by exactly the length taken out; a trim changes only the frames
  it uncovers or covers; an overwrite leaves the frames outside the dropped span as they were.
- **TLC (track operations).** `formal/timeline-tracks/` (`pnpm verify:timeline-tracks`) takes clips on three tracks (one
  that does not sync, one locked) through plain moves, overwrite, insert, ripple delete, ripple trim, cuts and locking,
  with I4 to I7 as invariants; a config per guard of `core/tsx-tracks.ts` takes it out and must break the invariant it
  is there for (locked tracks I7, sync and passing a clip in the gap I6, the insert's cut and the overlap check I5).
- **TLC (interaction level).** `formal/timeline-held/` (`pnpm verify:timeline-held`) extends `Held.tla` with gestures
  over several elements, the `base` check and remote edits and agent edits during a hold: `OneWritePerRelease`,
  `NoFlashBack`, `Settles`, and `NoSilentOverwrite` (a write never replaces a value another copy set after `base` among those it
  read), and `NoLostHold` (rows read again while a hand holds never end the hold; its next move takes what they
  have as `base`, `DropOnRead` drops it instead), each with a config that takes its guard out and must fail. `formal/timeline-drop/`: an import and its add as
  one action, with cancel, failure, a project switched mid-import and undo (the media stays, the element goes).
- **Studio tests.** Each interaction of [§7](#interactions) in `studio/test/`, web target, light and dark.
- **Reference.** The clickable [prototype](https://claude.ai/artifact/98g6NsWdBCHm88Y7UboKMj) shows the layouts,
  ripple, the magnetic main track, overwrite, sync and the frame handles.
