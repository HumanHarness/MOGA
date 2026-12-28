# Motion components: the spec (v0)

A motion component is a web element that draws itself at any moment of time. MOGA renders them into video, and the
same component plays in any web page, in React, in Remotion or in HyperFrames, because it asks its host for nothing but
time, props and a small `ctx`. This page is the contract between a component and a host. MOGA
(`runtime/component-host.ts`) is one host; `@moga/player` (`packages/player`) is the other, and the one to copy.

Status: v0, December 2026. The names below are what MOGA ships today; a later version may rename the `x-m3e-*` and
`x-moga-*` keywords to neutral ones and will keep reading these.

## Blending in a MOGA TSX composition

`<Composition blend="linear">` blends layers in linear light (default). Choose `blend="srgb"` to match browser opacity, layer blend modes and antialiased edges. A nested composition inherits the parent's choice when omitted. An explicit choice applies inside it, then the parent blends the result as one layer. Blur and glow stay in linear light. On a layer or Group, `blend` selects `normal`, `multiply`, `screen`, `add`, `overlay`, `softLight`, `hardLight`, `difference`, `exclusion`, `darken`, `lighten`, `colorDodge`, `colorBurn`, `subtract`, `divide`, `hue`, `saturation`, `color` or `luminosity`. Overlay multiplies over dark channels and screens over light ones. Soft light uses the top colour to darken or lighten the backdrop more gently. The rest follow the W3C Compositing and Blending definitions (subtract and divide as After Effects has them); hue, saturation, color and luminosity mix the top's hue, saturation or luminance with the backdrop's.

## Card shadows in a MOGA TSX composition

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

## Following a Path in a MOGA TSX composition

```tsx
<Path id="route" d="M20 180 Q120 0 600 180" stroke="#888" />
<Rect id="box" w={32} h={32} fill="#fff" motionPath={ref("route")}
  motionProgress={[{at:0,value:0},{at:2,value:1,ease:"linear"}]} />
```

`motionPath` names one sibling `Path` by literal reference. It supplies both coordinates, so omit `position`,
`x`, `y` and `parent` on the moving element. The Path can have a parent. References must be acyclic.
`motionProgress` is a number from 0 (default, start) to 1 (end), a numeric expression or ordinary number keys
timed from the moving element's start. Linear progress covers equal distances in equal time on a static curve.
Expressions and spring overshoot clamp at the ends. Separate contours contribute their lengths without connecting gaps.

The engine measures the Path's current outline, including trims, in container pixels after the Path's 2D scale,
rotation and translation, before camera projection. It reads the Path on its own clock even when hidden.
The moving element keeps its own rotation, scale and depth. In a `Layer` the Path can be left out of `Draw`.

A TSX key with `spring: { stiffness: 400, damping: 1 }` uses a **damping ratio** (above 0 through 10).
Given physical stiffness k, mass m and damping coefficient c, write `stiffness = k/m` and `damping = c/(2√(km))`.
For m=1, k=400, c=40, this gives stiffness 400 and ratio 1 (critical damping). Each spring starts at rest at the
preceding key and runs in seconds. Mass is folded into those two numbers. A nonzero initial velocity would change
the starting slope and needs a separate input with defined units. TSX accepts neither `mass` nor `initialVelocity`.
These attributes belong to the composition engine and add no requirements for web component hosts.

## Fills, rounded clips and anchor points in MOGA TSX

```tsx
<Layer id="frame" x={40} y={40} w={300} h={240} clip radius={48}>
  <Path id="ring" d="M0 0H240V240H0Z M60 60H180V180H60Z" fill="#fff" fillRule="evenodd" />
  <Rect id="bar" x={180} y={60} w={120} h={12} anchorX={0} anchorY={0} rotate={45} fill="#f00" />
  <Draw id="draw" in={[ref('ring'), ref('bar')]} />
  <Output id="out" in={ref('draw')} />
</Layer>
```

