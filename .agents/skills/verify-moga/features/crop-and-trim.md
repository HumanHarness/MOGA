# Crop and trim a composition element

## Sub-features

- `crop: { x, y, w, h }` on a composition element (`nest_composition { crop }`, or `edit_elements` props; `null` clears it): only that region of the nested composition shows, in its own pixels, fitted into the box by `fit`; with no `w`/`h` the box is the crop's size. Renders, stills, the preview and the web version draw it the same (`core/fit.ts`). Lint: `composition/crop` (error) for a crop outside the picture; `composition/stretched` measures the crop's shape.
- Small parts are compositions of their own size: `new_composition { width: 40, height: 40 }` renders and stills at 40×40.
- Studio: with one composition element picked, the selection toolbar's crop switch (`toolbar-crop`) shows a rectangle over the part that shows (`crop-rect`, handles `crop-tl` … `crop-l`); a drag in or out (as far as the whole picture) crops it on release, its box shrinking or growing around what stays. Under the play bar, its stretch (`trim-bar`) with a handle at each end (`trim-start`, `trim-end`): the start trims the head and moves `in` by as much (at `rate`), the end stops where the nested composition runs out unless it loops or holds. Each is one `edit_elements` step: Ctrl/⌘+Z undoes it.

## How to get to it (user POV)

Pick a nested composition on the preview (a click on it), press the crop button in the toolbar, drag a corner. Drag the small bars under the play bar to trim it.

## Driving it with verify-moga

```bash
node cli/moga.ts new_composition icon --width 40 --height 40 --project $RUN/project
node cli/moga.ts nest_composition main tiles --crop '{"x":0,"y":0,"w":320,"h":320}' --project $RUN/project
node cli/moga.ts still main --t 1 --project $RUN/project
node cli/moga.ts render icon --project $RUN/project   # ffprobe: 40x40
```

Studio: `nsh test --target web test/crop-trim.test.tsx` against `moga serve` on 8790 whose `main` nests a 640×640 `tiles` at the centre.

## Gotchas

- A crop is a rectangle and is not keyframed (a moving reveal is `clipX/clipY/clipW/clipH`); a collapsed composition (`space: "shared"`) ignores it.
- Image and video elements take no crop: nest the footage in a composition of its size and crop that.
- In a layer's tab the play bar covers that element's stretch only: the trim strip is drawn on the bar's track and cut at its ends (a handle past an end is not drawn), and it does not show for the tab's own element. `nsh test --target web test/trim-bar-layer.test.tsx` checks it at iPad size, against a `main` whose inline `panel` (2–5 s) holds `tiles` (2–9 s).

## Timeline edge preview

Drag the head or tail of a layer in a layer composition, then a clip in a track composition. The playhead stays still.
Press **Move the playhead with the trim edge** in the timeline header or tap **R**. The playhead now shows the first or last
frame during a trim and returns on release. Hold **R** during a drag to reverse the switch temporarily. Release the key
before the pointer, then try the other order. Repeat with the switch off. Escape or switching windows cancels a trim.
Check that pressing R in the search field types the letter.

From `studio`, run `node -e "require('node:fs').mkdirSync('../out/studio-nsh', { recursive: true })"` to prepare the screenshot folder.
Then run `nsh test --target web test/edge-follow.test.tsx` for the panel in both layouts without a server.
From the root run `node formal/edge-follow/check.mjs` and
`SEED=2310 STEPS=2000 node --import ./test/home.ts --test test/edge-follow.test.ts test/key-presets.test.ts`.
