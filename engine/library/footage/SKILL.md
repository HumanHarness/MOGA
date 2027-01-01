---
name: footage
kind: guide
description: Ten-second loops to cut under titles and between product shots (glass blobs, chrome rings, leaf shadows on a wall, water caustics, window light on paper, night bokeh). Read before giving a shot moving footage instead of a flat colour, or when a film needs B-roll between its UI shots.
---

These six loops are B-roll: footage that sets a mood while the words and the product carry the story. Each fills a 1920 × 1080 frame and repeats every ten seconds without a seam, so it can sit under a shot of any length. MOGA draws them from shaders, so they are yours to use anywhere.

## Pick the clip

| `shot`           | What it shows                                              | Light or dark | Good under                                     |
| ---------------- | ---------------------------------------------------------- | ------------- | ---------------------------------------------- |
| `glass-blobs`    | iridescent glass blobs melting into one another, studio    | light         | a product name, a soft launch, "new"           |
| `chrome-rings`   | three chrome rings turning through each other, strip light | dark          | a tech claim, a feature reveal, a number       |
| `leaf-shadows`   | late sun through leaves on a plaster wall, swaying         | light, warm   | a calm opener, a quote, wellbeing, "slow down" |
| `water-caustics` | sunlight dancing on a pool's tiled floor, from above       | light, cool   | summer, freshness, clarity, a transition       |
| `paper-light`    | a window's light gliding over textured, folded paper       | light         | writing, documents, stationery, a quiet title  |
| `bokeh-night`    | out-of-focus city lights drifting and twinkling            | dark          | night, the city, an event, a closing line      |

Match the clip to the theme the shot is in: a dark clip under a light theme's dark title is hard to read, so pick the dark ones for dark shots.

## Put it in a shot

Place it first in the shot, filling the frame, so everything else draws over it:

```tsx
import FootageShot from '@moga/footage/footage-shot.tsx';

<FootageShot id="bg" shot="leaf-shadows" x={960} y={540} duration={4.5} />;
```

- **Slower:** `loop={20}` makes it calmer; it still joins, just every 20 seconds.
- **Words over it:** keep the words on the clip's quiet part, or put a scrim under them (a `<Rect>` filling the frame with a surface colour at 30–50 % opacity). The light clips are bright: dark text reads, white text needs a scrim.
- **Film look:** `film-grain` from `@moga/backgrounds` over the clip, and a `<Grade>` with a `lut` to grade it with the rest of the film.

One clip per shot. Two moving clips crossfaded is a muddle; cut between them on a beat instead, or use a transition from `@moga/transitions`.