- A shape or path operation defaults to `fillRule="nonzero"`. The two contours above run in the same direction, so the default fills both. Use `fillRule="evenodd"` to leave the inner square empty. The rule applies only to the fill.
- On a `Layer` or a placed component with `w`, `h` and `clip`, key `radius` in local pixels to round the clip as on a `Row` or `Column`. The radius stops at half the shorter side. Without `clip`, it has no effect.
- `x` and `y` place the anchor point. Rotation and scale act around it. Set or key `anchorX` and `anchorY` in local pixels from the top left of the box (the bounds for a path, the local origin for a layer or a placed component). The bar above turns around its top left. Each omitted axis keeps its usual position, the midpoint for a box or the original coordinate origin for a path, a layer or a placed component.
- A `Row` or `Column` also supports `originX` and `originY` as fractions of its laid-out width and height (default 0.5). These keep the untransformed box centred at `x`, `y` and move only the pivot. Choose either pixel anchors or proportional origins for the whole element. Mixing the two, even on different axes, is a compile error.
- If a component declares `radius`, `anchorX` or `anchorY` as an input, that name still sets its input. Place it in a file of its own to set the same attribute on that file's instance.

## Shape strokes in a MOGA TSX composition

These attributes belong to shapes drawn by the MOGA engine. They add no requirements for web component hosts.
On a stroked `Rect`, `Ellipse`, `Polygon`, `Star`, `Path` or the result of a path operation, set `lineCap` to `round`
(default), `butt` or `square` and `lineJoin` to `round` (default), `miter` or `bevel`. A miter beyond `miterLimit`
(default 4, minimum 1) becomes a bevel.

`dash={[24, 12]}` alternates 24 local pixels of stroke and 12 of gap. Lengths must be finite and non-negative.
An odd list repeats twice. An empty or all-zero list gives a solid line. Keyframe `dashOffset` in local pixels,
for example `dashOffset={[{at:0,value:0},{at:1,value:36}]}` to travel one cycle in a second.

## Trimming paths in a MOGA TSX composition

On a shape, `trimStart` and `trimEnd` select fractions from 0 to 1 (defaults 0 and 1). The path runs from start to end.
A larger start reverses the selected segment, including its dash and taper direction. Equal values draw nothing.

- `trimBy="length"` (default) measures distance along the path. With `trimBy="parameter"`, every line, quadratic and cubic gets an equal share, including a closing line. Within a segment the fraction is its Bézier parameter. On `M0 0 C0 0 0 0 160 0`, halfway by length is x=80 and halfway by parameter is x=20.
- `trimOffset` shifts a partial span by a signed fraction of one turn, wrapping at the ends. A shape's `offset` still grows or shrinks its outline before trimming. An ellipse runs clockwise from three o’clock. Use `trimOffset={-0.25}` to start at twelve.
- On `<Trim>`, use `start`, `end`, `offset` and the same `trimBy`. Add `each` to measure each contour separately. Without it the contours share one range.

```tsx
<Ellipse id="quarter" x={100} y={100} w={120} h={120} trimOffset={-0.25} trimEnd={0.25} stroke="#fff" strokeWidth={6} />
```

## Tapered strokes in a MOGA TSX composition

On a 2D shape or path operation, set `taper` on the element that paints the stroke.

```tsx
<Path
  id="pen"
  d="M20 100 Q40 300 590 160"
  stroke="#fff"
  strokeWidth={18}
  taper={{ lengthUnits: 'percent', startLength: 25, endLength: 40, startWidth: 0, endWidth: 0 }}
/>
```

The literal object has seven optional fields.

- `lengthUnits` is `'percent'` (default) or `'pixels'` in the path's coordinates. `startLength` and `endLength` are nonnegative distances along the contour. Zero (default) disables that end.
- `startWidth` and `endWidth` are percentages of the current `strokeWidth` from 0 (a point) to 100 (full width, the default). The middle keeps the full width. Omit `taper` for a uniform stroke with the usual round caps and joins.
- `startEase` and `endEase` range from −100 to 100. Zero (default) is linear. Negative values sharpen the tip and positive values round it.

Each contour starts over after trimming. On a closed contour the two ends meet at its first point. If the two lengths overlap, both shorten in proportion until they meet at full width. Dashes follow one taper across the contour, including gaps. Caps and joins use the local width.

## Text marks and paths in a MOGA TSX composition

These attributes apply to the MOGA engine's `Text` element. Web component hosts need no changes.

```tsx
<Text
  id="words"
  text="red and blue"
  marks={[
    { text: 'red', color: '#f00' },
    { text: 'blue', color: '#00f' },
  ]}
  path={ref('line')}
  align="left"
  pathOffset="50px"
  baselineShift={8}
/>
```

Each entry colours the first match of its text. Repeat an entry's text to colour the next occurrence.
Earlier entries win where matches overlap. Use `mark`, `markColor` and `markProgress` for a single animated
highlight. The array takes precedence for glyph colours. Use `typed` to reveal characters.

