// <chip> (packages/m3e/m3e-chip), written by generate/m3e-ui.ts: M3 Expressive's assist, filter, input and
// suggestion chips. A filter chip's check grows in and it turns secondary-container as `selected` goes 0 → 1; an input
// chip carries a close icon; `pressed` lays the state layer over it. Below 0 they play on the layer's own clock:
// pressed at 0.8 s, selected at 1 s. `icon` is a Lucide icon by name (see icon.tsx). The elevated chip's shadow is not
// drawn.
import ChipChip from './chip/chip.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

export const params = {
  kind: { type: 'string', default: 'filter', group: 'Look' },
  label: { type: 'string', default: '工程师', group: 'Text', translate: true },
  icon: { type: 'string', default: '', group: 'Text' },
  selected: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  elevated: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  pressed: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="root">
    <ChipChip id="chip" elevated={elevated} icon={icon} kind={kind} label={label} pressed={pressed} scale={zoom} selected={selected} />
  </Group>
);
