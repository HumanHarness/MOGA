---
name: component
description: Reuse parameterized TSX content across compositions and maintain a 0.x component during conversion.
---

## Reuse TSX content

1. Check the project's TSX files and installed packages for a definition you can use.
2. For a new definition, write `components/<name>.tsx`. Declare `export const params` and default-export a
   function that returns MOGA elements. For a whole sequence, reuse a composition from `compositions/`.
3. Import the file at the top of the composition, for example `import Badge from '../components/badge.tsx'`.
   Place `<Badge id="first" />` and `<Badge id="second" />` with distinct ids. Set values and keyframes on each
   placement. Use `put_composition` with `tsx` for the composition and `look` to check both placements.
4. Use `<Html>` when the content needs a browser. A TSX definition that draws MOGA elements needs no DOM class.

## Maintaining a 0.x project before conversion

Use the following only for existing DOM components. Run `convert_project` on a copy and inspect its report.
Check the resulting TSX or generated HTML page at the same frames. Undo if anything is missing.

1. Read the old definition with `list_components <tag>`. Its element names the tag in `props.tag`.
2. Write `component.tsx` with `put_component <tag> --file component.tsx` (or `.ts`, `.jsx`, `.js`). The default export is a class extending `HTMLElement` with `renderAt(t, props, ctx)`:
   - `t`: seconds since the scene began. `props`: the schema's props, typed, defaults filled in, colour tokens resolved for the theme.
   - Draw only from `t`, `props` and `ctx`. No timers, `requestAnimationFrame`, `Date`, CSS transitions or animations, or `Math.random`: any frame must render the same in any order. Build the DOM once (the first call), then only change it.
   - Keep a frame cheap enough to play live (about 16 ms, on an iPad too): the stage and the Hub play it in real time, not only in a render. No SVG filter (`feGaussianBlur`, goo, `filter: url(#…)`) or `backdrop-filter` across the whole frame every frame: browsers draw them on the CPU. Blur with a CSS mask ramp or `filter: blur()`; draw fields, glows and blobs in a WebGL shader at the size the canvas shows at, not the frame's.
   - Time your parts from props (`start`, `each`, `steps: [{ at, to }]`) and compute each part's progress from `t`, so the person can retime it without touching code.
