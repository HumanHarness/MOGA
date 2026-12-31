---
name: elements
kind: guide
description: How a composition is written, each element and what it takes, and a layer's nodes and effects (Draw, Output, Blur, Glow, Shadow, Grade, text on a path, Units, path operations). Read it before you write a kind of element, node or effect this project does not use yet, instead of searching MOGA's source.
---

A composition is a TSX file, `compositions/<name>.tsx`: use `read`, `edit` and `write`. Each write returns compile errors to fix next. Over MCP, use your own file tools and call `lint { composition }` after every write. Do not read MOGA's own source or examples to find the format: build from this, and `lint { composition }` names any attribute that is wrong, with the nearest one that is right.

The opening timeline folds children when the whole tree would not fit. If you know when something appears, use the built-in `read` to open that part. If you know its id, use `elements` directly. `read { path: "compositions/film.tsx", track: "titles", from: 6, to: 10 }` shows elements overlapping that interval in composition seconds (end excluded). Use `elements: ["badge"]` with `detail: "graph"` to see nodes and connections, or `detail: "properties"` to see attributes and key counts. Use a path when ids repeat. To find editable values by time, give `from`, `to` and `attrs` without `elements`. This returns only overlapping elements with all requested attributes.

For a specific edit try `read { path: "compositions/film.tsx", elements: ["badge/dot"], attrs: ["x"], localAt: 2.5 }`. A node shares its layer’s clock. Omit `localAt` for static attributes such as `start`. Use `detail: "keyframes"` to sample a curve. An attribute or local time request takes priority over `detail` and source paging. Make one edit per `oldText`, changing grouped attributes together and keeping surrounding text unchanged. If the time is between keys, do not treat a neighbour as the requested key. For repeated or folded text read `detail: "full"` with a path or line range. Never paste a summary.

