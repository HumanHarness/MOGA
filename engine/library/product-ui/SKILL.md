---
name: product-ui
kind: guide
description: Product demos and launch films that show an app or a site. Read before showing a screenshot on a device (a phone, a laptop, a browser, or a 3D phone or laptop that turns), or a pointer clicking, a notification, a callout or a spotlight on it; place a product UI component (phone-frame, laptop-frame, browser-frame, device-3d, cursor-click, toast-note, callout-note, spot-light) instead of drawing these from shapes.
---

These eight components show a product the way launch films do: a screenshot on a realistic device, and the few gestures that point at what matters. The devices are modelled here (no maker's artwork), drawn in the scheme's colours where they have any, and each arrives on its own. Your job is the screenshots, the framing, and the timing of the gestures.

## Pick the component

| You want                                                        | Component       | Set                                                                          |
| --------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------- |
| An app screen on a phone, flat and crisp                        | `phone-frame`   | `src`, `finish`, `model` (island, punch); key `scroll`, `tiltX/Y`            |
| A site or an app on a laptop, the lid opening                   | `laptop-frame`  | `src`, `finish`, `enter="open"`; key `scroll`, `open`                        |
| A site in a browser window, the address typed in                | `browser-frame` | `src`, `url`, `title`, `typeAt`; key `scroll`                                |
| A hero shot: a phone or laptop in real 3D that turns and floats | `device-3d`     | `device`, `finish`, `demo={0}`; key `turn`, `tilt`, `open`, `zoom`, `scroll` |
| A pointer that moves and clicks, or a finger that taps          | `cursor-click`  | `stops` ("x y click"), `at`, `look="touch"` for phones                       |
| A notification, a toast or a snackbar                           | `toast-note`    | `look` (banner, toast, snackbar), `title`, `body`, `from`                    |
| A label pointing at a feature                                   | `callout-note`  | `text`, target `tx, ty`, label `lx, ly`, `look`                              |
| Dim everything but one thing                                    | `spot-light`    | `spotX, spotY, spotW, spotH` of the hole (key them to hop), `shape`, `dim`   |

The screenshot is a project file (`import_file`; its answer's `src`, such as `media/dashboard.png`, is what `src` takes; give its size in pixels as `srcW` and `srcH`), as wide as you like: it fills the screen's width and `scroll` moves it up in its own pixels, never past its end. Use the device's real aspect: a phone screenshot about 9 : 19.5, a laptop or browser one about 16 : 10. A design the project made itself (a page rendered to PNG) is better than a capture of someone else's product.

## Place it

- **Frames** (`phone-frame`, `laptop-frame`, `browser-frame`) take their size as `width` and `height`: a phone about 420 × 910 (9 : 19.5), a laptop about 1300 × 858, a browser about 1440 × 860. Keep the subject large: a device filling half the frame or more reads; a small one is a thumbnail.
- **`device-3d`** draws in a 1720 × 1000 box, the device about 80 % of it. It shows one of its own two screens (`shot`: `dashboard` or `trails`), not a screenshot of the project yet: use a flat frame for that. `demo={0}` lets you key `turn` and `scroll` yourself. One 3D device per shot; two side by side cost twice the render time.
- **Overlays** (`cursor-click`, `callout-note`, `spot-light`) cover a 1920 × 1080 frame (place them at 960, 540) and take their points in frame pixels; put them above the device.
- **`toast-note`** takes the notification's own `width` and `height` and reads on video from there: a banner about 720 × 168, a toast 480 × 64, a snackbar 760 × 60. Over a phone, give a banner `enter="pop"` and centre it on the phone's top: it grows out of the screen toward the viewer, wider than the phone, which reads on video where a phone-sized banner would not. Elsewhere drop it from the top; a toast or snackbar at the bottom (`from="bottom"`).

```tsx
import BrowserFrame from '@moga/product-ui/browser-frame.tsx';

<BrowserFrame
  id="site"
  x={960}
  y={540}
  width={1440}
  height={860}
  duration={6}
  src="media/dashboard.png"
  srcW={1600}
  srcH={2400}
  url="example.com"
  scroll={[
    { at: 2, value: 0 },
    { at: 4, value: 600, spring: '{md.sys.motion.spring.expressive.spatial.slow}' },
  ]}
/>;
```

## Time it

A product shot is a sequence of one thing at a time: the device lands (about 1 s), the viewer reads the screen (1 to 2 s), then **one** gesture: a click, a scroll, a notification. Let each gesture finish before the next starts.

- `cursor-click`: give each stop the time it arrives in `at`; a move takes at most `move` seconds (0.8) and leaves after the click has landed. Click on what the screenshot shows: a button's centre, in frame pixels. Two or three stops a shot; a pointer wandering around reads as lost.
- `toast-note` drops on a spring as its element starts and leaves over its last 0.4 s: 1.5 to 3 s on screen is enough to read a line.
- `callout-note`: its dot, line and label arrive within half a second; hold it about 2 s, then end the element (it folds away over its last 0.35 s). One callout at a time; key `tx, ty` to follow a moving target.
- `spot-light` closes in from the frame over `iris` seconds (0.9). To move to the next thing, key `spotX, spotY, spotW, spotH` together with a spatial spring, rather than ending one spotlight and starting another.
- `scroll` and `turn` move with `{md.sys.motion.spring.expressive.spatial.slow}`: a slow push, not a jump. A 3D phone can flip to show its back (`turn` 0 → 180, hold, 180 → 360); one device per shot.
- Points for `cursor-click`, `callout-note` and `spot-light` come from the screenshot's own layout, not by eye: a `browser-frame` page starts `64 × w / 1440` px below the window's top and shows the screenshot at `w / its width`.
- For a real zoom into the screen, key the camera of the shot (a `<Camera>`'s `zoom`) with `spot-light` or after it.

## Keep it honest

Only show screens the product really has, with copy it really says; no device maker's logo, wallpaper or interface on the device. `finish` names a colour, never a model. A frame never turns more than about 30° from facing the viewer while its screen matters: past that the screenshot cannot be read.
