# Taste from feedback

A person's taste is what they keep and what they reject. MOGA turns both into rules, so nothing they said is lost when
the video is fixed, and the next video starts out knowing it.

```
note (good / bad)  →  features  →  distill  →  proposal  →  accept_rule  →  TASTE.md rules:  →  lint (taste/<id>)
      ↑ person                   measured at the note's layer           person or agent     ↑ CI: rule vs its cases
```

## 1. Cases: notes with a verdict

Any review note can carry `verdict: "good"` (keep doing this) or `"bad"` (never again), plus `tags`. Anchor it to an
element when the point is about one (a card, a headline, a nested composition); a note without one is about the moment.

```json
{ "id": "n1x2", "t": 3.2, "layer": "card1", "text": "card bounces too much", "verdict": "bad", "author": "vain" }
```

`add_note { composition, t, text, element?, verdict?, tags? }` writes one. A bad case is also an open note to fix; a good
case is a keeper and never counts as open.

Marks in the library (`mark_example`, what the Studio's good and bad buttons write) are cases too: a mark on a
composition counts with its element (or its only circled element), and its note and tags are the words
`distill` reads. Their case ids start with `library:`. Marks on a reference video are not cases of a composition; they
say what to copy, and `compare { composition, example }` measures a copy against exactly that stretch and region.

## 2. Features

`features { composition, element? }` lists what can be measured about an element: its entrance and exit (preset,
time, time after the cut, spring stiffness, damping and bounce, overshoot, settle, peak speed, distance), text (size at 1080p,
split, stagger, typing rate), blur peak, press, its colour and place (below), and the composition it is in (transition in and out,
length, palette, fill, balance, type scale). `cases` lists every
good and bad note in the project, measured. A choice between variants becomes cases by marking them (`mark_example`): the pick
good, the others bad.

### Colour and layout

What a composition looks like is measured from the document too (`core/design-features.ts`), so feedback on the look
becomes a rule like feedback on motion. Colours are read in the composition's theme, as OKLCH:

| feature                                                                                        | what it measures                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `color.lightness`, `color.chroma`, `color.hue`                                                 | the layer's own colour (a text's `color`, a box's or shape's `fill`): L 0–1, C 0 (grey) to about 0.37, hue in degrees                                                                                                             |
| `color.family`                                                                                 | the hue as a person names it: neutral, brown (a dark, weak orange or yellow: what people call 土), red, orange, yellow, green, cyan, blue, purple, pink                                                                           |
| `color.token`                                                                                  | the token it is painted with, or `raw`                                                                                                                                                                                            |
| `color.brandDistance`, `color.hueOffBrand`                                                     | for a colour (not a grey): ΔE in OKLab × 100 to the nearest brand colour (primary, secondary, tertiary, the project's own colour tokens), and degrees of hue from the nearest brand hue                                           |
| `color.contrast`                                                                               | a text's WCAG contrast against what is painted right behind it (the box under it, else the composition's background)                                                                                                              |
| `composition.bgLightness`, `composition.bgChroma`, `composition.hues`, `composition.chromaMax` | the background, how many hue families the composition uses, its loudest chroma                                                                                                                                                    |
| `layout.edge`, `layout.gap`, `layout.alignOff`, `layout.area`                                  | the layer's box at rest, in 1080p pixels: distance to the frame's edge, to its nearest separate element (a label on its card is not separate), to the nearest shared edge or centre line (0: aligned), and its share of the frame |
| `composition.fill`, `composition.balance`, `composition.margin`                                | how much of the frame is covered, how far the visual weight (area × distance from the background) sits from the centre (0 centred, 1 in a corner), the closest any element comes to the edge                                      |
| `composition.typeRatio`, `composition.typeSizes`                                               | the largest text size over the next one, and how many sizes are used                                                                                                                                                              |

Text boxes are estimated from the text (CJK one em a character, Latin about half), so layout features are close, not
exact; the render lint (`layout/collision`, `layout/crowded`, `a11y/contrast`) measures painted frames.

## From words to a rule

Most vague feedback on a look can be measured. `list_features { words, composition?, element? }` says which
features a person's words point at ("颜色有点土" → chroma, lightness, family; "太挤了" → gap, edge, fill), with what
each means in plain Chinese, how to make variants that differ in it alone, and its value now. The agent then:

1. asks which one the person means, offering the two or three likeliest (too grey? too dark? brownish?);
2. makes two or three variants that change only that feature, and shows them side by side;
3. records the choice with `mark_example` (the pick good, the rest bad);
4. after a few picks, runs `distill` and offers the top proposal in the person's words, with its number;
5. writes it with `accept_rule` only when they agree.

The `/rule` skill walks the agent through it. What no number captures ("感觉廉价" with no feature behind it) stays a
note.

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

## 5. Rules are library items

A project's rules (TASTE.md `rules:` and those of the style it extends) are 素材 of their own kind, `rule`: `browse`
lists each with its bound, its reason and how many good and bad cases back it; they file in folders like anything else;
and @ in a chat (`refs` kind `rule`) hands the agent the rule as data (`<mention kind="rule" bound=… lint="taste/<id>">`
with its reason and cases). A rule travels to another project with its taste (`export_item taste`).

## Rules as code

Some standards are more than a bound on one feature: a share of the frame in the brand colour, a relation between
elements or nested compositions, a measure taken on the painted pixels. The agent writes those as code with its own file tools:
`lint/<id>.ts`, a module that does

```ts
export default {
  description: '品牌主色在每个画面里至少占 5%',
  severity: 'warn', // error | warn | review
  frames: true, // paint each shot's middle frame; themes: ['light', 'dark'] for both
  check({ doc, groups, features, color, frames }) {
    // features(element) is every feature above; frames[i].at(x, y) is a pixel in composition pixels
    return [{ layer: 'intro', message: '…', fix: '…' }];
  },
};
```

`check_lint_rule { id }` then loads it and runs it on every composition: it says why the file does not load or run,
or lists what it finds on each composition now; without id it lists every code rule and whether it loads. A rule that
does not load is an error on every lint until it is fixed. Lint reports its findings as `project/<id>` on every composition and asset, so
`guard_example` can prove one catches a bad example; a rule that reads frames runs only when lint renders.
`delete_lint_rule` removes one and its place in the library's folders. Code rules are library items of kind
`rule` like taste rules (`规则 · 代码`), and @ hands the agent the file. They run with MOGA's permissions, like any
code in the project; only the project's own `lint/` folder is loaded, and `import_item` never copies their code.

## Every edit is checked

Every operation that edits an asset or a composition (`put_asset`, `put_composition`, `set_props`, `edit_elements`,
`patch_composition`, …) answers with `lint`: the counts and the worst issues of the data rules, taste rules and code
rules that need no painting, measured on the target right after the change. Whoever made the change sees what it broke
in the same answer; a full `lint` adds the render rules.

## 6. Enforce and keep honest

Lint applies every rule to every element (composition.* features once per composition) as `taste/<id>`, with the person's reason in
the fix. CI checks each rule against the values its cases had when it was accepted: an edit that loosens or tightens
a rule past what the person said fails as a taste regression.
