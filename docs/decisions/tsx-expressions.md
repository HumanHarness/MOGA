# Expressions in the TSX subset: as much as After Effects' expressions, and checked

Status: **decided 2026-12-13 by VeReach; not built.** Part of MOGA 1.0
([what 1.0 takes](gpu-engine.md#moga-100-what-it-takes-desktop-and-web-phones-later), item 8). The syntax here is the
one the compiler implements; nobody adds another. The compiler and the stack machine are the wgpu work's
(`engine/src/format.rs`); keyframe-time functions (`loopOut`, a value at another time, `ease`) are the time-evaluation
work's (`engine/src/eval`), and the compiler calls them.

## Why

An agent animates by writing expressions, and today an expression is a number from `t`, `i` (a copy's index in a
`<Repeat>`), arithmetic, eleven pure functions and `size("id")`. That is less than After Effects' expressions, which
every motion designer knows, and the 70 example components being rewritten as TSX components need more (see tier 1).
The aim is everything AE's expressions do that keeps a frame a function of time, and more checking than AE has.

## The rule that does not move

A frame depends only on `t`, the element's parameters and the project's tokens ([gpu-engine](gpu-engine.md), point 6).
No mutable state across frames, no clock, no unseeded random number, no network, no file. What needs state across
frames is a Solver node (or, after 1.0, a sandboxed Wasm component, [tsx-format](tsx-format.md#open)). Everything below
keeps that rule, so any frame can be drawn alone, preview and export agree, and frames stay cacheable.

## Three things the design rests on

- **`value`: an expression on top of keyframes.** `x={{ keys: [...], expr: (value, t) => value + wiggle(2, 30) }}` (the
  exact spelling is the compiler's to settle, once, with this shape): the keyframes are the value a person drags, the
  expression changes it. Dragging edits the keyframes and leaves the expression alone, so an expression no longer
  makes a value impossible to drag. An expression without `value` stays as today: shown, not draggable.
- **Vectors are split per component when compiling.** `[x, y]` arithmetic, `length`, `normalize`, `dot`, `mix` on
  vectors and colours are typed statically and compiled into one scalar program per component; the stack machine
  keeps computing numbers only.
- **References and functions are resolved when compiling.** A dependency graph of (element id, parameter) nodes,
  evaluated in topological order; functions are inlined.

## References: one way to name another element

Decided 2026-12-13 by VeReach with the [graph view](graph-view.md), so that a wire in the graph and a reference in an
expression are the same thing. Three spellings, each for one kind of thing:

| Written                      | Reads                                                                          | In the graph view                  |
| ---------------------------- | ------------------------------------------------------------------------------ | ---------------------------------- |
| `ref("id")`, `ref("id").out` | an element's output: its main one, or a named one (`.level`, `.prev`, `.size`) | a wire from that output            |
| `prop("id", "x", t?)`        | another element's parameter (an input), at another time too                    | a wire marked "through expression" |
| `size("id")`                 | `ref("id").size`, kept as the short form                                       | as `ref`                           |

- **`ref` and `prop` are not one function.** A parameter and an output may share a name (a text's `size`), and only a
  parameter has a value at another time. An attribute whose whole value is `ref(...)` is a plain wire; a reference
  inside a longer expression is a wire into that expression (`t => ref("audio").level * 40 + 10`). Arithmetic stays
  an expression: the source never spells `sin(t * 2) * 40` as elements that add and multiply.
- **Ids are string literals.** Never a variable, a parameter of a function of one's own, or a string put together, so
  the compiler and the graph find every wire without running anything, and renaming an id rewrites every `ref`, `prop`
  and `size` naming it in one edit.
- **Outputs are typed**: Number, Vec2, Color, Path, Points, Text, Image, Mask, Field. Each kind of element declares its
  outputs in the compiler's table of kinds. A Number goes where a Field is wanted (a constant field); a Field or a Path
  becomes an Image only through an element that draws it. A wrong type is a compile error that names what fits there.
- **Containers are regions.** The children of a `Transform`, `Repeat`, `Instances`, `Solver` or `Loop` are inside it; a
  reference from outside to an element inside is a compile error, and `ref("sim").prev` (a Solver's last step) is read
  only inside that Solver.
- **Errors at compile time**: an unknown id (with the nearest ids), a wrong type, a reference into a region, a cycle
  (with its path), and a value per element used where only a value per frame is allowed.
- **Audio drives values** (decided for 1.0): `ref("music").level` (loudness, 0 to 1) and `ref("music").band(k)` (one of a
  fixed set of frequency bands) of an audio element. They are read from an analysis of the file made once, when it is
  imported, at the frame rate, so a value still depends only on `t` and frames stay cacheable (the analysis's hash is
  part of the key).

## Domains: how often an expression runs

The same syntax compiles to one of three things, by where it is written:

- **Per frame** `t => …`: once a frame, on the stack machine. Every tier below.
- **Per element** `(t, p) => …`: once per copy, unit or point, with `p.i` (index), `p.n` (how many), `p.u` (0 to 1
  along them), `p.id`, `p.x`, `p.y` and the point's own columns. Each text unit (tier 1) and each copy of a `<Repeat>`
  are this domain; `(t, p)` is the way to write it; `(t, i) => …` on a `<Repeat>` and `(t, u, units) => …` on a text's units (built, PR 1110) stay as short forms for `p.i` and `p.n`, compiled through the same path. It compiles to a native loop over
  all of them on several threads (the stack machine was 4.6 times slower in the prototype), later to WGSL; the result
  does not depend on the order or the number of threads.
- **Field** `(t, p) => …`, where `p` is a point in space, evaluated where it is sampled: after 1.0, with the point-set
  type (it changes the format's version).

**Which to write** (the agent guide and lint say so): a small calculation per frame is an expression; one per point or
per pixel is a `(t, p)` function; points, shapes, pictures, fields, text and any step worth its own parameters are
elements.

**How many** (the owner: as many as the hardware allows). Starting targets, raised as they are met: per-element
expressions for 1,000,000 elements in 8 ms of CPU a frame on the Mac (all cores), and as many instanced copies drawn
at 30 fps at 1080p; `<Repeat>`'s ceiling of 100,000 copies rises to what that measures. Speed is tuned by hill
climbing on a fixed benchmark (`moga-play --report`, the same projects every run): change one thing, keep it only if
the frame time drops and the frames stay the same.

## What a file may not do

The subset only parses, it never runs, so every element and wire is found statically:

- One element is one box in the graph, with an id (lint adds a missing one).
- An effect is a child of what it changes, never a sibling wired to it ([effects](#effects-groups-mattes-and-stacking)).
- `const` names, functions of one's own and `map` over written data (tiers 1 to 3) are inlined or unrolled when
  compiling; nothing else holds a value.
- No spread attributes, computed element names or `cond && <X />`: an element shown or not says so with `when={…}`
  (tier 1), so the switch is visible in the graph too.
- An expression is pure: it reads `t`, `p`, parameters and references only.

## Effects, groups, mattes and stacking

Decided 2026-12-13 by VeReach: an effect is written inside what it changes, as After Effects' effect controls hang on
a layer; a wire (`ref`) is only for what crosses between elements.

- **A group is only a folder.** `<Group>` is how the timeline folds rows: groups nest in groups, hold any number of
  elements (several videos included), and draw nothing. A group takes no slot in the stacking order: its children
  stack as if it were not there, in the container that holds it. It has no transform, opacity, effect or time of its
  own; its bar in the timeline runs from its earliest child's start to its latest child's end (worked out, never
  written), and dragging it moves every child (each one's own start and end is written). An effect put on a group is a
  compile error that says to put it in the element it changes.
- **What does draw as one.** A **composition** is its own file with its own size, frame rate and time (After Effects'
  precomposition), used again elsewhere; trimming, speed or a loop over several elements makes them one. A
  **`<Transform>`** moves, scales, fades or masks its children together and may carry effects (applied to them put
  together, so it is drawn to an offscreen picture first; without effects it costs nothing more). It is the engine's
  container that was called `Group` until 2026-12-13; the converter renames it.
- **Effects nest in an element.** An **effect** (`Blur`, `Glow`, `Shader`, `Grade`, `Displace`…) is not a layer. The
  effect children of an element are its effect stack, applied in source order, top first, as the effect controls panel
  lists them: `<Video id="clip" …><Shader … /><Glow radius={18} /></Video>`. The video is drawn once. In the graph an
  element's effect stack is a chain inside its box.
- **Where an effect applies, three ways.** Inside an element or a `Transform`: that alone. As a layer of its own (an
  adjustment, as [grading](grading.md) built it): everything under it in its composition or `Transform` (a group does
  not stop it). As a layer with `to={[ref("a"), ref("b")]}`: only the elements named, wherever they are in the stack,
  as if each carried it last in its own stack with the same values. The third is freer than After Effects, where an
  adjustment applies only to what is under it; in the timeline it shows as wires from the adjustment's row.
- **Mattes and other inputs are wires.** `matte={ref("logo")}` on any element takes any other element in its container
  as its matte, not only the one next to it. Connecting a matte in the Studio writes `show={false}` on its source, as
  After Effects turns off the matte layer's eye: computed, not put in the picture. The eye in the timeline adds or
  removes that attribute. A displacement map or a second input is a wire the same way.
- **Stacking: later in the source is on top; the timeline shows it upside down.** The source keeps the painter's order
  of HTML, SVG, React and canvas (and of MOGA's JSON): what comes later is drawn over what came before. The timeline
  shows the last element in the top row, as After Effects and Figma do. So "an adjustment applies to what comes before
  it in the source" and "to every layer under it in the timeline" are the same rule. An effect stack is not turned
  upside down: it is an order of work, not of stacking.
- **Three views of one source**: the timeline (stacking and time), the inspector (the selected element's parameters
  and effect stack), the [graph view](graph-view.md) (how data flows: references, mattes and `to` as wires).

## When a reference breaks: the rest still draws

A broken reference never stops a whole composition from drawing. What can be degraded is, per attribute or element;
the value it falls back to depends on the source alone, so every device, the preview and the export draw the same.

| What                                                                                   | What is drawn                                                                                                                                       | Code                                                           |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| A reference to an id that is gone, of the wrong type, or into a region                 | that attribute takes its kind's default; the element is marked; everything else draws                                                               | `unknown-ref` (with the nearest ids), `ref-type`, `ref-region` |
| A cycle                                                                                | every attribute on it takes its default; the error names the whole cycle                                                                            | `cycle`                                                        |
| One expression that does not compile                                                   | that attribute only                                                                                                                                 | its own code                                                   |
| A media file or an imported file missing, a component tag unknown                      | a placeholder box                                                                                                                                   | `missing-file`, `unknown-component`                            |
| A file that does not parse, a format version it does not know, no composition exported | the whole file fails; the preview keeps its last good compile, and live sync holds the file until it parses ([tsx-format](tsx-format.md#recommend)) | `parse`, `version`, `no-export`                                |

- The default, never "the last value it had": that would differ between devices and between preview and export. The
  last good compile is kept only for a file that does not parse, and only in the preview.
- Exporting with a degraded attribute asks first; a file that fails whole is not exported.
- A reference left dangling by a sync merge is handled the same way: the merge never fails (it works on the tree, not
  on what references mean), the compiler degrades, the person is told.
- Deleting an element in the Studio cuts every reference to it and gives each input the value it had at the playhead
  ([graph view](graph-view.md)).
- Checked: no edit or sync makes the compiler or the renderer panic, and every dangling reference has exactly one
  diagnostic ([tsx-format](tsx-format.md#checked)).

## Tier 1: needed for the component rewrite and most AE use (first)

| What                          | Written                                                                                                                                                       | Notes                                                                                                                                                                                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conditions                    | `a > b`, `===`, `&&`, `\|\|`, `!`, `c ? a : b`                                                                                                                | a `select` instruction; booleans are a type                                                                                                                                                                                                                                  |
| Local names                   | `(t) => { const k = clamp(t / 0.4, 0, 1); return k * k; }`                                                                                                    | `const` only (no reassignment), a block of `const`s and one `return`; slots in the stack machine                                                                                                                                                                             |
| Keyframes under an expression | `value` as above                                                                                                                                              | drag edits the keys                                                                                                                                                                                                                                                          |
| Noise                         | `noise(x, seed)`, `noise(x, y, seed)`, `wiggle(freq, amp, seed?)`, `hash(p.id, seed)`                                                                         | seeded, smooth (`hash` is not smooth: a number in [0, 1) per key, for a copy's own random value, by id and never by index); the seed defaults to a hash of the element's id and parameter, so two wiggles differ without a seed and stay the same every run                  |
| Loops of keyframes            | `loopOut("cycle" \| "pingpong" \| "offset" \| "continue")`, `loopIn(...)`                                                                                     | time-evaluation work (`eval::keys`)                                                                                                                                                                                                                                          |
| A value at another time       | `valueAt(t - 0.2)` of the same parameter's keyframes                                                                                                          | its keyframes only, never its own expression at another time (that is state)                                                                                                                                                                                                 |
| Easing by name                | `ease("out(4)", s)`, `ease(token("spring.bouncy"), s)`                                                                                                        | the curve names `eval::keys` already reads; `s` in [0, 1]                                                                                                                                                                                                                    |
| Tokens                        | `token("shape.corner.large")` (16), `token("motion.duration.medium-2")` (0.3), `token("typescale.body-large.fontSize")`                                       | a token that is one number (px, seconds, a number), with or without `md.sys.`, read when compiling. A colour is written as one (`fill="{md.sys.color.primary}"`), so it follows the theme; a spring or easing token goes to `ease`                                           |
| The element's own time        | `duration` (seconds), `start`                                                                                                                                 | the clip or instance it is in; a component times its exit with `t > duration - 0.4`                                                                                                                                                                                          |
| A string parameter            | `len(title)`, `empty(kicker)`, `cjk(title)`                                                                                                                   | numbers and booleans from a string parameter (characters, empty, has Chinese, Japanese or Korean); strings themselves are not computed with                                                                                                                                  |
| Drawn or not                  | `when={!empty(kicker)}` on any element                                                                                                                        | false: not drawn and not laid out (its gap goes too); may depend on `t`                                                                                                                                                                                                      |
| Each unit of a text           | in `unitY`, `unitOpacity`, `unitScale`, `unitBlur`: `(t, p) => ease("out(3)", clamp((t - p.i * 0.05) / 0.3, 0, 1))` (or the built short form `(t, u, units)`) | the per-element domain above: `p.i` is the unit's index, `p.n` how many there are and `p.u` its place from 0 to 1; `split="auto"` splits Chinese, Japanese and Korean by character and other text by word (`"chars"`, `"words"` as today); `stagger` stays as the short form |

## Tier 2: what makes it more than AE (next)

- **Vectors and colours** as above.
- **Another element's parameter and outputs** ([references](#references-one-way-to-name-another-element)): `ref("id")`, `ref("id").out` and `prop("card", "x")`, `prop("card", "opacity", t - 0.1)` (its value, at another time
  too). `size("id")` joins the same graph, and stops being "0 until laid out this frame": the graph says what is laid
  out first.
  - **Cycles** are compile errors that name the path (`card.x → title.y → card.x`). A parameter reading itself at
    another time through another element is a cycle too.
  - **Cache keys** carry the dependencies: a segment's hash includes the content of every node it reads, or a change
    elsewhere would leave a stale frame.
  - **Renames**: references are by element id, which is stable (sync's birth stamps, [tsx-format](tsx-format.md#recommend));
    a reference to an id that is gone is a lint error with the nearest ids.
- **Functions of one's own**: `const bounce = (s) => ...` at the top of a file, pure, typed from use, inlined where
  called. No recursion (a cycle in the same graph).

## Tier 3 (last)

- **Mapping literal data**: `const items = [{ label: "A", x: 0 }, ...]` at the top, and `{items.map((d) => <Text id="item" text={d.label} x={d.x} />)}`
  in the tree. Only over an array written in the file, so it unrolls when compiling into a `<Repeat>` with `d` read by
  `i`. Each copy's id is the template's with its index (`item-0`, `item-1`…), or `d.id` when the data has one. Dragging a parameter written
  `d.x` on one copy writes `items[i].x`; other parameters of a copy are not draggable (edit the template). In sync the
  whole `map` is one value until it is unrolled in the tree (later).

## What it changes

- **Compiler**: static types (number, boolean, vector 2/3, colour, string parameter), `const` slots, inlining, the
  dependency graph and its order, cycle errors. Every error has a file, line, column and code, as today.
- **Stack machine**: `select`, comparisons, slot load and store; still scalar.
- **Cache**: `uses_t` follows the graph (a value reading one that moves moves too); `noise` and `wiggle` are seeded, so
  cacheable; keys include tokens and dependencies.
- **Checks**: name resolution, types, argument counts, cycles; `Date`, `Math.random`, `fetch` and the like refused as
  unsupported syntax (as today). There are no loops (`map` only over a written array), so an expression ends; a
  ceiling on instructions after inlining (10 000) keeps one from being huge.
- **Writing back a drag**: literals and keyframes only, as today, plus the keyframes under `value` and a data field in
  tier 3.
- **Sync**: an expression is one attribute's value in the tree; two copies changing one expression at once keep the
  later one ([tsx-format](tsx-format.md#recommend)).

## Who does what

- **wgpu work** (`engine/src/format.rs`): the syntax, types, graph, stack machine, `when`, per-unit `u`, `token`,
  `len`/`empty`/`cjk`, `prop`, functions, `map`.
- **Time evaluation** (`engine/src/eval`): `loopIn`/`loopOut`, `valueAt`, `ease(name, s)` with the curve names it owns,
  `value` under an expression, `duration` and `start` of a clip.
- Each tier lands with examples in `engine/fixture/source/` and its errors in the format's error page, and passes
  `test/tsx-tree.test.ts` (the sync tree is unchanged by any of it: expressions are attribute source).
