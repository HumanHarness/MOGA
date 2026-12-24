// <icon-button> (packages/m3e/m3e-icon-button), written by generate/m3e-ui.ts: M3 Expressive's icon-only button:
// standard, filled, tonal or outlined; five sizes (xs … xl) and three widths (narrow, default, wide). A `toggle` morphs
// round ↔ square and changes colour as `selected` goes 0 → 1; `pressed` squishes its corners and lays the state layer
// over it. Below 0 they play on the layer's own clock: pressed at 1.1 s, toggled at 1.3 s. `icon` is a Lucide icon by
// name (see icon.tsx).
import IconButtonIconButton from './icon-button/icon-button.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

export const params = {
  icon: { type: 'string', default: 'heart', group: 'Text' },
  variant: { type: 'string', default: 'filled', group: 'Look' },
  size: { type: 'string', default: 's', group: 'Look' },
  width: { type: 'string', default: 'default', group: 'Look' },
  shape: { type: 'string', default: 'round', group: 'Look' },
  toggle: { type: 'number', default: 1, min: 0, max: 1, group: 'State' },
  selected: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  pressed: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  hovered: { type: 'number', default: 0, min: -1, max: 1, group: 'State' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="root">
    <IconButtonIconButton
      id="icon-button"
      hovered={hovered}
      icon={icon}
      pressed={pressed}
      scale={zoom}
      selected={selected}
      shape={shape}
      size={size}
      toggle={toggle}
      variant={variant}
      width={width}
    />
  </Group>
);
