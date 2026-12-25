---
name: footage
kind: guide
description: Ten-second loops to cut under titles and between product shots (glass blobs, chrome rings, leaf shadows on a wall, water caustics, window light on paper, night bokeh). Read before giving a shot moving footage instead of a flat colour, or when a film needs B-roll between its UI shots.
---

These six clips are B-roll: footage that sets a mood while the words and the product carry the story. Each is 1920×1080 at 30 fps, ten seconds long, and loops without a seam, so it can sit under a shot of any length. They are rendered by MOGA from shaders (`examples/footage`), so they are yours to use anywhere.

## Pick the clip

| File (under `media/footage/`) | What it shows                                              | Light or dark | Good under                                     |
| ----------------------------- | ---------------------------------------------------------- | ------------- | ---------------------------------------------- |
| `glass-blobs.mp4`             | iridescent glass blobs melting into one another, studio    | light         | a product name, a soft launch, "new"           |
| `chrome-rings.mp4`            | three chrome rings turning through each other, strip light | dark          | a tech claim, a feature reveal, a number       |
| `leaf-shadows.mp4`            | late sun through leaves on a plaster wall, swaying         | light, warm   | a calm opener, a quote, wellbeing, "slow down" |
| `water-caustics.mp4`          | sunlight dancing on a pool's tiled floor, from above       | light, cool   | summer, freshness, clarity, a transition       |
| `paper-light.mp4`             | a window's light gliding over textured, folded paper       | light         | writing, documents, stationery, a quiet title  |
| `bokeh-night.mp4`             | out-of-focus city lights drifting and twinkling            | dark          | night, the city, an event, a closing line      |

Match the clip to the theme the shot is in: a dark clip under a light theme's dark title is hard to read, so pick the dark ones for dark shots.

## Put it in a shot

Place it as a `video` element that fills the frame, first in the shot so everything else draws over it:

```json
{
  "id": "bg",
  "type": "video",
  "start": 0,
  "end": 4.5,
  "props": { "src": "/media/footage/leaf-shadows.mp4", "x": 960, "y": 540, "w": 1920, "h": 1080, "fit": "cover" }
}
```

- **Longer than ten seconds:** put the same clip again right after itself (`start` 10, 20, …). It loops without a seam, so the join does not show.
- **Different shots, same clip:** start each at another `in` (seconds into the file), so they do not open on the same frame.
- **Slower:** `rate` 0.5 makes it calmer; the loop still joins, just every 20 seconds.
- **Words over it:** keep the words on the clip's quiet part, or put a scrim under them (a `shape` filling the frame with a surface colour at 30–50 % opacity). The light clips are bright: dark text reads, white text needs a scrim.
- **Film look:** `film-grain` from `@moga/backgrounds` over the clip, and an `adjustment` with a LUT to grade it with the rest of the film.

One clip per shot. Two moving clips crossfaded is a muddle; cut between them on a beat instead, or use a transition from `@moga/transitions`.
