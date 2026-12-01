# Taste from feedback

A person's taste is what they keep and what they reject. MOGA turns both into rules, so nothing they said is lost when
the video is fixed, and the next video starts out knowing it.

```
note (good / bad)  →  features  →  distill  →  proposal  →  accept_rule  →  TASTE.md rules:  →  lint (taste/<id>)
      ↑ person or judge          measured at the note's layer           person or agent     ↑ CI: rule vs its cases
```

## 1. Cases: notes with a verdict

Any review note can carry `verdict: "good"` (keep doing this) or `"bad"` (never again), plus `tags`. Anchor it to a
layer when the point is about one element (a card, a headline, a track); a note without a layer is about its scene.

```json
{ "id": "n1x2", "t": 3.2, "scene": "team", "layer": "card1", "text": "card bounces too much", "verdict": "bad", "author": "vain" }
```

`add_note { composition, t, text, layer?, verdict?, tags? }` writes one. A bad case is also an open note to fix; a good
case is a keeper and never counts as open.

Marks in the library (`mark_example`, what the Studio's good and bad buttons write) are cases too: a mark on a
composition counts with its layer (or its only circled layer), else its scene, and its note and tags are the words
`distill` reads. Their case ids start with `library:`. Marks on a reference video are not cases of a composition; they
say what to copy, and `compare { composition, example }` measures a copy against exactly that stretch and region.

## 2. Features

`features { composition, scene?, layer? }` lists what can be measured about a layer: its entrance and exit (preset,
time, time after the cut, spring stiffness, damping and bounce, overshoot, settle, peak speed, distance), text (size at 1080p,
split, stagger, typing rate), blur peak, press, and its scene (transition in and out, length). `cases` lists every
good and bad note in the project, measured. `pick_variant` turns a choice between variants into cases: the pick is
good, the others bad.

## 3. Distill

`distill` compares bad cases with good ones feature by feature. A feature on which every bad case lies beyond every
good one becomes a proposal: a `max` or `min` halfway between, or the names to avoid (`not`). Proposals are ranked by
how many cases back them, then by whether the person's own words point at the feature ("bounces" → overshoot, "早" →
time after the cut), then measured bounds before name lists, then by the size of the gap. Features that only say what
a layer is (its type, its component) are never proposed. Nothing is applied.

## 4. Accept

A proposal learned from text cases is scoped to text about as big as the bad cases (`where: { type: text, feature: text.size, min }`), so a rule about headlines leaves small labels alone. `accept_rule { rule }` writes a proposal, as is or adjusted, into TASTE.md:

```yaml
rules:
  - id: calm-entrances
    feature: enter.overshoot
    max: 0.055
    severity: warn
    because: card bounces too much; button pops like a toy
    cases:
      - { id: teaser#n1x2, verdict: bad, value: 0.095 }
      - { id: teaser#n1x3, verdict: good, value: 0.015 }
```

It refuses a rule that contradicts its own cases. A person can also write rules by hand in the same shape.

## 5. Enforce and keep honest

Lint applies every rule to every layer (scene.* features once per scene) as `taste/<id>`, with the person's reason in
the fix. CI checks each rule against the values its cases had when it was accepted: an edit that loosens or tightens
a rule past what the person said fails as a taste regression.
