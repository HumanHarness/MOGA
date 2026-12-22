// <device-3d> (examples/product-ui/components/device-3d), written by generate/device-3d.ts: a phone or a laptop in
// real 3D (three.js), turning in on its own as the laptop's lid opens, floating gently, its screen scrolling a
// screenshot. It is a web page drawn as a layer (pages/device-3d.html, the stage's own three.js scene), since the engine
// draws no meshes; its parameters go to the page as `param:` attributes. `demo` 1 plays the stage preview's moves
// (turning from -26° to 16°, the screen scrolling); 0 holds `turn` and `scroll` as keyed. `shot` is the example's
// dashboard (the laptop's) or trails (the phone's) screenshot, or none; a page may load nothing, so a screenshot of the
// project's own is not shown yet. It draws in a 1720 × 1000 box, the device about 80 % of it. A page's `src` is a path
// from the project's folder, so the page is named where the package is kept (packages/@moga/product-ui/), as a layer
// packed with pack_layer names its own (ops/layer-package.ts).
// prettier-ignore
export const meta = {"preview":{"duration":6}};
export const params = {
  device: { type: 'string', default: 'laptop', group: 'Device' },
  finish: { type: 'string', default: 'silver', group: 'Device' },
  shot: { type: 'string', default: '', group: 'Screen' },
  scroll: { type: 'number', default: 0, min: 0, group: 'Screen' },
  demo: { type: 'number', default: 1, min: 0, max: 1, group: 'Motion' },
  turn: { type: 'number', default: -26, group: 'Motion' },
  tilt: { type: 'number', default: 0, group: 'Motion' },
  open: { type: 'number', default: 1, min: 0, max: 1, group: 'Motion' },
  float: { type: 'number', default: 0.4, min: 0, max: 2, group: 'Motion' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 4, group: 'Motion' },
  shadow: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  enter: { type: 'string', default: 'turn', group: 'Motion' },
};

export default () => (
  <Html
    id="device"
    src="packages/@moga/product-ui/pages/device-3d.html"
    w={1720}
    h={1000}
    param:device={device}
    param:finish={finish}
    param:shot={shot}
    param:scroll={scroll}
    param:demo={demo}
    param:turn={turn}
    param:tilt={tilt}
    param:open={open}
    param:float={float}
    param:zoom={zoom}
    param:shadow={shadow}
    param:enter={enter}
  />
);
