// <text-field> (packages/m3e/m3e-text-field), written by generate/m3e-ui.ts: M3's filled and outlined text fields.
// `focused` (0 → 1) floats the label and colours the outline, `typed` (0 → 1) types the value in, and the caret blinks
// on `phase` (seconds) while it has focus. Below 0 they play on the layer's own clock: focused at 0.4 s, typing from
// 0.9 s at ten characters a second. `icon` is a leading Lucide icon by name (see icon.tsx). The outlined field's label
// sits on a surface-coloured patch over its outline, as the stage's does.
import Icon from './icon.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  variant: { type: 'string', default: 'outlined', group: 'Look' },
  label: { type: 'string', default: 'Bot 名字', group: 'Text', translate: true },
  value: { type: 'string', default: '测试工程师', group: 'Text', translate: true },
  typed: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  focused: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  phase: { type: 'number', default: -1, group: 'State' },
  supporting: { type: 'string', default: '', group: 'Text', translate: true },
  icon: { type: 'string', default: '', group: 'Text' },
  width: { type: 'number', default: 280, min: 0, group: 'Look' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="text-field" scale={zoom}>
    <Rect id="well" when={variant === 'filled'} w={width} h={56} radius={4} fill="{md.sys.color.surface-container-highest}" />
    <Rect id="well-foot" when={variant === 'filled'} y={14} w={width} h={28} fill="{md.sys.color.surface-container-highest}" />
    <Rect
      id="rule"
      when={variant === 'filled'}
      y={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return 28 - mix(1, 2, f) / 2;
      }}
      w={width}
      h={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return mix(1, 2, f);
      }}
      fill="{md.sys.color.on-surface-variant}"
    />
    <Rect
      id="rule-on"
      when={variant === 'filled'}
      y={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return 28 - mix(1, 2, f) / 2;
      }}
      w={width}
      h={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return mix(1, 2, f);
      }}
      fill="{md.sys.color.primary}"
      opacity={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return f;
      }}
    />
    <Rect
      id="box"
      when={variant !== 'filled'}
      w={width}
      h={56}
      radius={4}
      fill="rgba(0, 0, 0, 0)"
      stroke="{md.sys.color.outline}"
      strokeWidth={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return mix(1, 2, f);
      }}
    />
    <Rect
      id="box-on"
      when={variant !== 'filled'}
      w={width}
      h={56}
      radius={4}
      fill="rgba(0, 0, 0, 0)"
      stroke="{md.sys.color.primary}"
      strokeWidth={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return mix(1, 2, f);
      }}
      opacity={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return f;
      }}
    />
    <Icon
      id="lead"
      when={!empty(icon)}
      x={-width / 2 + 24}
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
                                                                                                                                  : icon === 'git-pull-request'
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
                                                                                                                                              : icon === 'moon'
                                                                                                                                                ? 68
                                                                                                                                                : icon === 'zap'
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
      size={24}
      color="{md.sys.color.on-surface-variant}"
    />
    <Text id="label-measure" text={label} size={12} opacity={0} />
    <Rect
      id="notch"
      when={variant !== 'filled'}
      x={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return -width / 2 + left - 4 + (size('label-measure').w + 8) / 2;
      }}
      y={-28}
      w={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return size('label-measure').w + 8;
      }}
      h={4}
      fill="{md.sys.color.surface}"
      opacity={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return up;
      }}
    />
    <Text
      id="label"
      text={label}
      size={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return mix(16, 12, up);
      }}
      w={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return width - left - 16;
      }}
      align="left"
      x={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return -width / 2 + left + (width - left - 16) / 2;
      }}
      y={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return filled > 0.5 ? mix(0, -12, up) : mix(0, -28, up);
      }}
      color="{md.sys.color.on-surface-variant}"
    />
    <Text
      id="label-on"
      text={label}
      size={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return mix(16, 12, up);
      }}
      w={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return width - left - 16;
      }}
      align="left"
      x={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return -width / 2 + left + (width - left - 16) / 2;
      }}
      y={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return filled > 0.5 ? mix(0, -12, up) : mix(0, -28, up);
      }}
      color="{md.sys.color.primary}"
      opacity={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return f;
      }}
    />
    <Text
      id="value"
      text={value}
      size={16}
      w={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return width - left - 16;
      }}
      align="left"
      x={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return -width / 2 + left + (width - left - 16) / 2;
      }}
      y={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return filled > 0.5 ? 8 : 0;
      }}
      color="{md.sys.color.on-surface}"
      typed={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return shown;
      }}
    />
    <Text
      id="typed-measure"
      text={value}
      size={16}
      opacity={0}
      typed={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return shown;
      }}
      hug
    />
    <Rect
      id="caret"
      x={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return -width / 2 + left + (shown > 0 ? size('typed-measure').w : 0) + 2;
      }}
      y={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return filled > 0.5 ? 8 : 0;
      }}
      w={2}
      h={20}
      fill="{md.sys.color.primary}"
      opacity={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return f > 0.5 && floor((phase >= 0 ? phase : t) * 2) - floor(phase >= 0 ? phase : t) * 2 === 0 ? 1 : 0;
      }}
    />
    <Text
      id="supporting"
      when={!empty(supporting)}
      text={supporting}
      size={12}
      w={width - 32}
      align="left"
      x={0}
      y={44}
      color="{md.sys.color.on-surface-variant}"
    />
  </Group>
);