3. Make it M3 Expressive:
   - **Motion**: `ctx.ease(ease, s)` is how far a move is `s` seconds after it began, on any ease a keyframe takes: `'{md.sys.motion.spring.expressive.spatial.default}'` (position, scale; it swings a little past 1 and settles), `…expressive.effects.default` (opacity, colour; no swing), `…spatial.fast|slow`, `{ curve: 'outQuart', dur: 1.8 }`, `{ bounce: 0.2, dur: 0.5 }`. `ctx.tween(a, b, ease, s)` mixes numbers or colours. Stagger parts by starting each one `each` seconds later. Let a spring overshoot: do not clamp spatial moves, only opacity.
   - **Tokens**: CSS reads `var(--md-sys-color-primary)`, `var(--md-sys-shape-corner-extra-large)`, `var(--md-sys-typescale-display-large-font)`, `var(--md-sys-elevation-level2)` and the rest; they follow the composition's seed and theme. In code, `ctx.token('md.sys.color.tertiary')`. Never write a raw colour.
   - **Layout**: the element's box is fixed, what is inside it flows. Flex or grid sized from the box (`container-type: size`, `cqmin`), text that wraps before it shrinks and never clips, the end state laid out once and moved with transforms. The `responsive-layout` guide says how, and which parts are one component and which are their own elements.
   - **Self-contained**: a component carries everything it draws in its own folder (import its own files). Compose by layering: a badge on a tile is its own element (`"on": "<tile>"`), not a component inside another. M3's shapes (`cookie-9`, `sunny`, `flower`, `soft-burst`…) and their morphs are `m3e-shape` (`@m3e/shape`) and `expressive-shape` in `examples/components`.
   - Other things it gets: `ctx.fps`, `ctx.frame`, `ctx.width`, `ctx.height` (the element's box), `ctx.duration` (seconds the element is on screen: time an exit to land at its end), `ctx.theme`, `ctx.seed` and `ctx.random(i)` (seeded, the same every render). A picture it loads is a project file's address through `ctx.src('/media/shot.png')`, and the frame waits for it when the load is handed to `ctx.wait(promise)` (`ctx.wait(img.decode())`), so no render captures it half-loaded.
4. `schema.json`: every prop with a type, a default and a description, and a `title`: the name a person sees for it in the Studio's params panel, in the project's language (`"title": "镜头角度"`). The panel makes a control from each: a number (a slider when it has `minimum` and `maximum`, its step `multipleOf`, its unit `"x-moga-unit": "°"`), a colour (a `{md.sys.color.*}` default, or `"x-m3e-token": "color"`), a switch (boolean), a choice (`enum`) or a text. Declare every value a person would want to tune, with a range that always draws well. Mark numbers an element may keyframe `"x-m3e-animatable": true`, words the person reads `"x-m3e-text": true` (for arrays, on `items`), and choices as `enum`.
   - **Group params by the visible part of the picture.** With more than 6 params, give every one `"x-moga-group"`: the part of the picture it changes, in the project's language (`"标题"`, `"注释"`, `"边框"`), and one group such as `"整体"` for what changes the whole (scale, theme, accent, exit). The params panel lists them by part, so a person finds the one for the thing they see. `put_component` answers a `review` and `lint` a `component/param-groups` finding naming every param still without a group.
   - **A part that moves on its own is its own element.** When a part needs its own position, scale or rotation over time (a tag that slides across, a dot that travels a path), make it a separate element in the composition with its own keyframes (`"on": "<component>"` if it rides along), not a position attr of the component. Keyframing a position attr (`x`, `y`, `left`, `top`, `offsetX`, `posX`, `translateY`, a px number ending in X or Y) gets the `component/moving-part` finding. The component's own shape and size stay its attrs and may be keyframed: `m3e-shape`'s `width`, `height`, `rotation` and `morph` are the shape itself.

   ```json
   {
     "title": "标题卡",
     "description": "A title, its subtitle and a note beside them.",
     "properties": {
       "title": { "type": "string", "title": "标题", "x-moga-group": "标题", "description": "The headline", "default": "新品发布", "x-m3e-text": true },
       "titleSize": {
         "type": "number",
         "title": "字号",
         "x-moga-group": "标题",
         "description": "Headline size",
         "default": 96,
         "minimum": 48,
         "maximum": 160,
         "x-moga-unit": "px"
       },
       "sub": { "type": "string", "title": "副标题", "x-moga-group": "副标题", "description": "The line under it", "default": "2026 秋季", "x-m3e-text": true },
       "note": { "type": "string", "title": "注释", "x-moga-group": "注释", "description": "The small note", "default": "", "x-m3e-text": true },
       "noteAt": {
         "type": "number",
         "title": "注释出现",
         "x-moga-group": "注释",
         "description": "Seconds until the note comes in",
         "default": 0.8,
         "minimum": 0,
         "maximum": 5,
         "x-moga-unit": "s"
       },
       "progress": {
         "type": "number",
         "title": "进度",
         "x-moga-group": "整体",
         "description": "How far it has come in",
         "default": 1,
         "minimum": 0,
         "maximum": 1,
         "x-m3e-animatable": true
       },
       "accent": { "type": "string", "title": "强调色", "x-moga-group": "整体", "description": "The accent", "default": "{md.sys.color.primary}" }
     }
   }
   ```

   A badge that flies in from the left beside this title is a second element (`"on": "<title-card>"`, keyframed on its own `x`), not a `badgeX` attr.

5. `preview_component <tag>` and look at both sheets. Fix every error it returns. Before publishing, add `"x-moga-preview": { "w", "h", "attrs", "anim", "dur" }` to `schema.json`: how it is placed in a 1920×1080 frame to show it off (leave out w and h for one that covers the frame; `"under": "cut"` puts two shots under a transition, `"shot"` one under a pointer or callout). The Hub's live preview and the package's cover use it. Give it a colour and an icon too, `"x-moga-label"` (blue, purple, pink, red, clay, amber, green, teal) and `"x-moga-icon"` (`component` or a composition's icon): the library row and the Hub's chip for it show them (unset: teal and the component mark in the library, the next colour round the wheel in a pack). Then place it, `lint` the composition (the render rules check its text size and contrast inside it) and `look` at the moments that matter.

`examples/components` has four to start from: `stat-tile` (a count-up on springs), `stagger-list` (rows entering one after another, a selection that moves), `nav-pill` (an indicator that stretches as it moves: the leading edge on the fast spring, the trailing edge on the slow one) and `expressive-shape` (M3's shapes morphing as `step` is keyframed, with its own shapes code).

Reply with the component's tag, what it draws, its props, and the preview sheets.
