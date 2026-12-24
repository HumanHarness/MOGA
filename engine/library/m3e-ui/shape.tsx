// <shape> (packages/m3e/m3e-shape), written by generate/m3e-ui.ts: an M3 Expressive shape morphing to another
// (cookie-9 to flower, the stage's defaults) as `morph` goes 0 → 1 (springs overshoot), turned `rotation` degrees,
// filled, outlined (`strokeWidth`; with `fillOpacity` 0 a ring) or both, `draw` tracing its outline, with an optional
// Lucide icon in the middle. Below 0, `morph` springs at 1 s on the layer's own clock. The pair is fixed here, since a
// path cannot be chosen by a string: another pair is another run of generate/m3e-ui.ts (the 26 shapes alone are
// @moga/m3e-shapes). Stretching into a bar with round ends is not drawn.
import ShapeShape from './shape/shape.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

export const params = {
  morph: { type: 'number', default: -1, min: -1, group: 'Shape' },
  rotation: { type: 'number', default: 0, group: 'Shape' },
  width: { type: 'number', default: 120, min: 0, group: 'Shape' },
  height: { type: 'number', default: 120, min: 0, group: 'Shape' },
  color: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  fillOpacity: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  strokeWidth: { type: 'number', default: 0, min: 0, group: 'Look' },
  strokeColor: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  draw: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  icon: { type: 'string', default: '', group: 'Icon' },
  iconColor: { type: 'color', default: '{md.sys.color.on-primary}', group: 'Icon' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="root">
    <ShapeShape
      id="shape"
      color={color}
      draw={draw}
      fillOpacity={fillOpacity}
      height={height}
      icon={icon}
      iconColor={iconColor}
      morph={morph}
      rotation={rotation}
      scale={zoom}
      strokeColor={strokeColor}
      strokeWidth={strokeWidth}
      width={width}
    />
  </Group>
);