Create a new composition in one write. Every shape, line, arrow, word, icon, chart and character is an element named for what it is, a continuous scene's too: the person points at an element to say what to change, and inside a page they can point at nothing. A page (skill:html-page) is only for a picture elements cannot make (a 3D model, a shader, a simulation): `<Html id="globe" src="pages/globe.html" x y w h />` draws that one object, in a box the object's own size (the frame's only when a 3D set or a simulation is the whole shot); the background, the words and the rest are elements. Declare what someone may tune (a colour, a speed) as the page's params, written `param:<name>="…"` on the element. When a part is worth reusing in another shot or film, make it its own component (skill:component) rather than copying it: films then build from parts like building blocks.

**Small parts at their own size.** A part smaller than the frame (an icon, a badge's pulse, a spinner) is never a full-frame layer: make it a composition of its own size and place it where it is used, once per use.

## A composition

A new file creates a composition. Set even integer `width` and `height` values and an `fps` from 1 to 120. For 720p use 1280×720, 1080p 1920×1080, 2k 2560×1440 and 4k 3840×2160. For vertical, vertical-2k and vertical-4k swap the sides of 1080p, 2k and 4k respectively. Square is 1080×1080, portrait 1080×1350 and 4:3 1440×1080.

```tsx
export const meta = { title: '钱，去哪了？' };

export default (
  <Composition id="film" width={1920} height={1080} fps={30} duration={12} background="{md.sys.color.surface}" theme="dark">
    <Group id="s1" label="blue">
      <Ellipse id="glow" duration={4} x={960} y={540} w={1400} h={1400} fill="{md.sys.color.primary-container}" opacity={0.35} />
      <Text
        id="title"
        duration={4}
        text="钱，去哪了？"
        x={960}
        y={500}
        w={1600}
        size={140}
        weight={700}
        color="{md.sys.color.on-surface}"
        split="chars"
        stagger={0.04}
        unitY={[
          { at: 0.2, value: 40 },
          { at: 0.7, value: 0, ease: 'out(3)' },
        ]}
        unitOpacity={[
          { at: 0.2, value: 0 },
          { at: 0.6, value: 1 },
        ]}
      />
      <Rect
        id="rule"
        duration={4}
        x={960}
        y={620}
        h={8}
        radius={4}
        fill="{md.sys.color.primary}"
        w={[
          { at: 0.6, value: 0 },
          { at: 1.2, value: 240, spring: '{md.sys.motion.spring.expressive.spatial.default}' },
        ]}
      />
    </Group>
    <Group id="s2">
      <Rect
        id="card"
        start={4}
        x={960}
        y={560}
        w={900}
        h={560}
        radius={48}
        fill="{md.sys.color.surface-container-high}"
        scale={[
          { at: 0.3, value: 0.9 },
          { at: 0.8, value: 1, ease: 'out(3)' },
        ]}
      />
      <Text id="amount" start={4} text="¥2,520" x={960} y={520} size={120} weight={700} color="{md.sys.color.primary}" />
      <Rect
        id="spin"
        start={4}
        x={1500}
        y={300}
        w={120}
        h={120}
        radius={24}
        fill="{md.sys.color.tertiary}"
        rotate={[
          { at: 0.4, value: 0 },
          { at: 1.6, value: 180 },
        ]}
      />
    </Group>
  </Composition>
);
```

- **The file** holds imports (default imports of the project's own files and packages), `export const meta` (title, label, icon, description) and `export default` one `<Composition>` with its format: `width`, `height`, `fps`, `duration`, `background`, `theme`, `blend`. No other code runs: no `let`, loops, `.map`, React or `<div>`. Repetition is `<Repeat count>`; a choice is `? :` in a value.
- `<Composition blend="linear">` blends layers in linear light (default). Choose `blend="srgb"` to match browser opacity, layer blend modes and antialiased edges. A nested composition inherits the parent's choice when omitted. An explicit choice applies inside it, then the parent blends the result as one layer. Blur and glow stay in linear light. On a layer or an instance, `blend` selects `normal`, `multiply`, `screen`, `add`, `overlay`, `softLight`, `hardLight`, `difference`, `exclusion`, `darken`, `lighten`, `colorDodge`, `colorBurn`, `subtract`, `divide`, `hue`, `saturation`, `color` or `luminosity`. Overlay multiplies over dark channels and screens over light ones. Soft light uses the top colour to darken or lighten the backdrop more gently. The rest follow the W3C Compositing and Blending definitions (subtract and divide as After Effects has them); hue, saturation, color and luminosity mix the top's hue, saturation or luminance with the backdrop's.
- **Every element has an `id`**, unique among its siblings. Tools name an element by its id, or where ids repeat by the ids from the root joined with `/` (`s2/card`).
- **Times.** Write a composition’s `duration`, a layer’s `start` and `duration`, and keyframe or marker `at` in seconds or whole frames. For `opacityOverLife` and `scaleOverLife`, `at` is a fraction of the particle’s life from 0 to 1. At 30 fps, `start="30f" duration="45f"` starts one second into the parent and lasts 1.5 seconds. A layer defaults to its parent’s start and end. A node inside a `<Layer>` uses its layer’s time. A `<Group>` has no time: its bar spans what it holds.
- **Groups and parts.** A `<Group>` is a timeline folder: it folds layers and other groups under one row and takes only `id`, `displayName`, `label`, `off`, `solo`, `muted` and `locked`. To fade, move, scale, blur, clip or retime several elements as one, write them in a file of their own beside the composition, in the folder named after it (`compositions/film/card.tsx`, `export default () => (<Group id="root">…</Group>)`), and place it: `import Card from './film/card.tsx'`, then `<Card id="card" start={4} duration={3} opacity={…} scale={…} />`. An instance takes the placement, `start`, `duration`, `speed`, `offset`, `blend`, `matte`, and `clip` with `w`, `h` and `radius`; times inside it count from its start. Shapes and text that only share a look go in one `<Layer>` (below) instead. A component of the project (`components/`) is written the same way.
- **Placement.** `x`, `y` place the element's anchor point in its parent's pixels (y down); `scale`, `scaleX`/`scaleY`/`scaleZ` (a stretch of one axis on top of `scale`; `scaleZ` spreads the depth of what follows the element or is inside an instance), `rotate` (clockwise degrees), `opacity` (0 to 1), `z` (depth, under a `<Camera>`), `blur`. `element_params { composition, element, t }` lists the values an element takes and what each is at a moment.
- **Motion blur.** Use `motionBlur={180}` on a moving element or `shutter={180}` on a `Camera` for half a frame of travel. A spinning bar blurs at the ends, scaling and camera zoom blur away from the centre, and a camera tracking a particle can cancel its trail. Use `motionBlurOff` for a sharp element. Straight trails stop at 300 screen pixels.
- **Sound.** Every sound besides a video's own is an `<Audio>` with a file under `media/`. A video plays its own sound (`volume`, `fadeIn`, `fadeOut`, `muted`), so never add its file as an `<Audio>` too, or it plays twice.
- **Camera framing.** A flat or perspective `<Camera>` centres its view in the nearest instance around it with both `w` and `h` positive. An unsized instance inherits that frame. With none the camera uses the composition. In a 400 × 300 instance at (100, 100), the centre is (200, 150) locally and (300, 250) in the composition. `clip` only cuts off what lies outside the box.
- **Camera zoom.** Positive `zoom` keys multiply after easing, so a linear 1× to 4× zoom reaches 2× halfway. A segment touching zero uses ordinary numeric interpolation. Key times are local to the camera.
- **Follow focus.** Set `aperture` above zero and use `focusOn={ref("subject")}` for a moving subject in the camera's container. The distance follows its centre along the view axis without changing aim. Use either `focusOn` or `focusDistance`. To pull focus between subjects, key `focusDistance` with `depthOf("a")` and `depthOf("b")`. To switch without losing a keyed distance, call `move_camera { composition, camera, focus: "subject" }` (`null` brings the parked distance back, a number sets it) instead of editing both attributes; `camera_rig { composition, cuts: true, camera, at }` reads `focus.px`, the distance in focus at that moment, and `notes` (aperture 0 shows no focus).
- **Follow a layer.** `<Camera follow={ref("carrier")} followSpring={{ bounce: 0, duration: 0.5 }} />` makes the camera's eye follow the layer's centre through a spring the engine works out every frame (scrubbing draws what playing draws). Its own `x`, `y`, `z` are then an offset from the layer (default `0, 0, lens`: centred at life size). Not with `parent` or `orient`. Never bake a follow into dense keys; switch with `move_camera { composition, camera, follow: "carrier" | { on, bounce, duration, offset } | null }`, which keeps the place it had and brings it back on `null`.
- **Motion** is keyframes on the attribute itself: `[{ at, value, ease | spring }]`, `at` counts from the element’s own start (`{ at: "30f", value: 100 }`). The expression argument `t` is always in seconds. `ease` is a curve (`'linear'`, `'out(3)'`, `'outBack(1.4)'`) or an ease token; `spring` is a spring token (`'{md.sys.motion.spring.expressive.spatial.fast}'`). An expression of time works too: `opacity={(t) => clamp((t - 2) * 2, 0, 1)}`.
- **Loop numeric keys.** `y={{keys:[{at:0,value:0},{at:0.5,value:80}],loop:"pingpong"}}` goes from 0 to 80 and back every second. `"cycle"` restarts after the last key. Each mode uses the whole span like `loopOut`. Use either `loop` or `expr`. Plain keys keep their usual end behaviour.
- **Stagger copies.** On `<Repeat count={4} gap={90} stagger={0.1} rotateEach={20} scaleEach={0.9} opacityEach={0.75}>`, copy `i` appears `i * 0.1` seconds after the Repeat starts. Its children play from their own starts and turn together by `i * 20` degrees around the grid point. Scale and opacity multiply by `0.9 ** i` and `0.75 ** i`. Copy 0 is unchanged. Defaults are zero delay and rotation, and factors of 1.
- **Follow a Path.** Given `<Path id="route" d="M20 180 Q120 0 600 180" stroke="#888" />`, use `<Rect id="box" w={32} h={32} fill="#fff" motionPath={ref("route")} motionProgress={[{at:0,value:0},{at:2,value:1,ease:"linear"}]} />` beside it. Progress is a fraction of arc length, from 0 (default) to 1, clamped when a spring or expression goes beyond either end. Key it on the moving element's clock. MOGA samples the sibling Path's current geometry and 2D transform before the camera, even with `off={true}`. The moving element keeps its own rotation, scale and depth. Leave `position`, `x`, `y` and `parent` off it. Put a shared transform on the Path or on the instance both are in.
- **Physical springs.** On the destination key, `spring:{stiffness:400,damping:1}` starts at rest at the previous key's time. TSX `damping` is the damping ratio (above 0 through 10). For stiffness k, mass m and damping coefficient c, use `stiffness: k/m` and `damping: c/(2√(km))`. With m=1, k=400 and c=40 the ratio is 1 (critical damping). TSX has no separate mass or initial velocity field.
- **Shared keys.** Several elements can use one set of keys: write `const fade = [{ at: 0, value: 0 }, { at: 0.5, value: 1 }];` at the top of the file (not exported) and `opacity={fade}` on each. A colour, number or `{ keys, loop }` object works the same. It is one definition: a key edited on any of them is written back into the const and changes all of them. To give one element its own, write its keys inline. A `const` function is not a value; call it from an expression instead (`opacity={(t) => grow(t)}`).
- **Path tangents.** A position key bends the path with `path: { out: [40, 0] }` or `path: { in: [-40, 0] }` in pixels. Top-level `in` and `out` are timing handles for a segment ending with `ease: "bezier"`. Unknown keyframe fields fail compilation. Use the suggested spelling, including for tags such as `<Grade>`, `<Glow>` and `<Emitter>`.
- **Standalone rendering.** Run `moga-gpu --source film.tsx --check` first. For frames 0 through 29 use `--from 0 --to 29`. The alternative input `--frames` takes a JSONL display list. If `no-fonts` warns that text may be blank, declare the family in `fonts/fonts.css` under `--media <project>` and set `font` on `<Text>`, or use `--device-fonts` locally. For CPU rendering on Linux install lavapipe (`sudo apt install mesa-vulkan-drivers` on Debian or Ubuntu).
- **Text colours.** In `<Text text="red and blue" marks={[{text:"red",color:"#f00"},{text:"blue",color:"#00f"}]} />`, each entry colours the first match. Repeat a word in the array to colour its next occurrence. Earlier entries win overlaps. Keep `mark`, `markColor` and `markProgress` for one animated highlight. Array colours take precedence on shared glyphs. Use `typed` for a character count.
- **Outlined text.** `stroke="#000" strokeWidth={6}` draws a text's outline over its letters, half inside them, which eats thin strokes and Chinese characters. Add `strokeBehind` to put it behind all the letters: only the half outside them shows, as a caption over footage needs.
- **Text animators:** `split="chars"` or `"words"` with `stagger`, then `unitY`, `unitScale`, `unitOpacity`, `unitBlur` keyed: each unit plays them `stagger` seconds after the one before; `staggerFrom="end|center|edges|random"` (with `staggerSeed`) changes which goes first, `staggerEase="in"` (any curve from 0 to 1) bunches the early ones. Or time each unit itself with `(t, p) => …`: `p.i` is its index, `p.n` how many, `p.u` 0 to 1 along them (`unitY={(t, p) => 40 * (1 - clamp((t - p.i * 0.05) / 0.3, 0, 1))}`); a `<Repeat>`'s copies read `p` the same way. For a look per unit beyond these (its own font, colour, tilt, a slip behind it), wrap the text in `<Units split="chars|words|auto|lines">`: its first child is the `<Text>` (laid out, not drawn), each other child is drawn once at every unit's centre and reads `p.i`, `p.n`, `p.u`, `p.x`, `p.y`, `p.w`, `p.h`, `p.word`, `p.line`, `p.punct`, `p.cjk`; a `<Text>` there with no `text` draws the unit (`font={(t, p) => pick(rand(p.i) * 3, "A", "B", "C")}`, `color={(t, p) => oklch(0.7, 0.17, p.u * 300)}`). `split="lines"` on a `<Text>` itself times its `unit*` values line by line. A text as a path: `<Outline>` around a `<Text>` gives its glyphs as one Path where the text is drawn, for booleans (`<Subtract fill="#fff"><Outline><Text … /></Outline><Rect … /></Subtract>` slices a word), `<Morph>` between two letters, or `<Trim end={(t) => clamp(t, 0, 1)} stroke="#fff" strokeWidth={2}>` to write it on stroke by stroke (`each` trims every contour at once instead of one after another; `offset` turns the span round the path). Dust from a word: in a `<Layer>`, `<Emitter from={ref("word-outline")} on="area">` (or `on="edge"`) gives birth on the path, and each `<Instances>` copy reads where its particle was born as `p.x`, `p.y` (`fill={(t, p) => hsl(200 + p.x / 4, 0.8, 0.7)}`); with `speed={0}` and a copy offset that shrinks to 0 over time, particles gather into the word.
- **Where a text stands.** A `<Text>` without `w` is as wide as its words, and its `align` says which edge stands at `x`: `align="left"` puts its left edge there, `"right"` its right edge, `"center"` (the default) its middle, as point text does in After Effects. With `w` it is a box centred on `x` and `align` lays the lines inside it. An `anchorX` of its own wins over both: px from its left edge, or a share of its width whatever its words, `anchorX="50%"` for its middle.
- **Text along a path.** In a `<Layer>`, `<Text path={ref("ring")} pathOffset={(t) => t / 4} … />` lays its glyphs along that Path (an `<Ellipse>` for a badge rim, a `<Path d=…>` for a wave), each turned to it, its `align` point at `pathOffset` (a share of the length; a closed path loops, an open one shows nothing past its ends); its own `x`/`y` no longer place it, and a `<Units of={ref(…)}>` over it puts each unit on the path too. Use `pathOffset="50px"` to hold the alignment point 50 local pixels along a changing path. A number such as `pathOffset={0.25}` stays a quarter of the way along it. Key `baselineShift` across the path in pixels, positive down for a path going right.
- **Reveal a word in a Row.** Key a `Text` with `reveal={[{ at: 0, value: 0 }, { at: 1, value: 1 }]}`. It reserves that fraction of its natural width and shows the same fraction from the left. At 0 it takes no width and draws nothing. At 1 the whole word shows. `reveal` takes precedence over `w`. Omit it to keep the usual text box, where `w={0}` can still draw glyphs.
- **Colour keys.** Put `colorSpace: "oklab"` or `colorSpace: "lch"` on the key you are moving **to**, just like `ease`. For example, `fill={[{ at: 0, value: "red" }, { at: 1, value: "blue", colorSpace: "oklab" }]}`. Each segment defaults to premultiplied sRGB. LCH follows the shorter hue arc. For gradient keys the choice applies to each matching pair of stop colours over time. It leaves stop positions, the gradient across the box and composition blending unchanged.
- **Colour fonts.** The engine draws COLR colour glyphs. When a glyph has only a CBDT bitmap or OpenType-SVG artwork, the engine skips it and reports the format and glyph in `unsupportedGlyphs` on frames returned by `look`, `still` and `export_frame`. Choose a font with COLR or an outline for that glyph.
- **Gradients** work on `fill`, `stroke` and `Text.color`. Use CSS such as `stroke="linear-gradient(90deg, {md.sys.color.primary}, blue)"` or `color="radial-gradient(circle at 30% 20%, white, blue)"`. Fill and stroke can differ. Each spans the local box, across all glyphs for text. For a horizontal line use `90deg` and for a vertical line `180deg`. Key both stop colours and positions with `fill={[{ at: 0, value: "linear-gradient(90deg, red 0%, blue 80%)" }, { at: 1, value: "linear-gradient(90deg, blue 20%, red 100%)" }]}`. Keep the same kind, direction or radial geometry, and stop count. For a solid endpoint, repeat one colour at every stop.
- **Colours, sizes, eases** are tokens in braces: `{md.sys.color.primary}`, `on-surface`, `surface-container-high`, `primary-container`, `tertiary`…, `{md.sys.motion.spring.expressive.spatial.default}`. A raw `#hex` works too. A colour may be worked out each frame (or per copy, `(t, p)`): `fill={(t) => mix("{md.sys.color.primary}", "#0af", clamp(t, 0, 1))}`, `hsl(h, s, l)`, `oklch(l, c, h)`, `rgb(r, g, b)` (an alpha last if wanted), `c ? a : b`.
- **Nested compositions** are imported and placed like components: `import Intro from './intro.tsx'`, then `<Intro id="intro" start={0} />`. A component from the project's packages is placed the same way, with the params it declares (`search` kind component lists them).

## Elements and their main attributes

Every drawn element also takes `start` and `duration`, the placement above and the switches `off`, `solo`, `muted`, `locked`, `label`.
To show a layer only where another is drawn (a photo inside words), write `matte={ref("words")}` on it and `off` on `words`; `matteMode` is `"alpha"` (default), `"luma"` or `"inverse"`.

| tag                               | attributes                                                                                                                                                                                     |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Text`                            | `text`, `font`, `size`, `weight`, `color`, `align`, `w` (wraps lines), `lineHeight`, `letterSpacing`, `upper`, `reveal`, `typed` (chars), `value` and `digits` (a counter), the text animators |
| `Rect`, `Ellipse`                 | `w`, `h`, `radius` (Rect), `fill`, `stroke`, `strokeWidth`, `trimStart`, `trimEnd` (draw the stroke on)                                                                                        |
| `Polygon`, `Star`, `Path`         | `sides` and `radius`; `points`, `radius` and `inner`; `d` (an SVG path) or `points`; each with `fill`, `fillRule`, `stroke`, `strokeWidth`                                                     |
| `Image`                           | `src` (`media/<file>`), `w`, `h`, `fit`, `radius`                                                                                                                                              |
| `Video`                           | `src`, `w`, `h`, `fit`, `radius`, `offset` (seconds into the file), `speed`, `time` (seconds into the file, keyed: a remap)                                                                    |
| `Audio`                           | `src`, `volume`, `offset`, `fadeIn`, `fadeOut`                                                                                                                                                 |
| `Group`                           | a timeline folder: `label` and the switches only                                                                                                                                               |
| `Row`, `Column`                   | lay out what they hold: `gap`, `padding`, `justify`, `align`, `w`, `h`, `radius`, `clip`, `transition`                                                                                         |
| `Repeat`                          | `count`, `columns`, `gap`, `gapY`, `stagger` (seconds), `rotateEach`, `scaleEach`, `opacityEach`. Inside, `i` is the copy index                                                                |
| `Camera`                          | a depth space: `lens`, `zoom`, `roll`, `aperture`, `focusOn` or `focusDistance`, `target`; what it holds is drawn at its `z`                                                                   |
| `Html`                            | `src` (a page), `w`, `h`, `param:<name>` for each value the page declares                                                                                                                      |
| `Grade`, `Blur`, `Glow`, `Shadow` | effects: in a `<Layer>`, see below                                                                                                                                                             |

### Card shadows

Set `boxShadow` on a `Rect` or the backplate of a `Row` or `Column`. The shadow follows the rounded corners and
transform without changing the space the card takes in layout.

```tsx
<Rect id="card" x={320} y={160} w={240} h={140} radius={24} fill="#ddd" boxShadow="0 12px 24px 0 rgba(0,0,0,0.2), inset 0 2px 4px 1px rgba(0,0,0,0.3)" />
```

Write a fixed string with x and y offsets, optional blur and optional spread in local pixels (`px` or bare numbers).
Blur and spread default to zero. Blur must be non-negative. A positive spread grows the shadow and a negative one
shrinks it. The CSS colour defaults to black. Separate shadows with commas, frontmost first on each side.

Outer shadows stop at the card edge, even with a transparent fill. `inset` shades the inside over the fill and under
the stroke and children. Card opacity applies once to the result. A layout's own `clip` clips its children and an
ancestor's clip cuts off the whole card, including its shadow. Omit `boxShadow` or set it to `"none"` to turn it off.
Keep using `<Shadow>` in a `<Layer>` for the silhouette of everything drawn in the layer.

### Layout transitions

On a `Row` or `Column`, use `transition={{ duration: 0.3, ease: 'inOut' }}` or `transition={{ spring: { bounce: 0.2, duration: 0.5 } }}` to ease the layout when a child enters, leaves or changes size in a step (a key with `ease: 'hold'`). The child keeps its start and end frames. The container and sibling positions move together, including the values read by `size("id")`. An interruption starts from the positions reached so far. Continuous size keyframes keep their own ease. At 30 fps, `transition={{ duration: "9f" }}` lasts 0.3 seconds. Omit `transition` for instant layout.

### Fills, rounded clips and anchor points

```tsx
<Layer id="frame" x={40} y={40} w={300} h={240} clip radius={48}>
  <Path id="ring" d="M0 0H240V240H0Z M60 60H180V180H60Z" fill="#fff" fillRule="evenodd" />
  <Rect id="bar" x={180} y={60} w={120} h={12} anchorX={0} anchorY={0} rotate={45} fill="#f00" />
  <Draw id="draw" in={[ref('ring'), ref('bar')]} />
  <Output id="out" in={ref('draw')} />
</Layer>
```

- A shape or path operation defaults to `fillRule="nonzero"`. The two contours above run in the same direction, so the default fills both. Use `fillRule="evenodd"` to leave the inner square empty. The rule applies only to the fill.
- On a `Layer` or an instance with `w`, `h` and `clip`, key `radius` in local pixels to round the clip as on a `Row` or `Column`. The radius stops at half the shorter side. Without `clip`, it has no effect.
- `x` and `y` place the anchor point. Rotation and scale act around it. Set or key `anchorX` and `anchorY` in local pixels from the top left of the box (the bounds for a path, the local origin for a layer or an instance). The bar above turns around its top left. Each omitted axis keeps its usual position, the midpoint for a box or the original coordinate origin for a path, a layer or an instance.
- A `Row` or `Column` also supports `originX` and `originY` as fractions of its laid-out width and height (default 0.5). These keep the untransformed box centred at `x`, `y` and move only the pivot. Choose either pixel anchors or proportional origins for the whole element. Mixing the two, even on different axes, is a compile error.
- If a component declares `radius`, `anchorX` or `anchorY` as an input, that name still sets its input. Place it in a file of its own to set the same attribute on that file's instance.

### Shape strokes

On `Rect`, `Ellipse`, `Polygon`, `Star`, `Path` and the result of `Morph`, `Outline`, `Trim`, `Union`, `Intersect`, `Subtract` or `Xor`, set `stroke` and `strokeWidth` on the element that draws the outline.

- `lineCap` sets each open end and dash end to `round` (default), `butt` (flush) or `square` (extends half a stroke width). `lineJoin` sets corners to `round` (default), `bevel` or `miter`. A miter becomes a bevel when the ratio of miter length to stroke width exceeds `miterLimit` (default 4, minimum 1).
- `dash={[24, 12]}` alternates 24 px of stroke with a 12 px gap. Use finite, non-negative lengths. An odd list repeats twice to make one cycle. An empty or all-zero list draws a solid stroke. For dots, use `dash={[0, 12]}` with round caps. If a dashed outline exceeds 100,000 path commands, the engine reports it as missing. Increase the lengths or shorten the path.
- Keyframe `dashOffset` in local pixels. A positive value starts that far into the pattern, a negative one moves the other way. This line travels one cycle in a second.

```tsx
<Path
  id="route"
  d="M50 160 L180 40 L260 160"
  stroke="#fff"
  strokeWidth={16}
  lineCap="butt"
  lineJoin="miter"
  dash={[24, 12]}
  dashOffset={[
    { at: 0, value: 0 },
    { at: 1, value: 36 },
  ]}
/>
```

### Trim a path

Set `trimStart` and `trimEnd` on a shape (0 to 1, default 0 and 1). A larger start draws the selected part backwards, so dashes and taper begin at that end. Equal values draw nothing.

- Use `trimBy="length"` (default) for even travel. Use `trimBy="parameter"` to follow a Bézier parameter. Each segment, including a closing line, gets an equal share. Halfway on a two-segment path is the join.
- An ellipse starts at three o’clock and runs clockwise. Shift a partial span with `trimOffset` in turns, wrapping past either end. A shape’s `offset` grows or shrinks the path before trimming.
- On `<Trim>`, use `start`, `end`, `offset` and the same `trimBy`. Add `each` to trim every contour independently.

This quarter starts at twelve o’clock. The curve runs from parameter 0.8 back to 0.2.

```tsx
<Ellipse id="quarter" x={450} y={180} w={120} h={120} trimOffset={-0.25} trimEnd={0.25} stroke="#fff" strokeWidth={6} />
<Path id="back" d="M20 50 C20 300 40 300 340 200" trimBy="parameter" trimStart={0.8} trimEnd={0.2} stroke="#fff" strokeWidth={8} />
```

### Taper a stroke

For a pen stroke, give a 2D path or shape a `stroke`, a `strokeWidth` and a literal `taper` object. Put `taper` on the element that draws the stroke, including a `Trim` that draws part of a path.

```tsx
<Path id="pen" d="M20 100 Q40 300 590 160" stroke="#fff" strokeWidth={18} taper={{ startLength: 25, startWidth: 0, endLength: 40, endWidth: 0 }} />
```

Each length measures distance along the visible contour from that end. Choose `lengthUnits: 'percent'` (default) or `'pixels'` in the path's own coordinates. Lengths must be nonnegative and default to 0. Set `startWidth` or `endWidth` below 100 to narrow that end. Each is a percentage of `strokeWidth` from 0 (point) to 100 (default, full width). A zero length leaves that end unchanged. `startEase` and `endEase` run from −100 (sharper) through 0 (default, linear) to 100 (rounder). A dashed line tapers across its whole contour, including the gaps.

## A layer's nodes and effects

A `<Layer>` holds nodes, not a tree: shapes and texts first, then `<Draw in={[ref("a"), ref("b")]}>` naming what is drawn (bottom first), then the effects, each taking the picture before it in `in`, then `<Output in={ref(…)}>` naming what the layer shows (Draw, or the last effect).

```tsx
<Layer id="title">
  <Text id="head" text="Hello" size={96} x={960} y={540} />
  <Draw id="title-draw" in={[ref('head')]} />
  <Blur id="soft" in={ref('title-draw')} radius={4} />
  <Glow
    id="shine"
    in={ref('soft')}
    radius={[
      { at: 0, value: 0 },
      { at: 1.5, value: 20 },
    ]}
    color="#8af"
    opacity={0.8}
  />
  <Output id="title-out" in={ref('shine')} />
</Layer>
```

- Effects and what they take: `Blur` (`radius`), `Glow` (`radius`, `color`, `opacity`), `Shadow` (`blur`, `color`, `x`, `y`, `opacity`), `Grade` with `in` (`exposure`, `contrast`, `saturation`, `temperature`, `tint`, `blur`, `lut`, `lutMix`; on display values 0–1 After Effects' Levels `inputBlack`, `inputWhite`, `gamma`, `outputBlack`, `outputWhite`, a master `curve={[[0, 0], [0.5, 0.6], [1, 1]]}`, a `threshold` that leaves black and white, and `gradientMap="linear-gradient(#0b1026, #ff5a1f 60%, #fff4d6)"` whose stops luma 0 to 1 picks from; applied in that order, before the LUT), `Displace` (`map={ref(node)}`, `x`, `y`). Each value takes keyframes or `(t) => …`.
- Procedural noise: `<Noise id="n" w={1920} h={1080} />` draws a box of noise, a node like a Rect. `type` is `fractal` (default, smooth clouds), `turbulent` (ridges), `cells` (Worley) or `grain` (new random cells `rate` times a second, default 24); `size` is how many px a feature spans (80; a grain's 2), `octaves` (4) and `roughness` (0.5) add finer layers, `seed` picks another pattern, `evolution` (keyed) plus `speed` units a second morph it in place, `contrast` and `brightness` work about mid grey, `color="rgb"` gives each channel its own pattern. As a displacement map, leave it out of Draw: `<Displace in={ref("draw")} map={ref("n")} x={40} y={40} />` with `color="rgb"` moves both ways. As grain over a picture, draw it last with `blend="overlay"` and a low `opacity`. Every frame is a pure function of time and seed.
- An effect of your own is a `<Shader in={ref("draw")}>` with GLSL in `frag`, reading the layer's picture as `uniform sampler2D uIn;`. One that needs several passes (a glow, a wide blur) holds `<Step>`s, drawn in order, each reading only those above it: `<Step id="soft" resolution={0.25} uFrom={ref('bright')} frag={…} />` draws into a picture of its own, and a later step or the shader itself reads it by `uLight={ref('soft')}` and `uniform sampler2D uLight;`. On the Shader, `reach={radius}` lets it draw that many px outside the picture, and `linear` works in linear light. Declare `uniform float uPx;` and multiply every size in px by it. Copy `engine/library/shaders/bloom.tsx` to start.
- To add an effect, write it after the last one with `in={ref("<that one>")}` and point Output at it; to take one out, point what took it at its `in`. A shape goes inside Draw. The chain stays whole: every effect takes the picture before it.
- A node another node takes is not in Draw: `<Union in={[ref("a"), ref("b")]}>` (or `Subtract`, `Intersect`, `Xor`), `<Trim in={ref("p")}>`, `<Outline in={ref("t")}>`; a side input (`path`, `of`, `from`, `map`) leaves it where it is.
- Text along a path: a `<Path id="arc" d="M 360 600 Q 960 200 1560 600" />` in the layer (not in Draw), then `path={ref("arc")}` on the `<Text>` (see text animators above).
- Particles in a `<Layer>` start at an `<Emitter>`. An optional `<Solver in={ref('source')}>` moves them with `gravity` (down) and `wind` (right) in px/s² and `drag` in 1/s. Draw the `<Instances in={ref('solver')} of={ref('dot')}>` copies. Give each node its own id and use the emitter's id directly for straight flight.
- In the node drawn by `<Instances>`, use `(t, p) => …`. `p.x` and `p.y` stay at birth, `p.age` and `p.life` are seconds, and `p.vx` and `p.vy` are current local px/s including gravity, drag, wind, turbulence and attraction. Zero life draws nothing.
- On `<Instances>`, key `opacityOverLife` and `scaleOverLife` by age divided by life (0 to 1). For example, `opacityOverLife={[{at:0,value:1},{at:0.7,value:1},{at:1,value:0}]}` fades each copy over its last 30%. Both multiply the authored look. `shrink` also multiplies scale by the fraction of life left.
- `align="velocity"` points the copy’s local +x along its flight, keeping its own rotation as an offset. At rest it keeps its authored angle. Layer or camera motion can still give it a trail. Set `motionBlur={180}` on `<Instances>` for half a frame of travel, or inherit the layer or camera shutter. `motionBlurOff` disables the trail.
- Each `<Emitter>` keeps the newest 100,000 particle candidates. Keyframe `rate` (or write it as `(t) => …`) to change how many are born each second: births follow its running total, so a rate keyed from 0 to 200 over 0.5 s has born 50 by then and 150 a second in. It reads `life` at birth, so some candidates may already have expired. `lint { composition }` reports `particle-limit` once per affected emitter, with a sampled frame. At capacity nothing is truncated. Above it the oldest candidates go first. With animated `life`, a warning can flag possible loss when checking older births would exceed the sampling budget. Lower `rate` or shorten `life`.
- On the Emitter, `angle={-30} spread={20}` launches from −40° to −20°. Set `speedVariance={0.2} lifeVariance={0.5} sizeVariance={0.3}` for independent ±20% speed, ±50% life and ±30% copy scale at birth. Each fraction is 0–1. Zero fixes that value. Omit speedVariance for the original seeded 50–100% speed, lifeVariance and sizeVariance for no variation.
- On the Solver, add `turbulence={80}` for smooth seeded acceleration per axis and `attractor={{ x: 240, y: -60, strength: 100 }}` to pull toward that layer-local point. Both use px/s². Negative strength repels. Keep `seed` on the Emitter to replay the same flight in any seek order.
- To draw a streamline today, supply the curve as `<Path d=…>` and reveal it with `<Trim>`. Recompute the curve when its seed or flow changes. [Shared velocity fields](https://github.com/HumanHarness/MOGA/blob/feature/wgpu/docs/decisions/nodes.md#vector-field) are a proposal only. The compiler has no `VectorField`, `Solver.field` or `Streamlines` syntax.
- `lint { composition }` names a wire that is wrong (an unused node, a picture Output cannot show, an effect below what takes it).

An outline animates as After Effects animates a path: keyframe `d` with the same anchors in every key (`d={[{ at: 0, value: "M0 0 L100 0 L100 100 Z" }, { at: 1, value: "M0 0 Q140 40 100 100 L0 80 Z", ease: "out" }]}`), and each anchor and handle moves from key to key. A line may become a curve; the number of anchors and whether each subpath is closed must stay the same, otherwise compile refuses it (`outline-keys`): to turn one outline into a different one, use `<Morph>`.

## Build fast

1. One write with the whole film, or one per section plus the film that imports them.
2. Change it with one `edit` holding every change (attributes, `start`, `duration`, keyframes, order, elements added or taken out), each `oldText` quoted exactly from the file. Keep the ids: notes, history and links name elements by them.
3. Lint names what to fix (an attribute, an overlap, text off the safe area). `look { composition, t: [...] }` shows two or three moments at once.
