// <chip> (packages/m3e/m3e-chip), written by generate/m3e-ui.ts: M3 Expressive's assist, filter, input and
// suggestion chips. A filter chip's check grows in and it turns secondary-container as `selected` goes 0 → 1; an input
// chip carries a close icon; `pressed` lays the state layer over it. Below 0 they play on the layer's own clock:
// pressed at 0.8 s, selected at 1 s. `icon` is a Lucide icon by name (see icon.tsx). The elevated chip's shadow is not
// drawn.
import Icon from './icon.tsx';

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
  <Group id="chip" scale={zoom}>
    <Text id="chip-measure" text={label} size={14} weight={500} opacity={0} />
    <Rect
      id="plate"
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
      h={32}
      radius={8}
      fill={elevated > 0.5 ? '{md.sys.color.surface-container-low}' : 'rgba(0, 0, 0, 0)'}
    />
    <Rect
      id="plate-on"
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
      h={32}
      radius={8}
      fill="{md.sys.color.secondary-container}"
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
    />
    <Rect
      id="outline"
      when={elevated < 0.5}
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
      h={32}
      radius={8}
      fill="rgba(0, 0, 0, 0)"
      stroke="{md.sys.color.outline-variant}"
      strokeWidth={1}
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
    />
    <Rect
      id="state"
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
      h={32}
      radius={8}
      fill="{md.sys.color.on-surface-variant}"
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
    />
    <Group
      id="lead"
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
    >
      <Icon id="check" when={kind === 'filter'} name="check" size={18} color="{md.sys.color.on-secondary-container}" />
      <Icon
        id="lead-icon"
        when={kind !== 'filter'}
        index={
          icon === 'bot'
            ? 1
            : icon === 'folder'
              ? 2
              : icon === 'send'
                ? 3
                : icon === 'server'
                  ? 4
                  : icon === 'terminal'
                    ? 5
                    : icon === 'thumbs-up'
                      ? 6
                      : icon === 'thumbs-down'
                        ? 7
                        : icon === 'x'
                          ? 8
                          : icon === 'check'
                            ? 9
                            : icon === 'plus'
                              ? 10
                              : icon === 'minus'
                                ? 11
                                : icon === 'search'
                                  ? 12
                                  : icon === 'settings'
                                    ? 13
                                    : icon === 'house'
                                      ? 14
                                      : icon === 'menu'
                                        ? 15
                                        : icon === 'chevron-down'
                                          ? 16
                                          : icon === 'chevron-up'
                                            ? 17
                                            : icon === 'chevron-left'
                                              ? 18
                                              : icon === 'chevron-right'
                                                ? 19
                                                : icon === 'arrow-left'
                                                  ? 20
                                                  : icon === 'arrow-right'
                                                    ? 21
                                                    : icon === 'arrow-up'
                                                      ? 22
                                                      : icon === 'arrow-down'
                                                        ? 23
                                                        : icon === 'star'
                                                          ? 24
                                                          : icon === 'heart'
                                                            ? 25
                                                            : icon === 'share'
                                                              ? 26
                                                              : icon === 'share-2'
                                                                ? 27
                                                                : icon === 'bell'
                                                                  ? 28
                                                                  : icon === 'mail'
                                                                    ? 29
                                                                    : icon === 'message-circle'
                                                                      ? 30
                                                                      : icon === 'message-square'
                                                                        ? 31
                                                                        : icon === 'user'
                                                                          ? 32
                                                                          : icon === 'users'
                                                                            ? 33
                                                                            : icon === 'camera'
                                                                              ? 34
                                                                              : icon === 'image'
                                                                                ? 35
                                                                                : icon === 'video'
                                                                                  ? 36
                                                                                  : icon === 'play'
                                                                                    ? 37
                                                                                    : icon === 'pause'
                                                                                      ? 38
                                                                                      : icon === 'square'
                                                                                        ? 39
                                                                                        : icon === 'circle'
                                                                                          ? 40
                                                                                          : icon === 'trash-2'
                                                                                            ? 41
                                                                                            : icon === 'pencil'
                                                                                              ? 42
                                                                                              : icon === 'copy'
                                                                                                ? 43
                                                                                                : icon === 'download'
                                                                                                  ? 44
                                                                                                  : icon === 'upload'
                                                                                                    ? 45
                                                                                                    : icon === 'link'
                                                                                                      ? 46
                                                                                                      : icon === 'external-link'
                                                                                                        ? 47
                                                                                                        : icon === 'lock'
                                                                                                          ? 48
                                                                                                          : icon === 'lock-open'
                                                                                                            ? 49
                                                                                                            : icon === 'eye'
                                                                                                              ? 50
                                                                                                              : icon === 'eye-off'
                                                                                                                ? 51
                                                                                                                : icon === 'calendar'
                                                                                                                  ? 52
                                                                                                                  : icon === 'clock'
                                                                                                                    ? 53
                                                                                                                    : icon === 'map-pin'
                                                                                                                      ? 54
                                                                                                                      : icon === 'phone'
                                                                                                                        ? 55
                                                                                                                        : icon === 'globe'
                                                                                                                          ? 56
                                                                                                                          : icon === 'file'
                                                                                                                            ? 57
                                                                                                                            : icon === 'file-text'
                                                                                                                              ? 58
                                                                                                                              : icon === 'folder-open'
                                                                                                                                ? 59
                                                                                                                                : icon === 'code'
                                                                                                                                  ? 60
                                                                                                                                  : icon === 'git-branch'
                                                                                                                                    ? 61
                                                                                                                                    : icon ===
                                                                                                                                        'git-pull-request'
                                                                                                                                      ? 62
                                                                                                                                      : icon === 'cpu'
                                                                                                                                        ? 63
                                                                                                                                        : icon === 'database'
                                                                                                                                          ? 64
                                                                                                                                          : icon === 'cloud'
                                                                                                                                            ? 65
                                                                                                                                            : icon === 'wifi'
                                                                                                                                              ? 66
                                                                                                                                              : icon === 'sun'
                                                                                                                                                ? 67
                                                                                                                                                : icon ===
                                                                                                                                                    'moon'
                                                                                                                                                  ? 68
                                                                                                                                                  : icon ===
                                                                                                                                                      'zap'
                                                                                                                                                    ? 69
                                                                                                                                                    : icon ===
                                                                                                                                                        'sparkles'
                                                                                                                                                      ? 70
                                                                                                                                                      : icon ===
                                                                                                                                                          'rocket'
                                                                                                                                                        ? 71
                                                                                                                                                        : icon ===
                                                                                                                                                            'bookmark'
                                                                                                                                                          ? 72
                                                                                                                                                          : icon ===
                                                                                                                                                              'tag'
                                                                                                                                                            ? 73
                                                                                                                                                            : icon ===
                                                                                                                                                                'funnel'
                                                                                                                                                              ? 74
                                                                                                                                                              : icon ===
                                                                                                                                                                  'list'
                                                                                                                                                                ? 75
                                                                                                                                                                : icon ===
                                                                                                                                                                    'layout-grid'
                                                                                                                                                                  ? 76
                                                                                                                                                                  : icon ===
                                                                                                                                                                      'ellipsis'
                                                                                                                                                                    ? 77
                                                                                                                                                                    : icon ===
                                                                                                                                                                        'ellipsis-vertical'
                                                                                                                                                                      ? 78
                                                                                                                                                                      : icon ===
                                                                                                                                                                          'refresh-cw'
                                                                                                                                                                        ? 79
                                                                                                                                                                        : icon ===
                                                                                                                                                                            'rotate-ccw'
                                                                                                                                                                          ? 80
                                                                                                                                                                          : icon ===
                                                                                                                                                                              'info'
                                                                                                                                                                            ? 81
                                                                                                                                                                            : icon ===
                                                                                                                                                                                'circle-alert'
                                                                                                                                                                              ? 82
                                                                                                                                                                              : icon ===
                                                                                                                                                                                  'circle-help'
                                                                                                                                                                                ? 83
                                                                                                                                                                                : icon ===
                                                                                                                                                                                    'circle-check'
                                                                                                                                                                                  ? 84
                                                                                                                                                                                  : icon ===
                                                                                                                                                                                      'circle-x'
                                                                                                                                                                                    ? 85
                                                                                                                                                                                    : icon ===
                                                                                                                                                                                        'mic'
                                                                                                                                                                                      ? 86
                                                                                                                                                                                      : icon ===
                                                                                                                                                                                          'volume-2'
                                                                                                                                                                                        ? 87
                                                                                                                                                                                        : icon ===
                                                                                                                                                                                            'music'
                                                                                                                                                                                          ? 88
                                                                                                                                                                                          : icon ===
                                                                                                                                                                                              'headphones'
                                                                                                                                                                                            ? 89
                                                                                                                                                                                            : icon ===
                                                                                                                                                                                                'shopping-cart'
                                                                                                                                                                                              ? 90
                                                                                                                                                                                              : icon ===
                                                                                                                                                                                                  'credit-card'
                                                                                                                                                                                                ? 91
                                                                                                                                                                                                : icon ===
                                                                                                                                                                                                    'gift'
                                                                                                                                                                                                  ? 92
                                                                                                                                                                                                  : icon ===
                                                                                                                                                                                                      'trending-up'
                                                                                                                                                                                                    ? 93
                                                                                                                                                                                                    : icon ===
                                                                                                                                                                                                        'trending-down'
                                                                                                                                                                                                      ? 94
                                                                                                                                                                                                      : icon ===
                                                                                                                                                                                                          'chart-column'
                                                                                                                                                                                                        ? 95
                                                                                                                                                                                                        : icon ===
                                                                                                                                                                                                            'chart-line'
                                                                                                                                                                                                          ? 96
                                                                                                                                                                                                          : icon ===
                                                                                                                                                                                                              'chart-pie'
                                                                                                                                                                                                            ? 97
                                                                                                                                                                                                            : icon ===
                                                                                                                                                                                                                'activity'
                                                                                                                                                                                                              ? 98
                                                                                                                                                                                                              : icon ===
                                                                                                                                                                                                                  'layers'
                                                                                                                                                                                                                ? 99
                                                                                                                                                                                                                : icon ===
                                                                                                                                                                                                                    'palette'
                                                                                                                                                                                                                  ? 100
                                                                                                                                                                                                                  : icon ===
                                                                                                                                                                                                                      'sliders-horizontal'
                                                                                                                                                                                                                    ? 101
                                                                                                                                                                                                                    : icon ===
                                                                                                                                                                                                                        'log-in'
                                                                                                                                                                                                                      ? 102
                                                                                                                                                                                                                      : icon ===
                                                                                                                                                                                                                          'log-out'
                                                                                                                                                                                                                        ? 103
                                                                                                                                                                                                                        : icon ===
                                                                                                                                                                                                                            'wand-sparkles'
                                                                                                                                                                                                                          ? 104
                                                                                                                                                                                                                          : icon ===
                                                                                                                                                                                                                              'compass'
                                                                                                                                                                                                                            ? 105
                                                                                                                                                                                                                            : icon ===
                                                                                                                                                                                                                                'flask-conical'
                                                                                                                                                                                                                              ? 106
                                                                                                                                                                                                                              : -1
        }
        size={18}
        color={kind === 'assist' ? '{md.sys.color.primary}' : '{md.sys.color.on-surface-variant}'}
      />
    </Group>
    <Text
      id="label"
      text={label}
      size={14}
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
      color={kind === 'assist' ? '{md.sys.color.on-surface}' : '{md.sys.color.on-surface-variant}'}
    />
    <Text
      id="label-on"
      text={label}
      size={14}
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
    />
    <Icon
      id="close"
      when={kind === 'input'}
      name="x"
      size={18}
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
      color="{md.sys.color.on-surface-variant}"
    />
  </Group>
);
