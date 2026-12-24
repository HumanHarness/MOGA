// <chip> (packages/m3e/m3e-chip), written by generate/m3e-ui.ts: M3 Expressive's assist, filter, input and
// suggestion chips. A filter chip's check grows in and it turns secondary-container as `selected` goes 0 → 1; an input
// chip carries a close icon; `pressed` lays the state layer over it. Below 0 they play on the layer's own clock:
// pressed at 0.8 s, selected at 1 s. `icon` is a Lucide icon by name (see icon.tsx). The elevated chip's shadow is not
// drawn.
import Icon from '../icon.tsx';
import ChipLead from './lead.tsx';

export const params = {
  kind: { type: 'string', default: 'filter', group: 'Look' },
  label: { type: 'string', default: '工程师', group: 'Text', translate: true },
  icon: { type: 'string', default: '', group: 'Text' },
  selected: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  elevated: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  pressed: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
};

export default () => (
  <Group id="root">
    <Text id="chip-measure" opacity={0} size={14} text={label} weight={500} />
    <Rect
      id="plate"
      fill={elevated > 0.5 ? '{md.sys.color.surface-container-low}' : 'rgba(0, 0, 0, 0)'}
      h={32}
      radius={8}
      w={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return w;
      }}
    />
    <Rect
      id="plate-on"
      fill="{md.sys.color.secondary-container}"
      h={32}
      opacity={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return clamp(k, 0, 1);
      }}
      radius={8}
      w={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return w;
      }}
    />
    <Rect
      id="outline"
      fill="rgba(0, 0, 0, 0)"
      h={32}
      opacity={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return 1 - clamp(k, 0, 1);
      }}
      radius={8}
      stroke="{md.sys.color.outline-variant}"
      strokeWidth={1}
      w={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return w;
      }}
      when={elevated < 0.5}
    />
    <Rect
      id="state"
      fill="{md.sys.color.on-surface-variant}"
      h={32}
      opacity={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return pr * 0.1;
      }}
      radius={8}
      w={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return w;
      }}
    />
    <ChipLead
      id="lead"
      icon={icon}
      kind={kind}
      opacity={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return lead > 0 ? 1 : 0;
      }}
      scale={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return kind === 'filter' ? clamp(k, 0, 1.2) : 1;
      }}
      x={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return -w / 2 + (lead > 0 ? 8 : 16) + lead / 2;
      }}
    />
    <Text
      id="label"
      color={kind === 'assist' ? '{md.sys.color.on-surface}' : '{md.sys.color.on-surface-variant}'}
      size={14}
      text={label}
      weight={500}
      x={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return -w / 2 + (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w / 2;
      }}
    />
    <Text
      id="label-on"
      color="{md.sys.color.on-secondary-container}"
      opacity={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return clamp(k, 0, 1);
      }}
      size={14}
      text={label}
      weight={500}
      x={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return -w / 2 + (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w / 2;
      }}
    />
    <Icon
      id="close"
      color="{md.sys.color.on-surface-variant}"
      name="x"
      size={18}
      when={kind === 'input'}
      x={(t) => {
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 0.8), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.05), 0, 1));
        const k =
          kind === 'filter' || kind === 'input'
            ? selected >= 0
              ? clamp(selected, 0, 1)
              : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.2)
            : 0;
        const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
        const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);
        return w / 2 - 8 - 9;
      }}
    />
  </Group>
);