Reference a path in the same `Layer`. The alignment point stays 50 local pixels along the path as it changes.
For a fraction of the current length use `pathOffset={0.25}`. The baseline moves 8 pixels along each glyph's
local normal, down on a path running to the right. A negative shift moves the other way.

## Repeated copies and looping numeric keys in a MOGA TSX composition

```tsx
<Repeat id="copies" count={4} gap={90} x={320} y={180} stagger={0.1} rotateEach={20} scaleEach={0.9} opacityEach={0.75}>
  <Rect
    id="tile"
    w={50}
    h={30}
    fill="#fff"
    y={{
      keys: [
        { at: 0, value: 0 },
        { at: 0.5, value: 80 },
      ],
      loop: 'pingpong',
    }}
  />
</Repeat>
```

Copies count from zero in row order. Copy `i` appears `i * stagger` seconds after the Repeat starts.
Its children share that delay and retain their own starts and durations. The Repeat's duration still bounds the whole grid.
Each copy rotates around its grid point by `i * rotateEach` degrees. Its scale and opacity are multiplied
by `scaleEach ** i` and `opacityEach ** i`. The first copy is unchanged. Delay and rotation default to 0,
both factors to 1. Use a nonnegative delay and an opacity factor from 0 to 1.

For a numeric attribute, pair `keys` with either `loop` or `expr`. At 30 fps, `at: "15f"` also works
for the second key above. Keep `stagger` in seconds. The two loop modes act like
`loopOut("cycle")` and `loopOut("pingpong")` on all segments. The first pass includes the exact last key.
After it, `cycle` repeats from the first key and `pingpong` alternates backward and forward over the same curves.
In this example the fourth tile starts at 0.3 s, reaches 80 at 0.8 s and returns to 0 at 1.3 s.

## Particle copies in a MOGA TSX composition

In a `Layer`, draw one node per living particle from an `Emitter` or `Solver`.

```tsx
<Rect id="spark" w={(t, p) => 8 + p.age / p.life} h={3} fill="#fff" />
<Instances
  id="sparks"
  in={ref('solver')}
  of={ref('spark')}
  align="velocity"
  opacityOverLife={[{ at: 0, value: 1 }, { at: 1, value: 0 }]}
  scaleOverLife={[{ at: 0, value: 1 }, { at: 1, value: 0.5 }]}
  motionBlur={180}
/>
```

The copied node reads birth coordinates `p.x`, `p.y`, elapsed seconds `p.age`, lifetime in seconds `p.life`, and
current local velocity `p.vx`, `p.vy` in px/s including drag, gravity, wind, turbulence and attraction. A zero lifetime draws no copy.
Both curves multiply the authored values and use normalized age (`at` from 0 to 1). With `shrink`, scale also
multiplies by `1 - p.age / p.life`. Alignment turns local +x along velocity before applying the copy's own rotation.
A positive `motionBlur` overrides the inherited layer or camera shutter for particle travel. At 30 fps, 180 degrees
exposes 1/60 s, so 120 px/s gives a 2 px trail. Use `motionBlurOff` to suppress it. A stationary particle keeps its
authored angle and has no trail of its own.

## Particle forces and variation in MOGA TSX

Inside a Layer, replace the source and solver of a particle spray with these nodes. Point the Instances input at `flow`.

```tsx
<Emitter id="source" rate={60} seed={7} angle={-30} spread={20} speed={100} speedVariance={0.2} life={2} lifeVariance={0.5} sizeVariance={0.3} />
<Solver id="flow" in={ref('source')} gravity={60} turbulence={80} attractor={{ x: 240, y: -60, strength: 100 }} />
```

At birth, `spread` sets the full angle range in degrees. Each variance is a fraction from 0 to 1.
This example launches at −40° to −20° and 80–120 px/s, lives 1–3 s and multiplies the copy's scale by 0.7–1.3.
The draws are independent and repeat for the same seed and birth index. Zero fixes that quantity at its base.
Omitting `speedVariance` keeps the original seeded 50–100% speed draw. Life and size default to no variation.
The size multiplier combines with `scaleOverLife` and `shrink`. The candidate limit uses lifetimes sampled at birth.

