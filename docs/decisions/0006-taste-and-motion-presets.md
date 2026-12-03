# 0006 Taste files and audited motion presets

Date: 2026-12-01 · Status: accepted

## Context

- The first judge (ADR 0001, Judge) scored against `judge/rubric.md`, a fixed rubric inside the framework. It
  held one project's taste (Tobs claims, real avatars, holds under 3 s), so it could not travel to another project,
  and an artistic piece that holds a still on purpose was marked down.
- The judge saw contact sheets. Still frames show layout and copy; they cannot show motion, so its motion scores
  were guesses.
- Keyframes were written by hand with any spring token, so nothing said which element used which motion, and no
  rule could tell whether a move suited its purpose.

WeftCut solved the first problem (its ADR 0126, "Styles are packages, and TASTE.md is read, not written"). We take
its shape.

## Decision

**Style packages and TASTE.md.**

- A style is `styles/<name>/STYLE.md`: YAML front matter (`seed`, `variant`, `tokens`, `maxHold`,
  `motion.presets`, `motion.limits`) and prose that says what the style is going for. Every file in the package
  counts toward a SHA-256 identity. Built-ins ship in MOGA's `styles/` (`m3-expressive`); a project may add its own
  under `<project>/styles/`, which never shadows a built-in.
- A project's `TASTE.md` says `extends: <style>[@<hash prefix>]`, overrides fields, and adds prose. MOGA only reads
  it (`moga taste`). Reads never fail: a bad field is dropped with a diagnostic, an unknown style falls back to the
  default, a stale pin is a diagnostic.
- Craft floors hold under every style. Of the motion limits only the speed limit is a floor: a style or a taste may
  lower it, never raise it. Everything else is taste.

**Motion presets.**

- A preset is a named list of steps (`prop`, `from`, `to`, `at`, `ease`) with a **role**: enter, exit, emphasis,
  hold, progress. Values may be relative to where the layer rests (`"+60"`); a use's `by` replaces the distance.
- A layer says `motion: [{ "use": "rise", "at": 0.3, "by": 90 }]`. Compile expands it into keyframes that remember
  their preset and role, so `moga motion` can list, for every element, which preset it uses and its measured curve.
- The examples in a style are examples, not a template (WeftCut's bench: examples become every model's answer). A
  project writes new presets in TASTE.md in the same vocabulary.

**Motion is audited from numbers, not pictures.** Every spring's unit step is measured (overshoot, settle time,
peak speed), multiplied by the distance an edge travels, and checked by role:

| Principle (Thomas & Johnston, _The Illusion of Life_) | Rule                 | Default (m3-expressive)                                                     |
| ----------------------------------------------------- | -------------------- | --------------------------------------------------------------------------- |
| Slow in and slow out                                  | `motion/linear`      | No constant-speed timing outside a progress preset                          |
| Timing                                                | `motion/slow-settle` | Settles within 1 s (enter, emphasis), 0.5 s (exit)                          |
| Exaggeration (in proportion)                          | `motion/overshoot`   | ≤ 12 % on enter and emphasis, ≤ 2 % on exit; opacity and colour never       |
| Overlapping action                                    | `motion/stagger`     | Entrances of different layers ≥ 0.03 s apart (never the same frame)         |
| Staging (exits make room)                             | `motion/exit-slower` | A layer leaves no slower than it arrived                                    |
| Timing, legibility                                    | `motion/too-fast`    | Peak edge speed ≤ 1800 px/s at 1080p (60 px per frame at 30 fps)            |
| Secondary action                                      | `motion/dead-hold`   | Something moves at least every `maxHold` s (3), or the taste says otherwise |
| (the document says what it does)                      | `motion/hand-keyed`  | `review`: keyframes without a preset                                        |

The spring values are the m3e-kit's Material 3 Expressive tokens: spatial springs (position, size) may overshoot,
effects springs (opacity, colour) are critically damped. Apple's spring model (duration and bounce, WWDC23 "Animate
with springs") leads to the same split: most motion settles without bounce, bounce is a deliberate choice. The
Tobs promo-pv kit's motion reference gave the stagger and hold numbers.

**Severity gets a third level.** `review` is a departure to confirm, not a defect: hand-keyed motion, a hard cut,
a long hold.

**The judge judges stills only**, following `judge/judge.md` against the style's and TASTE.md's prose:
legibility, hierarchy, composition, taste, copy. `judge/rubric.md` is gone; its Tobs content is
`examples/tobs/TASTE.md`.

## Consequences

- One taste feeds the stage (scheme, presets), the rules (limits, `maxHold`) and the judge (prose).
- Every element's motion is named, so a person can ask "which preset is this, and is its curve right?" and get
  numbers (`moga motion`).
- Moving the teaser to presets kept every frame except two fixes it found: the CTA popped twice (its asset and its
  layer both keyed scale), and the press's release overshot below zero. The cards pop with `grow` now: popping
  a 520 px card from nothing peaked at 3669 px/s.
- The speed rule measures edges of position, size and scale; rotation and colour have no speed rule yet.

Sources: WeftCut ADR 0126; F. Thomas and O. Johnston, _The Illusion of Life_ (1981); Material 3 motion
(m3.material.io/styles/motion, springs as published in material-components-android `docs/theming/Motion.md`);
WWDC23 session 10158 "Animate with springs".

## Recipes and chat modes (prototype)

A motion preset moves one element. Most requests are several elements decided together: a lower third is a plate, a
bar, a name and a role, placed in the title-safe area, arriving in a set order and leaving faster than they came. A
weaker model gets those decisions wrong one at a time, and spends steps finding out. **A recipe makes them once**:
`recipes/<name>.ts` (MOGA's, or the project's own, which win) exports `{ mode, description, params, build }`, written
by a strong model or a person; `use_recipe { composition, recipe, params, at, id }` runs it and puts its elements in,
ids prefixed with `id` so edit_elements reaches them and a second call rebuilds them in place. It is a function, not a
template: the inputs (text, items, a clip, a side) shape the layout and the timing (a line holds for its reading time).

Footage is cut, not keyframed. **`sequence`** lays shots end to end on one track: each clip paired with its own sound
(a video element is silent), J and L cuts as `lead`/`lag`, dissolves as an overlap, cutaways over the cut with the
sound under them running on, a music bed ducked under every shot that speaks. It reads the shots back from the
elements, so `change: [{ shot, dur }]` ripples the rest instead of leaving a gap. The document holds only ordinary
elements.

**A chat may have a mode** (`new_chat { mode: motion | edit }`): its operations are sent from the start (toolset.ts),
the system prompt carries a short brief of what a professional in that craft decides and in which order, and the
recipes of that mode listed as signatures (`lower-third(name, role?, side="left", hold?)`). A chat with no mode is
unchanged. Recipes run with MOGA's permissions like a project's lint rules, and `import_item` never copies one.
