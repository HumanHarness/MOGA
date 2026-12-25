// <button> (packages/m3e/m3e-button), written by generate/m3e-ui.ts: M3 Expressive's common button in five sizes
// (xs … xl) and five colour styles (filled, tonal, outlined, elevated, text). `pressed` squishes its corners and, with
// `hovered`, lays the state layer over it; a `toggle` morphs round ↔ square and changes colour as `selected` goes
// 0 → 1. Each state below 0 plays on the layer's own clock: hovered at 0.6 s, pressed at 1.1 s (and toggled at 1.3 s).
// `icon` is a Lucide icon by name (see icon.tsx). The elevated style's shadow is not drawn.
import ButtonButton from './button/button.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

export const params = {
  label: { type: 'string', default: 'Get started', group: 'Text', translate: true },
  icon: { type: 'string', default: '', group: 'Text' },
  variant: { type: 'string', default: 'filled', group: 'Look' },
  size: { type: 'string', default: 's', group: 'Look' },
  shape: { type: 'string', default: 'round', group: 'Look' },
  toggle: { type: 'number', default: 0, min: 0, max: 1, group: 'State' },
  selected: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  pressed: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  hovered: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="root">
    <ButtonButton
      id="button"
      hovered={hovered}
      icon={icon}
      label={label}
      pressed={pressed}
      scale={zoom}
      selected={selected}
      shape={shape}
      size={size}
      toggle={toggle}
      variant={variant}
    />
  </Group>
);
