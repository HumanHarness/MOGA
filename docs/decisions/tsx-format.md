# The TSX project format, and how it syncs

Status: part 1 (the format) **proposed 2026-12-12, for review**. Part 2 (sync) **decided 2026-12-12 by VeReach:
way E**, built in TypeScript with a stand-in parser until the engine's is exposed ([what is built](#built)). Part of MOGA 1.0, where the project's source
becomes code ([the project is code](gpu-engine.md#the-project-is-code)). This document settles two things the engine
work left open: the format as a contract for people and agents outside MOGA (part 1), and how a TSX project syncs
through the cloud edit by edit ([gpu-engine backlog item 8](gpu-engine.md#backlog-in-order-this-list-is-the-record-of-what-is-left), part 2).
Once accepted it replaces, for 1.0 projects, "the document is the truth" as JSON ([document model](document-model.md))
and the rows of [what syncs](sync.md#kinds) for compositions and components.

<a id="answer"></a>

## First: is TSX easier to sync than JSON?

No. Read as text, TSX is harder to sync than JSON, and with the right design it is exactly as easy, not easier.

JSON is already a tree of values: two copies that change different keys never touch each other, and MOGA's live sync
merges it per property today ([sync](sync.md#room)). A TSX file is a program's text: one element's attributes share a
line, a reflow moves every byte, and two edits of one number glue together. So a TSX file cannot be synced as text and
stay correct. It can be synced exactly as well as JSON once it is parsed into the same kind of tree (elements by id,
attributes by name) and the tree is what syncs. What TSX buys is authoring (people, agents, editors, type checking,
diffs, comments), not sync.

Measured on twelve concurrent edits of one composition ([the A/B](#ab), `bench/tsx-sync`):

| How the file syncs                                       | Both edits kept, file valid, copies equal |
| -------------------------------------------------------- | ----------------------------------------- |
| The whole file, later write wins (components today)      | 4 / 12                                    |
| Line three-way merge (git), conflict falls back to later | 5 / 12                                    |
| The text as a CRDT (Yjs)                                 | 8 / 12, and two files broken or wrong     |
| Parsed into a tree, merged per element and attribute     | **12 / 12**                               |
| The same tree as JSON through today's `core/sync-patch`  | **12 / 12**                               |

The last two rows are the same idea, and the last one runs MOGA's own merge code unchanged.

---

# Part 1: the format

<a id="who"></a>

## Who writes it

People in an editor, agents with file tools, the Studio's timeline (as splices, [write-back](gpu-engine.md#how-write-back-finds-the-source-spans-not-a-reprint)),
and converters. All four write the same files and get the same errors. Everything a project draws is written in it:
films, compositions nested in films, components, and reusable elements; "everything is code" means there is no second,
hidden representation a person or agent must also edit.

### Reading a timeline in a conversation

MOGA’s built-in `read` accepts `detail: "overview"` on composition files. A long keyframe list switches the
default read and the source in the opening message to this view. It gives source lines, times on the composition
clock, element paths and attributes, with a count in place of each list of keys. The file stays unchanged.

- Combine `track`, `elements` (ids or paths, including clips) and `from` or `to` in seconds. The interval includes
  its first frame and excludes its last boundary. An overlap is enough. Children use the clock of their parent.
  Keep uncertain timing in the results with a question mark so an expression cannot silently hide a possible match.
- `detail: "full"` returns source for the selected elements. The parser’s UTF-8 byte spans separate siblings even
  if they share a line. To page through long source, keep the filters and pass the returned line and column
  (`offset` and `column`, both starting at one, columns in UTF-16 units). An unfiltered read by line works even
  when a file has a syntax error. Only quote original source in an edit.

<a id="layout"></a>

## A project on disk

```
moga.json                 settings, the format version, packages (JSON: data, not code)
compositions/<name>.tsx   one composition per file
components/<name>.tsx     one component per file, its parts in components/<name>/ (as compositions/<name>/)
packages/<scope>/<name>/  imported packages, the project's own copy, pinned in moga.json
media/                    pictures, video, sound, fonts (bytes, by hash)
locales/<lang>.json       translations, as today
library/                  filing, tags, reads (JSON, as today)
```

Only `.tsx` files hold what is drawn. Settings, filing and translations stay JSON because nothing draws them and
nothing needs an expression in them.

<a id="kinds"></a>

## Two kinds of file

**A composition** default-exports one `<Composition>` element:

```tsx
import Badge from '../components/badge.tsx';
import Intro from './intro.tsx';

export const meta = { description: 'The launch film, 16:9' };

export default (
  <Composition id="launch" width={1920} height={1080} fps={60} duration={12} background="{md.sys.color.surface}">
    <Intro id="intro" start={0} />
    {/* the hero badge settles before the title lands */}
    <Badge
      id="hero"
      x={960}
      y={540}
      size={[
        { at: 0, value: 40 },
        { at: 1.2, value: 100, spring: { bounce: 0.4, duration: 0.9 } },
      ]}
      label="新品"
    />
    <Video id="clip" src="media/clip.mp4" start={4} x={960} y={540} w={1280} h={720} />
    <Text id="title" text="MOGA 1.0" x={960} y={900} size={96} opacity={(t) => clamp((t - 2) * 2, 0, 1)} />
  </Composition>
);
```

**A component** declares its parameters and default-exports a function of them that returns elements:

```tsx
export const params = {
  size: { type: 'number', default: 80, min: 0, max: 400, group: 'Shape' },
  color: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  label: { type: 'string', default: 'new', group: 'Look', translate: true },
};

export default () => (
  <Group id="root">
    <Ellipse id="disc" w={size * 2.4} h={size * 2.4} fill="{md.sys.color.surface}" stroke={color} />
    <Text id="label" text={label} y={size * 1.6} size={size / 3} color={color} />
  </Group>
);
```

A composition placed in another is used as a component (`<Intro id="intro" start={0} />`); a component is placed the
same way. An instance takes placement, time, blend, mask and the parameters declared by its file.

**The parts of a file** are components written for it alone, in the folder of its name: `compositions/teaser/intro.tsx`
for `compositions/teaser.tsx`, `callouts/chapter-card/stage.tsx` for a package's `callouts/chapter-card.tsx`. A part is
what a group that placed, faded, clipped or timed its layers was before 3.0. It is synced, reviewed and kept in the
history as the composition is, and goes with it when that is renamed, copied or deleted; the lists of compositions and
components leave it out (`ops/tsx-files.ts`).

**Assets are components.** Today an asset is "a reusable element template". In 1.0 that is exactly a component file
whose parameters are what an instance may change, so the format has no third kind. (The glossary's _Asset_ follows if
this is accepted; see [open questions](#open).)

<a id="language"></a>

## The language: a subset of TSX, parsed and never run

The engine parses each file with oxc, checks it and compiles it to its own representation; it runs no JavaScript
([format](gpu-engine.md#the-project-is-code)). What a file may hold:

| Where                | What may be written                                                                                                                                                                                                                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top level            | `import X from '<path>'` (default import only); `export const params = { … }`; `export const meta = { … }`; `export default` the element or the function                                                                                                                          |
| Elements             | the built-in elements (`Composition`, `Group`, `Rect`, `Ellipse`, `Path`, `Text`, `Image`, `Video`, `Audio`, `Row`, `Column`, `Repeat`, `Morph`, …), `Note`, `Section` and `Marker` ([never drawn](#notes)) and imported components; `{/* comments */}` between them              |
| An attribute's value | a literal (number, string, boolean, array or object of literals); keyframes (`[{ at, value }]` today, `kf(…)` once built); an expression of `t` (`(t) => …`); in a component, an expression of its parameters                                                                     |
| Inside an expression | `t`, `i` inside `<Repeat>`, parameters, numbers, `PI`, `+ - * / %`, parentheses and the listed functions (`sin`, `cos`, `abs`, `min`, `max`, `floor`, `pow`, `sqrt`, `clamp`, `mix`, `rand(i)`; `size("id")` once built). Anything more is added by a minor version of the format |
| Strings with meaning | a token `"{md.sys.color.primary}"`; a project path `"media/clip.mp4"`; a time `"80f"` or `"4b"` where times are taken                                                                                                                                                             |

Refused, each with the line, the column and the supported way to write it:

- **Any import that is not a project file or a package of the project** (`react`, `lodash`, `./util.js`, a URL,
  `import()`): `unsupported-import`. Code that needs a library or a page stays in a code element of its own, which is
  not this format: see [web content](#web-content).
- **Statements and declarations**: `let`, `function`, `class`, loops, `if`, a `return` with work before it.
  Repetition is `<Repeat>`, choice is `? :` in a value, state across frames is a Solver ([minimal core](gpu-engine.md#the-minimal-core)).
- **Anything that reads the world or keeps state**: `Math.random` (use `rand(i)`), `Date`, `fetch`, globals,
  hooks, `this`, spread (`{...props}`), JSX children computed by `.map` or `&&`.
- **React itself**: there is no React here. `<div>`, `className`, `style={{…}}`, `useState` are `unknown-element`
  or `unsupported-syntax`, with the element that does it (a `Row`, a `Text`) as the suggestion.

Why so strict: a frame must depend only on `t` (any frame renders alone, preview and export agree); a file from a
stranger must be safe to import and render on a phone, in a browser or in the Hub's Worker without a sandbox; every
literal must be editable from the timeline and written back; and every value must have a place in the tree that
[sync](#sync) merges. Each construct allowed is one the engine, the timeline and sync all understand.

<a id="web-content"></a>

**Web content is a plugin layer, never translated (VeReach, 2026-12-13).** HTML, CSS and JavaScript a person writes
are never turned into this format's elements; translation (`engine/convert.ts`) is only for closed formats: old MOGA
projects, SVG, Lottie. A page enters as one element, `<Html src="…" w h />`, that is a layer of its own:
its source is opaque to the converter and to lint, its other attributes are parameters passed through to the plugin,
and it has the transform, effects and timing of any pixel layer. Each frame the engine asks the plugin for a texture at
`t`, the size and scale, those parameters, the colour space it wants and whether it is a preview or an export
([gpu-engine.md](gpu-engine.md), "Web content: the Chromium plugin"). A parameter is an attribute `param:<name>`, and
the page declares the ones it reads in its `application/moga+json` block ([html-pages.md](html-pages.md)). Checking
reads the page without running it (`engine/format/src/html_page.rs`) where the checker reads files (`moga check`,
`check_source`, an operation writing a file; a source compiled on its own has no page to read): a name the page does
not declare is `html/param-unknown`, a literal not of its type or outside its range `html/param-type`, each with the
nearest name; an expression or keyframes are checked by what they give. What is wrong in the page itself (its block,
a network load, a real-time clock) is said against the page's file, once per page (`html/block`, `html/network`,
`html/clock`). Until the plugin draws live, the engine
shows the frames the outside renderer baked for it: `frames` names them with `{n}` for the frame number (five digits),
and at the element's own time it shows frame n as a picture (`engine/format/src/format.rs` `Kind::Html`).

<a id="notes"></a>

**Notes, node sections and markers are written in the file (VeReach, 2026-12-13).** What a person or an agent says about a
composition, and how its graph is grouped, lives in its TSX beside what it is about, not in a side file and not only in
feedback: a model reads and writes it as it reads the rest, and a person sees it in the graph view and the code panel.
None of them is ever drawn, and none is a node: no wire, no place in Draw's list, no node state.

- `<Note id text about />`: in a `<Layer>` beside its nodes, or straight in the composition. `text` is a string;
  `about` is optional, `{ref("a")}` or `{[ref("a"), ref("b")]}`, naming what the note explains: the nodes of its own
  layer (written above or below it), or, straight in the composition, what the composition holds. Each note is its own
  element.
- `<Section id title of />` is a [node section](graph-view.md#node-sections). Its `title` is a string. Its `of`
  names nodes within a layer or layers within a composition and stays `{[]}` when the last member is removed.
  Members keep their place in the source tree. A [layer group](timeline.md#group-layer) uses `<Group>` in the
  timeline ([TSX contract](tsx-expressions.md#layers-and-nodes)).
- `<Marker id at text />`: straight in the composition only; `at` is a moment in seconds, a number from 0 (the unit of
  a keyframe's `at`), `text` optional. The play bar and the timeline read markers; a marker past the composition's end
  is warned about.
- Where they are written: a new note or node section goes just above the first (in the file's order) of what it names, so it
  reads beside them in the code panel; one naming nothing goes after the layer's nodes (straight in the composition:
  last). Every later write keeps each one just above what followed it. Renaming a node renames it in every `about` and
  `of`; deleting one takes it out of them (a note about nothing left has no `about`). Their places and a node section's size
  in the graph view are kept in the composition's graph.json, by id ([graph view](graph-view.md)).
- Checks (`engine/src/format.rs`): `note-about` and `section-of` for a name that is not there (with the nearest),
  `note-ref` for a note or a node section taken as an input, `marker-place` for a marker anywhere but straight in the
  composition, `missing-at` for a marker without its moment, `unknown-prop` for any other attribute. An imported
  component of the same name is that component. `write_tsx_nodes` adds, deletes, renames and changes them as it does
  nodes (`core/node-edits.ts`; a node section's `of` and a note's `about` are written as values, and must name what is
  there), and, with `layer` null, the ones straight in the composition (`editTop`).
- Later, by the same rule: other things said about the composition that are not drawn (a region, a comment thread's
  anchor) are elements of this kind, never side files.

<a id="switches"></a>

**The layer switches are attributes (2026-12-14).** The timeline's layer switches are attributes of the element they switch, written only when on, under the same names
as a JSON layer's (`set_layers` writes them): `off={true}`, `solo={true}`, `muted={true}`, `locked={true}`, and
`label="<colour>"`, one of the Studio's label colours (amber, blue, clay, green, pink, purple, red, teal; else
`switch-value`). They go on any element drawn on the clock (a child of the composition or of a layer group, a layer itself),
never on a layer's node, which is its layer's to switch (`switch-on-node`). The compiler reads them once the
composition is read: an element `off` is not drawn nor heard, with all it holds; while any element is `solo`, an element
is drawn and heard only when it is solo, is in a solo one, or holds one (so the solo one's containers still draw it);
`muted` silences it and all it holds. `locked` (the operations refuse to change it) and `label` change nothing drawn.

<a id="tracks"></a>

**A track composition holds `<Track>`s (Vain, 2026-12-17; #1859).** An editing composition
([timeline: two kinds](timeline.md#kinds)) says `timeline="tracks"` on its `<Composition>` and holds only `<Track>`
elements, bottom track first, beside what is never drawn (notes, node sections, markers). A `<Track>` holds its clips in the
order they play; a clip is any element with its own `start` and `duration` (a video also takes `offset` and `speed`):

```tsx
<Composition id="vlog" timeline="tracks" width={1920} height={1080} fps={30}>
  <Track id="main">
    <Video id="a1" src="media/take1.mp4" start={0} duration={4.2} offset={0} />
    <Video id="a2" src="media/take1.mp4" start={4.2} duration={6.8} offset={5.1} />
  </Track>
  <Track id="music">
    <Audio id="bgm" src="media/music.mp3" start={0} volume={0.3} />
  </Track>
</Composition>
```

- A track takes `id`, its `displayName` ([ids](#ids)), the track's switches `off`, `solo`, `muted`, `locked`, `label`, and `sync={false}` for a
  track a ripple leaves alone, and `volume`, its fader (0 to 2, 1 when left out, never keyed): every sound on the track
  is multiplied by it after its own volume, keyed or still. It has no place, effect or time of its own (`unknown-prop`): it is a folder, as a layer group is
  ([#1847](https://github.com/HumanHarness/MOGA/issues/1847)). Its number ("track 1") is its place in the file, never
  written; the first is the main track.
- The file order is the draw order: track 1 first, so a higher track draws on top, and on a track its clips as written.
  The compiler reads a track's switches onto its clips as it does a layer group's ([switches](#switches)): an `off` track's
  clips are neither drawn nor heard, while a track is `solo` only the solo tracks are, and a `muted` track's clips are
  silent, a video's own sound too. `locked` and `sync` are for the operations and change nothing drawn.
- Ripple, insert and overwrite are arguments of the operations; the file keeps only the times they give.
- A clip's time may sit inside it: a group with no time of its own whose groups with none lead to the one element that
  has one is on its track for that element's time, and the operations move, trim and cut it there (`clockPath` in
  `core/tsx-tracks.ts`, `clock` in `engine/format`; [#2182](https://github.com/HumanHarness/MOGA/issues/2182)). A nested
  composition put on a track is written so, its box and fit around the clock that plays it; a cut copies the wrapping
  for the part after it.
- Checks: `track/overlap` (error: two clips of one track overlap, counted in whole frames, so a clip may start on the
  frame the one before it ends), `track/order` (warning: clips not written in time order; its fix writes them in
  order), `track/compositing` (warning: a `<Camera>` or a `<Grade>` on a track: a track composition is for cutting, in
  fixed 2D, and these belong to a layer composition nested on a track; one already there still draws as written),
  `film/gap` (warning: a stretch of track 1 with no clip shows the ground; a gap may be meant), and
  `track/place` (error: a `<Track>` anywhere but straight in a track composition, or anything drawn straight in one).
  `timeline` other than `"tracks"` is `bad-value`; a layer composition leaves it out.
- A JSON track composition converts to this form (`engine/convert-core.ts` `tracks`, #1845): a `<Track>` for each of its
  tracks, bottom first, with the track's switches (`sync={false}` too) and its clips in time order, each with its own
  switches; the converter compiles with every switch on and writes them as the document has them, in any composition.
  A video's sound stays in its clip. What the document breaks is kept and reported, not dropped: clips that overlap on a
  track go on a track of their own just above it, anything on no track on a track of its own under the others. A
  track's or an element's `name` becomes its `displayName` ([ids](#ids)).

<a id="presets"></a>

**A layer's graph is saved and shared as a preset (VeReach, 2026-12-13; [graph view](graph-view.md)).** A preset is
one `<Layer>` in a file of its own, `presets/<name>.layer.tsx`, its default export, with the composition's imports it
needs. It holds a graph and none of a placement: its nodes, effects, notes and node sections, Draw and Output.

- `takes={{name: 'Type'}}` on the `<Layer>` declares its ports, what it needs from the layer it is applied to; each
  type is `Path` (a shape or a path operation), `Vector` (anything drawn), `Points` (particles) or `Pixel` (the
  layer's picture, one at most). Inside, a port is named as a node is, `ref("name")`; a port is never also an
  element's id. A preset that draws by itself has no `takes`.
- Where it applies: a layer with a node of each port's type (`presetFits`; a `Pixel` port fits any layer). A video or an
  image gives one `Pixel` port, its picture, so it takes any preset of effects alone, written after the effects it has, in
  their order and without their wires
  ([nodes](nodes.md#picture-effects)).
- Applying it (`apply_preset`, `core/presets.ts` `applyPreset`) is one write of the layer: each port bound (`bind`, a
  node of the layer of the port's type; a `Pixel` port to the picture the layer shows), the preset's nodes after the
  layer's, its Draw's list stacked on top of the layer's, its effects after the layer's taking the picture the layer
  showed (where they took its Draw or its `Pixel` port), the layer then showing what the preset's Output shows; its
  notes and node sections beside what they were beside. A node bound to a port is taken by the preset and leaves Draw's
  list. An id the layer already has is written free (`id-2`) and said (`renamed`). A port unbound, or bound to what
  does not fit, or a write that would break the layer, is refused with why and nothing is written.
- Sound (`presetBroken`, said by `list_presets`): its `takes` reads, every port is taken by something in it, and it
  applies to a layer made to stand in for its ports with the layer holding: the same rules as any layer, checked
  before it is shared rather than when someone applies it.
- Saving one (`save_preset`): a layer's graph as it is; with `cut`, nodes taken out and made ports of their type
  (each must be taken by a node, not drawn itself); with `effects`, only the layer's effects, taking the picture, which is all
  a video or an image saves.
- The files it uses come with it: `apply_preset` imports each shader file or component the preset names into the
  composition, by the name the composition has for that file already, else the preset's, else that name written free
  (`Duotone2`). One that is not in the project is refused by its path, with nothing written.
- **It is shared as a file, a source package (2026-12-26, [#2978](https://github.com/HumanHarness/MOGA/issues/2978)).**
  `pack_preset` writes a project's preset, or a layer's taken without saving it first, as one `.mogapkg`:
  `<name>.layer.tsx`, named in the manifest's `presets`, with the files it uses under `deps/`, gathered as a layer
  package's are ([hub.md](hub.md)). It is tried on a layer standing in for its ports first, and one that would not draw
  is refused. `import_package` and `import_file` keep it whole in `packages/<name>/`, pinned by its hash;
  `list_presets` lists it with the project's own and `apply_preset` takes its path there. The Marketplace's package of
  a preset is to be this same file, by this same code, so both have one hash. Enforced by
  [preset packages](../../test/preset-package.test.ts).
- The engine never compiles a preset file alone: what it checks is the layer after it is applied, as it checks any
  layer.

<a id="ids"></a>

## Identity: every element and parameter has an id

- Every element has an `id` literal, unique among its siblings (`duplicate-id`). Its path is its ancestors' ids and
  its own (`launch/hero`), which is how the timeline, MCP, write-back and sync name it. Lint adds a missing id
  (`missing-id`, fixed: the tag in lower case and a number free among the siblings).
- **What people call it is apart from its id (Vain, 2026-12-24; [#2716](https://github.com/HumanHarness/MOGA/issues/2716)).**
  Any element, a `<Track>` and a `<Group>` too, may take `displayName="主片"`: any text, spaces and quotes included
  (written `{"…"}` when JSX cannot hold it as a string), not unique, never drawn (like `label`). The timeline, the layers
  panel and the operations' answers show it, else the id. Renaming a track, a layer, a clip or a group in the Studio or
  through the operations (`set_track`, `edit_elements`, `set_group` and `add_track`'s or `group_elements`' `name`) writes
  it, and the id stays, so notes, history, sync, `ref()` and the operations still name it by its id. It is
  `displayName`, not `name`, because a component may take a parameter `name` (a name card), which would leave
  its instances no way to be named. A layer's node may take one too; the node graph still shows ids.
  It came in format 3.1.
- A parameter's id is its key in `params`, or its `id` field when it is renamed for people (`id` is kept apart from
  the display name, [Code layer](gpu-engine.md#components-and-code-the-engines-own-element-format)). Renaming, deleting
  and retyping a parameter follow the rules already decided there.
- Keyframes belong to their attribute: one attribute's keyframes are one value, as an element's `anim` per prop is
  today ([keyframes](sync.md#keyframes)).

<a id="refs"></a>

## References: files, packages, media, tokens

- **Project files** are imported by a relative path ending in `.tsx`. Imports are static and at the top; a cycle is an
  error naming its chain (`import-cycle`, built).
- **Packages** are imported by their name: `import Card from '@moga/motion/title-card.tsx'`. The name resolves
  through `moga.json` `packages` to the project's copy in `packages/@moga/motion/`; the version lives in `moga.json`,
  never in the import, so updating a package changes one line. `moga.json` names a package under its own name
  (`"packages": { "@moga/motion": { "name", "version", "hash" } }`; a key that is a component's tag is a 0.x package,
  not imported by name), and the project is the nearest folder up from the file with a `moga.json`. A name that
  `moga.json` does not name and whose copy is not there is `unknown-package`, with the command that adds it
  (`moga hub-import @moga/motion`); a named one whose copy is missing is `missing-file`. Files inside a package import each
  other relatively (`engine/format/src/format.rs` `imports`). A package is still a copy, pinned by its hash
  ([package](../../GLOSSARY.md)): renders never fetch it. A package of an earlier major is here in today's format,
  so its record also says what MOGA wrote (`written`, the hash of the copy as it was imported or converted; left out
  when that is what was published): `hash` is which package it is, and the copy was changed here when it holds
  anything but `written` (`ops/source-packages.ts` `copyHash`, #2648). History keeps the record and not the files, so
  a version from before the conversion is drawn with the copy here of that same package.
- **Media** is a project path in a string (`src="media/clip.mp4"`), as `import_file` answers it. The compiler lists the
  files a composition names (`engine/format/src/summary.rs` `Named`), and `lint` and the answer to an edit check each is
  there (`ops/tsx-media.ts`): `media/missing`, or `media/unknown` for an id (`media:<id>`), with the path to write. Its
  hash and its record stay in `library/media.json` as today.
- **Tokens** are strings in braces, checked against the project's tokens (`unknown-token`, with did-you-mean). A size,
  a spring or an ease is read with `token("size.title")`, in an expression or as the whole value. The project's own are
  the DTCG file `moga.json` names (`tokens`, over M3 Expressive's and MOGA's); the compiler reads it with the source,
  as it reads the translations, and writes each value where its name is (`engine/format/src/eval/own_tokens.rs`), a
  colour with a dark value as `light-dark()`. So every place that keys a picture by its sources sees a changed token
  (`sourceFiles`, `ops/engine-preview.ts`), and a token held at another value in the Studio is that file changed for
  the preview alone. A film copied to another project or a bundle takes the own tokens it names with it
  (`ops/token-carry.ts`). A project converted from JSON keeps the names (a colour, a gradient, a size, a corner or an
  ease; a colour that moves is its values), and the tokens its `TASTE.md` and style held move into the file. Text a person reads is drawn in the language asked: a `<Text>`'s words, and a `string` or
  `list` parameter that says `translate: true` (`x-m3e-text` in 0.x). The compiler looks each up in `locales/<lang>.json` as the source writes it
  (`moga-gpu --lang en`, `lang` on an operation), before anything is measured, so layout follows the translation; words
  with none are drawn as written. An id, a name, a token or a path is never looked up. `translate` on another type is
  `bad-params`.
- **Fonts** are named by family (`font="Google Sans Flex"`) and found among the project's media and the shipped faces.

<a id="versions"></a>

## Versions

- **`moga.json` says which version of the format the project is written in**: `"format": "5.0"` (a project that says
  none is in 1.0, written before the version was recorded). A package's manifest says the same for what it carries
  (`engine`). A project, a bundle or a source package of an earlier major is written in today's as it comes in:
  opened (`convert_project`, once, one change of the history), copied from (`import_item`) or imported.
  A view of a public link is converted the same way, on that computer alone (nothing in it is ever sent), and an
  agent's change to a cloud project carries the conversion in the same change (`hub/engine/run.ts`; a read converts
  only what it reads). What is read without being opened is converted as it is read and never written: the sources the
  engine draws (`ops/engine-preview.ts`) and a version from before the project was converted (`ops/version-files.ts`),
  so it is drawn, compared, copied from and gone back to in today's format. History keeps it as it was written.
- **A minor version only adds** (an element, an attribute, a function). Every built-in in the engine's table carries
  the minor it came in. A file using something newer than its project's format is fixed by lint (the project's format
  is raised, and lint says so); an engine older than a project's format reads what it knows and names what it does not
  with the version that has it (`format-too-new`: "`<Glow>` needs format 1.3, MOGA 1.4 or later").
- **A major version may change meaning**, and comes with `moga migrate`, which rewrites a project to it and checks the
  result by drawing the same frames (the 0.x → 1.0 converter, `engine/convert.ts`, is the first of these).
- **Migrations are a chain, each step checked over its format's space, not over samples** (#1345). A project
  written in any earlier format reaches today's through every step after it, in order, as a project file of Adobe's
  2024 opens in 2026: JSON version 1 (scenes) → JSON version 2 (`core/migrate.ts`) → TSX 1.0 (`engine/convert.ts`) →
  TSX 2.0 (`core/tsx-migrate.ts`: every layer has a time of its own, #1815) → TSX 3.0
  (`core/tsx-folders.ts`: a `<Group>` is a timeline folder only, and what one placed, faded, clipped, masked or timed
  says so itself where it is one layer that can, or is in a file of its own, #1847) → TSX 4.0
  (`core/tsx-point-text.ts`: a `<Text>` without `w` stands by the edge its `align` names, #2063; checked by drawing,
  `test/tsx-point-text-frames.test.ts`) → TSX 5.0 (`core/page-domains-named.ts`: `moga.json` names the web domains
  the project's pages read from, #2521; the files stay as they are) → each later major. A step is accepted on what it does to the whole format it reads, so each comes with:
  - **its space**: the dimensions of what its input format can hold, generated from that format's own table of
    props and kinds (for JSON, `core/props.ts`, `engine/space.ts`), so a prop the format gains is a dimension the
    check covers (a test fails until it has a value that shows);
  - **bounded, exhaustive cases**, in the spirit of a model checker run on small constants: every feature alone,
    every way a value moves alone, and every two features of a kind together at least once (pairwise), across the
    contexts that hold them (frame rate, theme, nesting, a camera flat and in depth). Random sets from a seed go
    further, and any case is reproduced from its seed;
  - **invariants checked on every case**: nothing the old format draws is dropped silently (each feature is written,
    or named in what the step reports it cannot carry: `engine/space-check.ts`, a differential of each element
    against its copy without one feature), the output compiles, and the same input gives the same bytes. While the
    old renderer was there, it confirmed every drop, and both drew the same frames within the step's tolerance;
  - **a ratchet**: what a step still drops is listed (`engine/space-known.json`), a test fails on anything new and on
    anything listed that no longer happens, so the list only shrinks, one dimension at a time (an issue each);
  - **monkey walks**: projects made by random sequences of real operations (test/monkey), each converted and held to
    the same invariants, for documents no generator thinks of.
- **Types for editors** are published as `@moga/format` at the same version (generated from the engine's table of
  elements, attributes and functions): a project's `tsconfig.json` names it, so any editor completes attributes and
  underlines a wrong one before MOGA sees the file. The types are help; the engine's check is the authority.

<a id="check"></a>

## Checking and errors

One checker, the engine's (Rust, the same natively, in Wasm and behind MCP): `moga check [files] [--json]`, the MCP
operation `check_source`, and every operation that writes a TSX file. Each finding is the diagnostic the engine already
writes (`engine/format/src/format.rs` `Diagnostic`):

```json
{
  "file": "compositions/launch.tsx",
  "severity": "error",
  "code": "unknown-prop",
  "message": "<Text> has no attribute `colour`",
  "line": 9,
  "column": 73,
  "endLine": 9,
  "endColumn": 79,
  "element": "launch/title",
  "expected": "an attribute of <Text>: text, x, y, size, weight, color, …",
  "suggestion": "color",
  "fix": { "start": 412, "end": 418, "text": "color" }
}
```

- **Codes are stable**: a code is never renamed or reused; an agent acts on the code, a person reads the message.
  They are listed with an example and the fix in `docs/format/errors.md` (to write), generated from the engine.
- **Small slips are fixed, and the fix says so** (a missing unit, a colour in another notation, a missing id):
  `moga check --fix` applies every `fix`.
- **A check answers with a frame when asked**, so an agent sees what it drew without a person
  ([errors and lint](gpu-engine.md#components-and-code-the-engines-own-element-format)).
- Exit code 1 when any error is found, so CI can gate on it.

<a id="gate"></a>

## Only what checks may come in

Every way a file enters a project compiles it first, and refuses the whole import with its diagnostics when anything
is an error: `import_package`, `hub_import`, `open_pack`, a project package, and the converter. The
Hub runs the same check on publish (the engine's Wasm in the Worker), so nothing that does not compile is ever listed,
and its listing says the format version it needs. A component written for 0.x (a custom element drawing DOM) is not
the 1.0 format: it comes in only through the converter, or as a code element of its own.

## Retiring the 0.x component format

A definition is shared. A placement owns its id, timing, parameter overrides and keyframes. Preview Tabs should
show the same property controls for a placement regardless of how its picture is drawn. Editing one placement
leaves the definition and every other placement alone.

The 0.x starter generated a class with `renderAt` and a separate `schema.json`. We removed that operation and its
template without an alias. A file named `component.tsx` can still contain this DOM class. Inspect the export when
migrating it.

1. **Convert a copy.** Run `convert_project` on the old project. The converter translates known elements directly
   or imports a TSX definition such as `@moga/components/stat-tile.tsx`. For a local DOM component without a
   translation it can generate a page under `pages/<tag>/` and place it with `<Html>`. Keep this page with the
   project. A package name alone cannot identify a definition. Compare the component folder with the shipped
   example, or check the original import hash when the example is unavailable. An edited copy uses its own
   source and schema. If that source cannot build, stop the conversion and name the affected placement.
   Check the conversion report for missing sources and unsupported behavior before accepting the result.
2. **Verify each placement.** Compare ids, default and overridden values, timing, animated values and frames
   before and after conversion. The original JSON is kept in `archive/json/`. If the result differs, go back to
   before the conversion from the history (`restore` with `before`): undo stops at it, as at any migration MOGA makes
   (`convert_project`, `separate_compositions`), so a few quick undos never take a project back to an older format.
   Keep the original source and package files until the converted copy works on its own.
3. **Move the remaining callers.** The 0.x DOM writer has been removed. Move listing, preview and parameter inspection to TSX
   definitions and instances. Move package import, export, Hub previews and sample projects off the DOM folder
   contract. Verify old packages can still be converted on import, including on a clean machine.
4. **Delete the old path.** Once those callers have moved, remove the 0.x operations, schema reader, bundling
   and stage code specific to project components from normal authoring and playback. Keep any required 0.x reader
   in the migration tool only. Test opening a converted project with that tool absent. The `Html` element remains
   available to authors who need a browser.

<a id="outside"></a>

## How someone outside MOGA starts

- **A person**: `npx moga-studio init my-film` makes a project with `@moga/format` and a `tsconfig.json`; they write
  in their own editor; `moga check`, `moga preview compositions/launch.tsx --at 2.5`, `moga render`. The Studio opens
  the same folder.
- **An agent** using local `moga mcp` calls `lookup { ref: ["skill:elements"] }` for the
  [TSX guide](../../skills/elements/SKILL.md), edits files with its own tools, then calls `lint` to check the change
  and `look` to inspect frames. For particles, use Emitter, optional Solver and Instances. Supply a Path for a
  streamline today. [Shared velocity fields](nodes.md#vector-field) are proposed only. The Hub's MCP `read_spec`
  serves the [motion component spec](../motion-spec.md) for web hosts.
- **Sharing**: a component or a composition is published as a package, as today ([packages](../../AGENTS.md)); the
  Hub's page for it shows it playing from the same source.

This contract is MOGA's own. The [motion component spec](../motion-spec.md) stays the contract for components drawn
by other hosts (React, Remotion, a web page) through the player; producing that from a 1.0 component is
[open](#open).

---

<a id="sync"></a>

# Part 2: syncing TSX projects in the cloud

<a id="must"></a>

## What must hold

The rules of live sync today stay the rules: one room per project decides the order, the later change to one value
wins and both sides are told ([offline](sync.md#offline)), edits to different values never touch each other, nothing
is lost on a reconnect or a restart ([reconnect](sync.md#reconnect)), undo is per copy, an agent's edit syncs like a
person's, and every copy ends with the same project. For TSX that adds:

1. **An agent rewriting a whole file** (reflowed, attributes reordered, one value changed) must not undo what a
   person dragged meanwhile in that file. This is the common case: agents write whole files.
2. **A file that does not parse** (an agent half way through, a person typing) must never reach other copies.
3. **Comments and the order of elements** sync; the order of elements is their stacking.
4. **The bytes agree** on every copy, because a package's hash, a git diff and the Hub's view are of bytes.
5. **Undo takes back only one's own change.** With no other edit meanwhile, undo gives back the file as it was, byte
   for byte; with another copy's edits meanwhile, it takes back only this copy's change and keeps theirs.
6. **No edit or sync breaks the compiler.** Whatever a sync leaves in a file, the compiler and the renderer never panic,
   and every reference left dangling has a diagnostic ([degrading](tsx-expressions.md#when-a-reference-breaks-the-rest-still-draws)).

<a id="options"></a>

## The ways weighed

| Way                                                                                       | Verdict                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. The whole file, later write wins** (how components' source syncs today)              | Loses any concurrent edit in the same file (4/12). Fails rule 1 outright.                                                                                                                                                                                                      |
| **B. Line three-way merge** against the last agreed version (git)                         | Conflicts whenever two edits share a line, and one element is one line (5/12). A conflict needs a person, which live sync never asks for.                                                                                                                                      |
| **C. The text as a CRDT** (Yjs, Automerge text)                                           | Always converges, but to text nobody wrote: two people setting `x` to 300 and 320 get `3300`; a delete beside an edit leaves a file that does not parse; a move duplicates an element (8/12 with two broken). It would also replace the room ([why not a CRDT](sync.md#room)). |
| **D. Parse, merge per element and attribute, splice into the text** (the room keeps text) | Every scenario holds (12/12). The room must parse and print TSX for every change, in the Worker.                                                                                                                                                                               |
| **E. Parse into a tree, sync the tree, print the file** (the room keeps the tree as JSON) | Every scenario holds (12/12) with `core/sync-patch.ts` unchanged. The room never parses; every copy converts at its edge.                                                                                                                                                      |
| **F. A CRDT on the tree** (Automerge or Loro holding the tree)                            | The merge E gets from the room, bought again with a second document model and none of the [checked properties](sync.md#reconnect). Not needed: MOGA's edits are coarse and the room already orders them.                                                                       |

<a id="recommend"></a>

## Decided: the tree syncs, the file is printed (E)

Each TSX file has a **tree**: its elements by id (tag, attributes, the comment lines above it, children in order), its
`params` by id, its imports and `meta`. A value the tree cannot read further (an expression, a keyframe list) is kept
as its source text, printed canonically. The tree is plain JSON in exactly the shapes `core/sync-patch.ts` already
merges: children are an id-keyed array (`#<id>`, order a change of its own), attributes are properties.

- **The room keeps the tree, not the text.** Its storage, its revisions, its catch-up and every message stay as they
  are; a TSX file is one more kind of file in [the table](sync.md#kinds): `compositions/*.tsx`,
  `components/**/*.tsx`: read as TSX, merged per element and attribute. The room never parses TSX.
- **A copy converts at its edge.** When an operation, an agent's file tool or an editor has written a file, the copy
  parses it (the engine's parser), takes the tree, and diffs it against its shadow's tree as it diffs JSON today. When
  the room sends a change, the copy applies it to its tree and writes the file. The sync layer stays TypeScript
  (`ops/live-copy.ts`, the room, Effect where it already is); only the parser and printer are the engine's, through
  its Wasm (browser, Worker, phone) or native binding.
- **The printer is canonical** (as `gofmt` is; _decided 2026-12-12 by VeReach_, replacing the plan that write-back keeps the author's layout, [spans](gpu-engine.md#how-write-back-finds-the-source-spans-not-a-reprint)): one layout for a given tree, owned and versioned by the engine, the
  same in every copy. Every write of a TSX file through MOGA is printed so; a file written outside MOGA is printed so
  the first time it syncs. So the bytes agree on every copy (rule 4), and layout is never a change: an agent's reflow
  of a whole file sends only what it changed in meaning (rule 1). Attributes print in a fixed order (id, then the
  element's declared order), because the order of an object's keys is not something sync carries (the A/B found this:
  without it two copies kept the same tree in different bytes). The A/B used Prettier as a stand-in; Prettier itself
  is not used, since its layout changes between its versions and copies on different versions would disagree.
  Imports print first and the other statements after them, except strings that led the file (`'use client';`): they
  stay above the imports, where a tool still reads them as directives (#2472).
- **Comments are in the tree**: the comment lines above an element are its `lead`, those inside `params` are a
  parameter's; they sync and print like any value. A comment anywhere else (inside an expression, at the end of a
  line) is moved by the printer to the nearest place the tree keeps, and lint says so once.
- **A file that does not parse is held** (rule 2). The copy sends nothing of it and writes nothing over it: to sync,
  the file is still the tree it last had, and the room's changes meanwhile go to that tree. Its status says so
  (`held`), the Studio shows "未同步：compositions/launch.tsx 第 12 行有错误" and MCP answers the same. Once it parses,
  what was changed in it is measured from the tree the edit started from and put on top of the tree as it is now, so
  another copy's change made meanwhile is neither undone nor written over the person's typing; then the file is
  printed canonically and the change is sent. A file that parses but has check errors (an unknown attribute) syncs:
  it is the person's work in progress, and every copy shows the same errors.
- **Concurrent values** follow today's rule: the later change to one attribute wins, and the `over` notice tells both
  sides ([offline](sync.md#offline)). One expression or one attribute's keyframes is one value: two people changing
  different numbers in one expression keep the later one. (Text merge inside a single expression could keep both; it
  is left out until someone asks, because a merged expression can be valid and wrong.)
- **The same id added on two copies at once** (both agents add `title` under the same parent): a change that adds an
  element says so (`add`), and where the room already has another element under that id, the added one goes in
  beside it under the next free id (`title-2`), on the room and on every copy alike. Without this, the later add
  would replace the earlier element whole. The copy that added it gives it the new id in what it measures its own
  edits between too, so an edit it made to its element after adding it lands on it and not on the other (also while
  the file is held). Where the copy has meanwhile added another element under that new id, which no one else has heard
  of, that one stays too, under the next free id (`title-2-2`). Ids are unique among an element's children (the parser refuses two), which is where the free id
  is taken. References to the renamed id elsewhere in the file are not renamed: none exist in 1.0's format.
- **An id given again after its element was removed** names another element (_decided 2026-12-13 by VeReach_): the
  room stamps every item of an id-keyed array with the revision it was made at (`$born`, kept in the room and the
  copies' trees, never in a file on disk), and a change to an item or its removal says the stamp it saw. One made to
  the item before is dropped instead of reaching the new one, and counted as dropped
  ([offline](sync.md#offline)). JSON files get the same. A copy from before gets the project without stamps.
- **What the Hub serves from the room** (a cloud project's view, its public link, `read_file` on the remote MCP
  server, the remote MCP engine's file system) prints the tree with the engine's Wasm in the Worker, once per read.

Why E over D: both merge the same way, and D puts a parser and printer in the room's hot path, every change, in the
Worker; E keeps the room byte-for-byte the room that is built and [model-checked](sync.md#reconnect), and moves all
TSX knowledge to the edges, where the engine already is. What E must prove instead is that the tree loses nothing:
printing a file's tree and reading it again gives the same tree. The A/B checks that on all 33 composition files the
engine has today (its fixtures and the 23 compositions of the converted sample project); it becomes a test over every
example project before anything ships.

<a id="unchanged"></a>

## What does not change

The room, revisions, joining and catch-up, offline replay, the `over` notice, the reconnect fence and kept copy ids,
undo per copy, media, chats, presence, end-to-end encryption of documents when it comes (a tree's values are sealed as
JSON's are), and the formal models in `formal/sync` and `formal/keys`: their subject is changes per property, which is
what a TSX file becomes. What TSX adds (held files put back on top, an added element beside another) has its own
model, [below](#checked).

<a id="layers"></a>

## Three layers, and which one is the contract

_Decided 2026-12-13 by VeReach._ A project's source has three forms, and each boundary is a rule:

1. **The TSX text** is how people and agents write it. Its layout is the printer's (canonical), so the text carries
   nothing the tree does not.
2. **The tree** (`core/tsx-tree.ts`: elements by id, tags, attributes as their source, comment lines, children in
   order) is the contract. It is lossless (printed, it is the same file), versioned with the file's `"format"`, and the
   one form that is stable outside the engine: sync, the room, MCP, `@moga/format`'s types, lint and every outside tool
   read and write it. A change to its shape is a change of format version.
3. **The engine's `Comp`** (`engine/format/src/format.rs`) is what the tree compiles to: expressions as stack programs,
   components placed, defaults filled, runtime caches. It is private to the engine and changes whenever the engine
   needs it to; nothing outside the engine keeps it, syncs it or depends on its shape. It loses what a person wrote
   (comments, an expression as written), so nothing is ever printed back from it. A read-only dump of it for debugging
   is allowed and promised nothing.

**Cache keys come from the compiled side, not the text**: a frame's or a segment's key is a hash of the content of
the `Comp` segments it draws (the stable segments of [gpu-engine](gpu-engine.md), item 12), so a change of a comment,
of layout or of anything that compiles the same keeps every cached frame.

<a id="built"></a>

## What is built

- `core/tsx-tree.ts`: the tree's types and the canonical printer (width 120; attributes id first, then by name, until
  the engine declares an order per element). Pure: the room and every copy can load it.
- `ops/tsx-parse.ts`: reads a file into its tree with the engine's own reader, the `moga-format` crate
  (`engine/format`) as Wasm in `engine/format/dist/`, built by `pnpm install` (`scripts/format-wasm.ts`) and not committed.
  Node, the CLI bundle and the web version run the same module (Node reads the `.wasm` file at the first use, the web
  version its base64 copy: V8 keeps a script's source and strings, so bytes in JavaScript cost a long-lived process
  twice their size, #2526); `printTsx` is the engine's printer, byte for byte
  `printTree`. `test/format-wasm.test.ts` checks it gives the tree and the errors oxc's ESTree read gave in TypeScript
  (`test/oxc-tsx-oracle.ts`) on every TSX file in the repo and on 600 broken ones. The web version loads it (926 KB,
  340 KB gzipped) when a project's sync starts, and the sync waits for it (`web/src/node/format-load.ts`,
  `TsxFiles.ready`); `test/web-tsx-parse.test.ts` checks in Chromium that it reads every file to the tree Node reads.
  It replaced oxc's own Wasm build, which reserved 256 MB of Wasm memory and slowed each frame of the heavy poster
  from 145 to 234 ms (`pnpm ui:heavy`).
- `core/sync-moved.ts`: `movedAdds` and `relabel`. `core/sync-patch.ts`: `add`; a TSX file's value is its tree where a parser is set
  (`parseFile`), its text where none is (the room).
- `ops/live-tsx.ts`: held files, putting them back on top, canonical bytes, the moves a held file keeps;
  `ops/live-copy.ts` reads and writes through it. `ops/sync-kinds.ts` has the row `compositions/*.tsx`, live.

<a id="checked"></a>

## How it is checked

- **`formal/tsx/Tsx.tla`** (`pnpm verify:tsx`): two copies, three ids, up to four edits each way: adds under the id
  every agent picks first, values set, removals, a file breaking and parsing again, every order of sends, answers and
  hearings. Invariants: every copy ends with the room's tree; no element added and kept is lost; a copy never sends a
  change to an element it did not touch; an edit is never written over before it was sent, while held too. The
  correct design passes (48,668 states, ids given again after a removal included), and passes with a third add made
  before the first is answered (`AddAgain`); six configs each take one piece
  out and fail as they should: no holding (`NoLostEdit`), no putting back on top (`Meant`), an add over the other
  (`Meant`), no moving an added element in what the copy measures from (`NoLostEdit`), no birth stamps
  (`NoLostAdd`: a late removal of the old element takes the new one), the element at an id a moved one takes removed
  even when it was just added here (`NoLostAdd`, #3046). The model found four bugs in the first version of the code, each now
  fixed: an edit made after adding an element that went in beside another landed on the other; an element at the old
  id that was not this copy's was moved; a held file's edit was put back on the wrong element after a move; an added
  element moved twice (beside another, then back when that one was removed) lost the edit made in between.
- **`test/tsx-sync-monkey.test.ts`**: every TSX file of the engine's format in the repository (60), three copies, and
  random combinations of edits on all of them at once: attributes set, elements added (often under `title`, under the
  root or another element), values of one's own elements changed, removed, children reordered, comments added, the
  whole file written in another layout, the file left not parsing while edits go on in it and then fixed, sockets
  dropped, elements removed by another copy and made again under their id. A fixed case removes an element on one
  copy while the file does not parse there, while another removes it and makes a new one under its id: the new one
  stays (and is lost with the stamp check taken out). At the end every copy has the same bytes, each file in its canonical layout, nothing held, every element
  added and kept is there with the last value its copy gave it. Seeded (`SEED`, `SEEDS`, `COPIES`, `STEPS`, `DROPS`).
  It found a fifth bug the model's abstraction hid: an element added while the file was held, under an id another
  copy took meanwhile, replaced that copy's element when the file parsed again; it now goes in beside it.
- **To add, with the graph view (1.0):**
  - In the engine: random edits to every TSX example (an element removed, an id renamed, an attribute pointed at a
    random id, a cycle made, the file cut short), each compiled and one frame drawn: no panic, one diagnostic per
    dangling reference, a composition out unless the file does not parse; `cargo fuzz` on the parser and compiler with
    any bytes.
  - In `test/tsx-sync-monkey.test.ts`: every file every copy ends with is compiled, with the same checks; after each
    step a random undo, checked against what 5 above says.
  - In `Tsx.tla`: an `Undo` action (a copy takes back its last change as a change of its own) and the invariant that
    it takes back only that copy's values. Compiling is a function of the file, not of the order of events, so "no
    panic" and "a diagnostic for each" are tested, not modelled.
- **`test/tsx-tree.test.ts`**: the tree loses nothing (printed and read again, the same tree; printed twice, the same
  bytes) on every TSX file of the engine's format, and the refused constructs are refused.

<a id="ab"></a>

## The A/B

`bench/tsx-sync/ab.ts` runs each way on the same twelve scenarios: two copies edit one composition at once, one change
reaches the room first, the other copy takes it and sends its own on top, as live sync does. A scenario passes when
both edits are kept (or, for a true conflict, one of them whole), the file parses, and every copy ends with the same
bytes.

| Scenario                                                     | Whole file | Line merge | Yjs text       | Tree, splices | Tree as JSON |
| ------------------------------------------------------------ | ---------- | ---------- | -------------- | ------------- | ------------ |
| 1 Different attributes of one element, one line              | lost one   | conflict   | ✓              | ✓             | ✓            |
| 2 A keyframe added, another attribute changed                | lost one   | ✓          | ✓              | ✓             | ✓            |
| 3 An agent reflows an element and edits it; a person drags   | lost one   | conflict   | ✓              | ✓             | ✓            |
| 4 Both add an element at the same place                      | lost one   | conflict   | ✓              | ✓             | ✓            |
| 5 One deletes an element, the other edits it                 | ✓          | conflict   | does not parse | ✓             | ✓            |
| 6 Both set the same value (a true conflict)                  | ✓          | conflict   | `3300`         | ✓             | ✓            |
| 7 Two numbers in one expression                              | ✓          | conflict   | ✓              | ✓ (later)     | ✓ (later)    |
| 8 A comment added, the element edited                        | lost one   | ✓          | ✓              | ✓             | ✓            |
| 9 An agent reprints the whole file and edits; a person drags | lost one   | conflict   | ✓              | ✓             | ✓            |
| 10 Five edits each while offline                             | lost 5     | conflict   | ✓              | ✓             | ✓            |
| 11 One moves an element, the other edits it                  | lost one   | conflict   | lost one       | ✓             | ✓            |
| 12 Both move the same element to different places            | ✓          | duplicated | duplicated     | ✓             | ✓            |
| **Passed**                                                   | 4          | 5          | 8              | **12**        | **12**       |

Cost, on the largest file the converter writes today (468 KB, 425 elements, every keyframe of every frame): oxc parses
it in 16 ms in Node; building the tree in JavaScript from oxc's output takes the rest of 70 to 90 ms, which the engine
does natively. Files written with authored eases (`kf`, [accepted](gpu-engine.md#parameters-a-person-can-tune-in-what-an-ai-wrote-accepted-not-built))
are a tenth of that size. The gate before building: parse and print through the engine's Wasm in a browser and on a
phone stay under one frame (16 ms) for a 50 KB file.

<a id="order"></a>

## Order of work

1. _Built_: the TSX row in `ops/sync-kinds.ts`; `ops/live-copy.ts` converts at the edge; a file that does not parse
   is held and put back on top; the same id added twice goes in beside ([what is built](#built), [checked](#checked)).
2. _Built_: the engine exposes `tree(text)`, `print(tree)` and `check(text)` to TypeScript as Wasm
   (`engine/format`), passing `test/tsx-tree.test.ts`; `ops/tsx-parse.ts` calls it instead of oxc in TypeScript.
3. `components/**/*.tsx` joins the row once components are in the format.
4. The Hub prints trees for its views and the remote MCP engine.
5. `@moga/format` types, `moga check`, `moga init`, the errors page, and the import gate on every way in.

<a id="open"></a>

## Open questions

- **Assets folded into components** (one kind of file); the glossary's _Asset_ changes with it.
- **Sandboxed Wasm components** (after 1.0): logic the subset, Solver nodes and WGSL shader components cannot say.
  Only once a concrete need is not covered by those. If built: one declared signature, `t` and parameters to values,
  paths or an image (one of the three, declared), deterministic, with fuel, memory and time limits; the module's hash,
  its parameters and `t` key its results, shared with the frame service; its source syncs beside it.
- **Producing a web component** (the [motion spec](../motion-spec.md) contract) from a 1.0 component, so the shadcn
  registry and `@moga/player` keep working: the engine's Wasm drawing into a canvas inside the element is the
  likely way.
- **A keyframe's own identity**: today one attribute's keyframes are one value; two people adding different keyframes
  to one attribute at once keep the later list. Ids per keyframe would keep both, at the cost of an id on every key.