`turbulence` sets the amplitude of smooth seeded noise on each axis in px/s². Keyed, it changes a flight from
the time it changes, never the path already flown. The literal `attractor`
pulls toward a point in layer pixels with constant `strength` in px/s² (negative pushes away, zero at the point).
Both accelerate the particle under drag, alongside gravity and wind. A direct seek replays from birth at 120 Hz
with a partial final step. For lives over 10 s the solver takes larger steps to stay within 1,200 per particle.

## 1. A component is a folder

```
<tag>/
  component.ts      the element (or .tsx, .js, .jsx); default export: a class extending HTMLElement
  schema.json       its props, as JSON Schema
  …                 any files of its own it imports (motion.ts, shapes.ts); nothing outside the folder
```

`<tag>` is a custom element name: lowercase, with a hyphen (`title-card`). A component builds from its own files only,
so it can be copied anywhere whole.

## 2. It draws from time, props and ctx

```ts
export default class TitleCard extends HTMLElement {
  renderAt(t: number, props: Props, ctx: Ctx) { … }
}
```

- `t` is seconds since the element came on screen. The host calls `renderAt` for every frame it shows.
- The same `t`, `props` and `ctx` always draw the same frame, in any order: draw from them alone. No timers, no
  `Date`, no `performance.now`, no `Math.random` (use `ctx.random(i)`), no network.
- A component draws into its own DOM (children, a shadow root, a canvas). The host sets its box (`width` × `height`
  px); a component sized for 1080p scales with `ctx.height / 1080`.
