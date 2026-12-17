# Camera panel

A panel that shows a camera's live picture, so a screen recording of MOGA can show the person explaining it. Off until Settings turns it on; it only shows the picture and records nothing (`studio/features/camera.tsx`, the framing in `camera-view.ts`). What is kept on this device (`moga.camera` in the Studio's storage): on or off, the camera chosen, the mirror, fill, and each camera's zoom and pan.

## Sub-features

- **Header controls**: zoom out, the zoom (`1×` … `4×`), zoom in, fill, the mirror, and the choice of camera (a menu of the system's default and each camera found, each an icon and its name). The body is the picture alone. In a narrow header, open More (⋯) for the controls that no longer fit. Both zoom buttons and the value move together.
- **1×**: the whole picture at its own aspect, as large as the body allows.
- **Fill**: off, the picture at 1× is whole (letterboxed); on, it is cropped to the body's aspect and fills it, and the crop is dragged to choose the part shown.
- **Zoomed in**: the zoom scales either fit; wherever the picture is larger than the body it is cut to it, and dragging moves the part shown (grab cursor, closed while held), stopping at the picture's edge. A mouse wheel, Ctrl/⌘ + touchpad wheel or a touchpad pinch zooms about the pointer; two fingers on a touchpad move it.
- **Mirror**: the picture shows mirrored (the default); a drag still moves it with the pointer.
- **Per camera**: each camera keeps its own zoom and pan.

## How to get to it (user POV)

Settings → 面板 → 摄像头面板 → 开. The panel opens and gets a rail switch; drag it anywhere like any panel.

## Driving it with verify-moga

`nsh test --target web test/camera.test.tsx` in `studio/` against `moga serve` on its default port. Headless Chrome has no camera: put a `google-chrome` wrapper first on the PATH that adds `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`, or the panel shows 没有找到摄像头. Controls: `id:camera-zoom-in`, `id:camera-zoom-out`, `id:camera-fit`, `id:camera-mirror`, `id:camera-device`; the picture `id:camera-picture` inside the mask `id:camera-feed`, dragged on `id:camera-pan`.

In `studio/`, run `nsh test --target web test/panel-header.test.tsx` to test the camera header beside the conversation and exports tabs without starting capture. Narrow it until only the active icon and `id:header-more-camera` remain. Open More, change zoom and widen the panel. The same zoom must show in the header. Run `nsh test --target web test/panel-header-app.test.tsx` against the seeded Studio for the preview, library and tab drag.

## Gotchas

- Zoom and pan change only the panel: nothing in MOGA records or captures the camera. A screen recording captures the panel as it is shown.
- The desktop app draws the picture in a GPU view of its own native code (`moga/camera`, `studio/ext/moga-native/src/camera/`: AVFoundation on macOS, Media Foundation on Windows); the web target uses the page's own `getUserMedia`. Both are framed by the same native box, so they zoom and pan alike.
