---
name: launch
kind: guide
description: The beats of a launch film. Read before making a launch, release or product reveal video; place a launch component (countdown-flip, logo-draw, claim-slam, name-reveal, url-reveal) for the countdown, the mark, the claim, the name and where to get it, instead of building them from shapes and text.
---

A launch film says five things, nearly always in this order: something is about to happen, whose it is, why it matters, what it is called, and where to get it. Each component here is one of those beats as a whole scene. Each draws in the scheme's roles, lands, holds with a slow push and leaves together. Your job is the words, the order and the timing against the music.

## Pick the component

| The beat                    | Component        | Set                                                                    |
| --------------------------- | ---------------- | ---------------------------------------------------------------------- |
| Something is about to start | `countdown-flip` | `from` (3), `word` on zero ("Live", "Now"), `each` second per number   |
| Whose it is                 | `logo-draw`      | `d` and `view` for the real mark (SVG path data), `name` beside it     |
| Why it matters              | `claim-slam`     | `text` as short phrases ("Faster. Simpler. Yours."), `beat` per phrase |
| What it is called           | `name-reveal`    | `name`, `tagline`                                                      |
| Where to get it             | `url-reveal`     | `url`, `kicker` ("Available now", "Out today")                         |

Keep the words few. A claim is two to four phrases of one or two words each; a tagline is one short line; the kicker is two words.

## Place it

Every component covers the whole frame (960, 540, 1920 × 1080) and keeps its content inside the title-safe area. `claim-slam` paints its own ground on every other hit: give that layer `"bleed": true`. One component per shot; cut between them with short fades (0.3 s) or a hard cut after `claim-slam`.

```json
{
  "id": "name",
  "type": "component",
  "props": { "tag": "name-reveal", "x": 960, "y": 540, "w": 1920, "h": 1080, "attrs": { "name": "LUMEN", "tagline": "Light for every screen" } }
}
```

For the real logo, pass the mark's path: `"d": "M…Z", "view": "0 0 24 24"` (one path; join several with spaces into one `d`). Without it you get a four-pointed spark, which is a placeholder, not a brand.

## Time it with the music

- `start` (0.2 s by default) is when each begins. With `hold` 0 each leaves so it is gone at the element's end; give each shot the time it needs:

| Component        | Needs                                                  |
| ---------------- | ------------------------------------------------------ |
| `countdown-flip` | `from` × `each` + 1.5 s (3 × 1 s: about 5 s)           |
| `logo-draw`      | 3.5–4 s (the pen takes 1.1 s, the name lands after it) |
| `claim-slam`     | phrases × `beat` + 1.5 s                               |
| `name-reveal`    | 4 s                                                    |
| `url-reveal`     | 4.5 s with the click, 3.5 s without (`click: false`)   |

- Put `claim-slam`'s `beat` and `countdown-flip`'s `each` on the music: 0.5 s at 120 bpm, 0.6 s at 100 bpm. Every hit then lands on a beat.
- End on `url-reveal` (or `logo-draw` with no name) and let it hold: the last frame is the one people remember.

## Key what it exposes

`logo-draw`, `name-reveal`, `url-reveal` and `countdown-flip` take `focus`: key it 1 → 0.3 to push the scene back while a voice or a caption takes over.