- Optionally, it can also draw into a canvas the host hands it: `paint(g, t, props, ctx)`, `g` a
  `CanvasRenderingContext2D` already placed at the element's box (its top left at 0,0, turned and scaled as the element
  is) with the element's opacity set. It draws what `renderAt` would, from the same `t`, `props` and `ctx`, and answers
  `false` when it cannot draw these props there; the host then calls `renderAt` instead. MOGA's preview uses it to draw
  many elements into one canvas while it plays ([decision](decisions/studio.md#batched-shapes)); a host may ignore it.

### Timing in a MOGA TSX composition

Write a composition’s `duration`, a layer’s `start` and `duration`, and keyframe or marker `at` as numeric seconds
or whole frames with an `f` suffix. The composition’s `fps` sets the frame rate (default 30). At 30 fps,
`start="30f" duration="45f"` starts one second into the parent and lasts 1.5 seconds. A keyframe
`{ at: "30f", value: 100 }` lands one second after the layer starts. The host still supplies `t` in seconds.
An edit writes a layer’s `start` and `duration`, and the keyframes of a list, back as they were written: frames stay
frames, unless the new time falls between two of them. Frames in a component count in the `fps` of the composition that places it.
On `opacityOverLife` and `scaleOverLife`, `at` is a fraction of the particle’s life. Use a number from 0 to 1.

### Checking a MOGA TSX composition

Run `moga-gpu --source film.tsx --check` to see spelling suggestions for tags such as `<Grade>`, `<Glow>`
and `<Emitter>`. Unknown keyframe fields are errors. Use `path.out` and `path.in` for tangents in pixels.

```tsx
<Rect
  id="box"
  start="15f"
  w={40}
  h={40}
  fill="#fff"
  position={[
    { at: 0, value: [20, 50], path: { out: [40, 0] } },
    { at: '30f', value: [120, 90] },
  ]}
/>
```

Top-level `out` and `in` control timing when the segment ends with `ease: "bezier"`. They take offsets
in seconds and value units, or seconds and a fraction of the segment for a position.

Render with `moga-gpu --source film.tsx --from 0 --to 29 --out frames` for the first 30 frames.
Use `--frames list.jsonl` alone for an existing display list. Both checking and rendering warn with
`no-fonts` when text has no usable font source. Declare a family in `fonts/fonts.css` under
`--media <project>` and set `font` on `<Text>`, or use `--device-fonts` for installed fonts.
For CPU rendering on Linux, install lavapipe (`sudo apt install mesa-vulkan-drivers` on Debian or Ubuntu).

## 3. ctx

| Field                        | What it is                                                                |
| ---------------------------- | ------------------------------------------------------------------------- |
| `fps`, `frame`               | The frame rate, and `t` as a frame number                                 |
| `width`, `height`            | The element's box in px                                                   |
| `duration`                   | Seconds it stays on screen (0: it holds), so an exit can land at its end  |
| `theme`                      | `light` or `dark`                                                         |
| `seed`, `random(i)`          | A number in [0, 1) for each `i`, the same on every frame and every render |
| `ease(ease, s, dur?)`        | Progress (0 → 1, past 1 where a spring swings) of a move `s` seconds in   |
| `tween(a, b, ease, s, dur?)` | A number or colour from `a` to `b` along `ease`                           |
| `token(name)`                | A token's value in the theme shown: `token('md.sys.color.primary')`       |
| `colors`                     | Every colour token, resolved                                              |
| `wait(promise)`              | Holds the frame until a picture or font it loads settles                  |

An `ease` is any ease a MOGA keyframe takes: a spring token (`'{md.sys.motion.spring.expressive.spatial.fast}'`), a
spring by feel (`{ bounce: 0.2, dur: 0.5 }`), a cubic bezier (`{ bezier: [x1, y1, x2, y2], dur }`), a named curve
(`{ curve: 'out(4)', dur: 0.8 }`) or `'linear'`.

## 4. Props

`schema.json` lists each prop with `type` and `default`. A host gives `renderAt` every prop, defaults filled in, numbers
as numbers, booleans as booleans, and a token reference (`'{md.sys.color.primary}'`) resolved to its value.

- `"x-m3e-animatable": true` on a number: a host may keyframe it.
- `"x-m3e-text": true` on a string: words a host translates.
- `"x-moga-group"`: the visible part of the picture a prop changes (`"标题"`, `"注释"`), in the project's language; a host
  lists a component's params under their parts, and the ones without a group as one group. A component with more than
  6 params groups every one.
- `"x-moga-preview"`: how to frame it alone (its box, props and length), `"x-moga-label"` and `"x-moga-icon"`: its chip.

## 5. Look: tokens, never hard-coded colours

Colours, corners and type come from tokens: `ctx.token(...)` in code, `var(--md-sys-color-primary)` in CSS (a token's
path with dots as dashes). Motion comes from spring and curve tokens through `ctx.ease`. A **theme preset** is one set
of those tokens (colours light and dark, shapes, type scale); a host draws with whichever preset it is given, so a
component restyles with no change to its code. MOGA's default is M3 Expressive's classic-blue scheme
(`packages/player/dist/theme.js`); a preset is a plain object `{ name, tokens: { "<path>": { type, value, dark? } }, css? }`.

The Hub serves a preset's tokens, and the tokens a bundle carries, for a project that wants the look without the
components: `/t/m3-expressive.css` (CSS variables, light on `:root`, dark under `.dark`, `[data-theme="dark"]` or the
system's dark mode), `/t/m3-expressive.tailwind.css` (the same, then Tailwind v4 names for them: `bg-primary`,
`rounded-large`, `font-brand`), `/t/m3-expressive.json` (DTCG, a dark value under `$extensions.dark` as MOGA writes it),
and `/r/theme.json` (a shadcn theme item: `npx shadcn add` writes its `cssVars`). A bundle's: `/t/<package>.css` and so
on, and its `/r/<package>.json` carries them as `cssVars`.

## 6. Hosts

A host does four things: defines the element under its tag, fills its props (section 4), sets its box and the preset's
CSS variables, and calls `renderAt` with `ctx` for the time it wants. `@moga/player` is that in about 200 lines:

```ts
import TitleCard from '@/components/moga/title-card'; // index.ts: defineMotion('title-card', Component, schema)
import preset from '@/components/moga/theme.js';
const player = TitleCard.mount(element, {
  preset,
  duration: 5,
  props: { title: 'Make it move' },
});
player.play(); // a web page's clock
player.seek(2.5); // a scrubber, a scroll position
player.frame(n); // Remotion's useCurrentFrame(), HyperFrames' seek
```

`node scripts/player-check.ts` proves the player draws what MOGA renders: the motion pack's title card, ten frames light
and dark, within 0.1% of the pixels (the edges of the letters: a browser and MOGA's engine each draw their own). The film
it compares with blends in sRGB (`<Composition blend="srgb">`), as a browser does; a film in linear light, the default,
shows a half-faded word lighter.

Each host has a few lines of glue beside the player, so the component follows that host's clock:

| Host        | Glue                                      | How                                                                                                                                                                  |
| ----------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A web page  | none                                      | `mount(...).play()`, or `seek(t)` from a scrubber; `fit: true` scales the box to the element's width                                                                 |
| React       | `react.js` (`/r/player-react.json`)       | `<Motion motion={TitleCard} preset={preset} time={t} fit />`; with no `time` or `frame` it plays                                                                     |
| Remotion    | `remotion.js` (`/r/player-remotion.json`) | `<MotionClip motion={TitleCard} preset={preset} />` draws `useCurrentFrame()`, sized to the composition, and holds the render (`delayRender`) until `player.ready()` |
| HyperFrames | `hyperframes.js` (in `/r/player.json`)    | `follow(player, { start })`: draws the time of every `hf-seek` HyperFrames sends, and makes the capture wait for `player.ready()`                                    |

`player.ready()` settles when what the frame drawn waits on (its fonts, the pictures it passed to `ctx.wait`) has
loaded; a renderer captures after it.

A page with no build (a HyperFrames composition, a CodePen) imports from the Hub directly; the component's code comes
built into one module, as MOGA builds it:

```html
<script type="module">
  import TitleCard from 'https://hub.trymoga.app/m/moga/motion/title-card.js';
  import preset from 'https://hub.trymoga.app/m/theme.js';
  import { follow } from 'https://hub.trymoga.app/m/hyperframes.js';
  follow(TitleCard.mount(document.querySelector('#title'), { preset, duration: 5 }), { start: 1 });
</script>
```

## 7. Getting one

Every component listed on MOGA Hub is a shadcn registry item, free and with no account
([decision](decisions/hub.md#registry)):

```
npx shadcn@latest add https://hub.trymoga.app/r/moga/motion/title-card.json
```

It copies the component's source into `components/moga/<tag>/` with an `index.ts` that defines it, and the player and
default preset into `components/moga/`. A component written in JSX comes as MOGA builds it (MOGA's JSX makes real DOM
elements, which a project's own JSX setting would not). `https://hub.trymoga.app/r/registry.json` lists them all.

Without shadcn, `npx -y https://hub.trymoga.app/cli.tgz add moga/motion/title-card` does the same, and `search`,
`show` and `tokens` find and read them. An agent reaches them through the Hub's MCP server
(`claude mcp add --transport http moga https://hub.trymoga.app/mcp`) or `https://hub.trymoga.app/llms.txt`
([decision](decisions/hub.md#agents)).

## 8. Camera framing in MOGA TSX

A flat or perspective `<Camera>` centres its view in the nearest placed component around it with positive `w` and `h`.
An intervening one without both dimensions inherits that frame. If none supplies a frame, the camera uses
the composition. In a 400 × 300 component at (100, 100) the centre is at (200, 150) locally, or (300, 250) in the
composition. `clip` only cuts off what lies outside the box.

Between positive `zoom` keys the camera multiplies by equal ratios for equal steps of eased progress.
From 1× to 4× over two seconds with linear easing, the zoom at one second is 2×. A 100 px wide subject
at life size then spans 200 px. Keys keep their exact values. A segment with a zero endpoint uses ordinary
numeric interpolation. Key times start when the camera starts.

Use `focusOn={ref("subject")}` to keep a moving element sharp with a nonzero `aperture`. The camera
measures the subject's centre along its view axis every frame. This leaves its aim unchanged. Choose
either `focusOn` or `focusDistance` in pixels. For a pull between two subjects, key `focusDistance`
with `depthOf("a")` and `depthOf("b")`.

```tsx
<Camera
  id="cam"
  x={320}
  y={180}
  lens={600}
  zoom={[
    { at: 0, value: 1 },
    { at: 2, value: 4 },
  ]}
  aperture={24}
  focusOn={ref("subject")}
/>
<Rect id="subject" x={320} y={180} z={t => 100 * (t - 1)} w={100} h={60} fill="#fff" />
```

### Motion blur

Set `motionBlur={180}` on an element or `shutter={180}` on a `Camera` to expose half a frame.
At 30 fps this spans 1/60 s. A rotating bar stays sharp at its pivot and smears most at the ends.
Scaling and camera zoom move pixels farther as their distance from the centre grows.

```tsx
<Rect id="bar" x={320} y={180} w={320} h={14} fill="#fff" rotate={(t) => 720 * t} motionBlur={180} />
```

A particle's final local velocity, its layer and the camera contribute to one screen displacement.
A tracking camera can cancel the particle's travel. A stationary particle can still move on screen.
Use `motionBlurOff` on an element to keep it sharp, or on the camera to disable its shutter.

The engine estimates a straight trail from the current transform and the transform at shutter open.
It centres the trail on the current frame, leaves travel under one screen pixel sharp and limits travel
to 300 screen pixels. A fast spin approximates the arc with a line. The limit keeps samples at most one
pixel apart with at most 301 texture reads per blurred pixel. A longer exposure can reach this limit
without making the trail longer.

## 9. Gradient paints in MOGA TSX

In a TSX composition, `fill`, `stroke` and `Text.color` accept CSS `linear-gradient(…)` and `radial-gradient(…)`.
Fill and stroke use separate paints over the same local box. A straight line uses its stroke width on the axis
where the path has no extent. A text shares one gradient across its layout, including wrapped lines.

```tsx
<Path id="rule" d="M40 50 L400 50" stroke="linear-gradient(90deg, red, blue)" strokeWidth={12} />
<Text id="word" text="MOGA" color="linear-gradient(90deg, {md.sys.color.primary}, blue)" />
<Rect
  id="panel"
  w={300}
  h={80}
  stroke="radial-gradient(circle, white, blue)"
  strokeWidth={8}
  fill={[
    { at: 0, value: 'linear-gradient(90deg, red 0%, blue 80%)' },
    { at: 1, value: 'linear-gradient(90deg, blue 20%, red 100%)' },
  ]}
/>
```

Keep the gradient kind, direction or radial geometry, and stop count the same across keys. Each stop moves to
its next percentage and changes colour with the keyframe easing. At 0.5 seconds the example's stops are at 10%
and 90%. To animate from a solid colour, repeat it at every stop.

Put `colorSpace: "oklab"` or `colorSpace: "lch"` on the key you are moving **to**, just like `ease`. For example, `fill={[{ at: 0, value: "red" }, { at: 1, value: "blue", colorSpace: "oklab" }]}`. Each segment defaults to premultiplied sRGB. LCH follows the shorter hue arc. For gradient keys the choice applies to each matching pair of stop colours over time. It leaves stop positions, the gradient across the box and composition blending unchanged.

### Colour fonts in MOGA TSX

The engine draws COLR colour glyphs. When a glyph has only a CBDT bitmap or OpenType-SVG artwork, the engine skips it and reports the format and glyph in `unsupportedGlyphs` on frames returned by `look`, `still` and `export_frame`. Choose a font with COLR or an outline for that glyph.

## 10. Text reveal in MOGA TSX

Animate `reveal` from 0 to 1 on a `<Text>` to open a word from the left. The engine measures the whole
word in its font, reserves that fraction of its natural width and clips the glyphs to the same width.
At 0 the word takes no width and draws nothing. At 1 it matches the natural layout. In a `<Row>` the
neighbours move as the word opens. `reveal` takes precedence over `w`. Omit `reveal` to keep the usual
text box, where even `w={0}` can draw glyphs.

```tsx
<Row id="words" x={320} y={180} gap={12}>
  <Text id="a" text="one" />
  <Text
    id="b"
    text="middle"
    reveal={[
      { at: 0, value: 0 },
      { at: 1, value: 1 },
    ]}
  />
  <Text id="c" text="two" />
</Row>
```

## Particle limits in a MOGA TSX composition

Each `<Emitter>` keeps the newest 100,000 particle candidates. Births follow the running total of `rate`, which may be keyed or
written as an expression, and `life` is read at each birth. With animated lifetimes, fewer candidates may still be alive. Run `lint { composition }` to check
for `particle-limit`. One warning names the emitter and a sampled frame. At capacity nothing is truncated.
Above capacity the emitter discards older candidates first. If a bounded check of animated lifetimes cannot
confirm a live particle was lost, the warning says the discarded candidates may still have been alive.
Lower `rate` or shorten `life` to stay below the limit.

## 11. Row and Column layout transitions in MOGA TSX

Use `transition={{ duration: 0.3, ease: 'inOut' }}` on a `Row` or `Column` to move its children into place
when a child appears, disappears or changes size in a step. For a spring, use
`transition={{ spring: { bounce: 0.2, duration: 0.5 } }}` or supply a spring token under `spring`.

A child appears on its start frame and disappears on its end frame. The other children move from their
positions on that frame, and the container changes size with them. A second change starts from the positions
already reached. Continuous size keyframes keep their own ease. At 30 fps, `transition={{ duration: "9f" }}` lasts 0.3 seconds. Omit `transition` for instant layout.
