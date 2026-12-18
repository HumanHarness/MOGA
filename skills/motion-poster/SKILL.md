---
name: motion-poster
description: Turn a picture (an illustration, a character, a scene) into an M3 Expressive motion poster - the picture rebuilt as a mosaic of M3E shapes that gather from a swirl, breathe, morph and sway, and fold back so the video loops. Follow it to make one with scripts/m3e-poster.ts.
---

A motion poster is a picture rebuilt from M3E shapes, each its own `m3e-shape` element the person can edit in the Studio. `scripts/m3e-poster.ts` does the work; you write its `poster.json` and judge the result. Use only pictures the person has the rights to, and keep the picture and the project out of the MOGA repository.

A finished one to start from: opening `@moga/motion-poster` from the Marketplace loads MOGA's sample (a mountain lake, `intro: "none"` with the reveal) as a new project, with its `poster.json` and the picture in `ref/`, so `node scripts/m3e-poster.ts <folder>` runs it again.

## 1. Set up

- Make the project outside the repository: `moga new-project --name <name> --dir <folder>`, then `node scripts/m3e-packages.ts <folder>` for the M3E components. Put the picture in `<folder>/ref/`.
- Look at the picture at 2× with a grid every 20 of its pixels (ffmpeg `drawgrid`), so you can read places off it.
- Format: 1080×1350 (4:5) unless the subject stays whole in 9:16. The script crops to cover and centres the crop, so what sits at the picture's edges is what a narrow format loses.

## 2. Write poster.json

Give every place in the picture's own pixels (`"space": "image"`). Regions decide both how finely a part is cut and how it moves; the first region that holds a cell wins, so put the small ones first:

| role         | minCell | purity | what it gets                                                                     |
| ------------ | ------- | ------ | -------------------------------------------------------------------------------- |
| `face`       | 17      | 0.86   | round shapes (`shapes: ["circle", "oval", "cookie-12"]`), breathes only a little |
| eye patch    | 8       | 0.9    | a `face` rect just around the eyes, maxCell 17                                   |
| `hair`       | 17      | 0.8    | pills along the strands, a small sway that travels down                          |
| body         | 34      | 0.8    | any role name; breathes and morphs                                               |
| `curtain`    | 34      | 0.8    | pills along its folds (`strokes`), a sway that travels down                      |
| `leaves`     | 17      | 0.75   | drifts                                                                           |
| `foreground` | 34      | 0.72   | drifts against the scene (parallax)                                              |
| `scene`      | 34      | 0.72   | a last rect over the whole picture: the rest                                     |

Then:

- `features`: the eyes, drawn over the mosaic: a lash as a `pill` (`role: "lid"`, it blinks down), the iris as an `oval` and a small `circle` glint (`role: "eye"`, they close). Colours are palette indexes, darkest first.
- `sparkles` and `motes`: boxes where the light is, over something darker than near-white, or they vanish.
- `origin`: the light source; the shapes gather in a wave from it.
- `background`: the ground between the shapes, a palette index in the middle-light range so light tiles still show against it.
- The loop: `"intro": "none"` makes every frame the poster, with the idle running through the seam. Add `"underlay": { "reveal": { "at": 3.2, "hold": 2.8 } }` for a payoff once a loop: the shapes close onto the original in a wave from the light, and open again. 10 s suits it. `"intro": "assemble"` (the default) opens on a swirl of shapes that gathers into the picture instead; it is a stronger first frame for a thumbnail, but the loop has an entrance.

## 3. Generate and look

`node scripts/m3e-poster.ts <folder>`, then `look` at 0, 1.8 and 6.5 s: the swirl the loop opens on, the gathering, the whole picture. Tune `minCell` and `purity` until it is about 900 to 1,500 shapes and the face reads at the size of a phone screen. Crop a still around the face to check the eyes.

## 4. Check and deliver

- Lint with render rules on. What may stay: `motion/hand-keyed` and `continuity/hard-cut` reviews, and `motion/linear` on the motes' `attr:phase` (the loading indicator's own clock). The project's TASTE.md says so.
- Render the final MP4, then a GIF: `fps=12,scale=360:450`, palette from the video.
- The seam: measure the mean difference of frame N−1 → 0 against adjacent pairs on stills (`still` of those frames); run `moga clean` first, since the frame cache can serve a stale frame 0. In the MP4 the first frame is a keyframe and differs a little more: render with `encode: { crf: 12 }` to keep that under the largest adjacent pair.
- The palette is `poster.c01…` and the eases are `poster.ease.*`: recolouring or retiming is a token change, not a new run. `poster.density` and `poster.intensity` need a new run.
