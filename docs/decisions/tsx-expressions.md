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

## Tier 1: needed for the component rewrite and most AE use (first)

| What                          | Written                                                                                                                  | Notes                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conditions                    | `a > b`, `===`, `&&`, `\|\|`, `!`, `c ? a : b`                                                                           | a `select` instruction; booleans are a type                                                                                                                                                                                                                                                                                  |
| Local names                   | `(t) => { const k = clamp(t / 0.4, 0, 1); return k * k; }`                                                               | `const` only (no reassignment), a block of `const`s and one `return`; slots in the stack machine                                                                                                                                                                                                                             |
| Keyframes under an expression | `value` as above                                                                                                         | drag edits the keys                                                                                                                                                                                                                                                                                                          |
| Noise                         | `noise(x, seed)`, `wiggle(freq, amp, seed?)`                                                                             | seeded, smooth; the seed defaults to a hash of the element's id and parameter, so two wiggles differ without a seed and stay the same every run                                                                                                                                                                              |
| Loops of keyframes            | `loopOut("cycle" \| "pingpong" \| "offset" \| "continue")`, `loopIn(...)`                                                | time-evaluation work (`eval::keys`)                                                                                                                                                                                                                                                                                          |
| A value at another time       | `valueAt(t - 0.2)` of the same parameter's keyframes                                                                     | its keyframes only, never its own expression at another time (that is state)                                                                                                                                                                                                                                                 |
| Easing by name                | `ease("out(4)", s)`, `ease(token("spring.bouncy"), s)`                                                                   | the curve names `eval::keys` already reads; `s` in [0, 1]                                                                                                                                                                                                                                                                    |
| Easing over seconds           | `ease("out(4)", t - 0.2, 0.8)`                                                                                           | seconds into a move and how long it takes, as the stage's `ctx.ease(ease, s, dur)`: a curve over its duration, a spring token over the time it takes to settle (its third argument is not read)                                                                                                                              |
| Tokens                        | `token("shape.corner.large")` (16), `token("motion.duration.medium-2")` (0.3), `token("typescale.body-large.fontSize")`  | a token that is one number (px, seconds, a number), with or without `md.sys.`, read when compiling. A colour is written as one (`fill="{md.sys.color.primary}"`), so it follows the theme; a spring or easing token goes to `ease`                                                                                           |
| The element's own time        | `duration` (seconds), `start`                                                                                            | the clip or instance it is in; a component times its exit with `t > duration - 0.4`                                                                                                                                                                                                                                          |
| A string parameter            | `len(title)`, `empty(kicker)`, `cjk(title)`, `words(title)`, `unitsOf(title)`, `side === "right"`                        | numbers and booleans from a string parameter (characters, empty, has Chinese, Japanese or Korean, its words, the units `split="auto"` makes, is it this text); strings themselves are not computed with                                                                                                                      |
| Drawn or not                  | `when={!empty(kicker)}` on any element                                                                                   | false: not drawn and not laid out (its gap goes too); may depend on `t`                                                                                                                                                                                                                                                      |
| Each unit of a text           | in `unitY`, `unitOpacity`, `unitScale`, `unitBlur`: `(t, u, units) => ease("out(3)", clamp((t - u * 0.05) / 0.3, 0, 1))` | `u` is the unit's index and `units` how many there are, as `i` is in `<Repeat>`; `split="auto"` splits Chinese, Japanese and Korean by character and other text by word (`"chars"`, `"words"` as today); `stagger` stays as the short form; `unitMask` shows each unit only inside its line's box, so it rises out of a mask |

## Tier 2: what makes it more than AE (next)

- **Vectors and colours** as above.
- **Another element's parameter**: `prop("card", "x")`, `prop("card", "opacity", t - 0.1)` (its value, at another time
  too). `size("id")` joins the same graph. Until then it lays out on demand: an element not laid out yet this frame
  (a plate drawn under the row it backs) is laid out when it is read, from the containers being drawn, and inside a
  component it names the instance's own element.
  - **Where an element is** is built first, for cameras ([camera](camera.md), point 4a): `positionOf("id").x` (y, z), its
    centre in its container carried by its parents, and `depthOf("id")`, its distance ahead of the eye of the camera
    filming there along its view axis, both this frame. They are found in the nearest container being drawn that holds
    the id; an unknown id is `unknown-ref`, and an element placed through measures by where it is itself is
    `measure-cycle`, naming the loop (a camera's focus, zoom and blur may read depths; where it stands and looks may
    not read a depth).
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
