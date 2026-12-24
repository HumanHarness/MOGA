// <text-field> (packages/m3e/m3e-text-field), written by generate/m3e-ui.ts: M3's filled and outlined text fields.
// `focused` (0 → 1) floats the label and colours the outline, `typed` (0 → 1) types the value in, and the caret blinks
// on `phase` (seconds) while it has focus. Below 0 they play on the layer's own clock: focused at 0.4 s, typing from
// 0.9 s at ten characters a second. `icon` is a leading Lucide icon by name (see icon.tsx). The outlined field's label
// sits on a surface-coloured patch over its outline, as the stage's does.
import Icon from '../icon.tsx';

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
};

export default () => (
  <Group id="root">
    <Rect id="well" fill="{md.sys.color.surface-container-highest}" h={56} radius={4} w={width} when={variant === 'filled'} />
    <Rect id="well-foot" fill="{md.sys.color.surface-container-highest}" h={28} w={width} when={variant === 'filled'} y={14} />
    <Rect
      id="rule"
      fill="{md.sys.color.on-surface-variant}"
      h={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return mix(1, 2, f);
      }}
      w={width}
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
    />
    <Rect
      id="rule-on"
      fill="{md.sys.color.primary}"
      h={(t) => {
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
      w={width}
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
    />
    <Rect
      id="box"
      fill="rgba(0, 0, 0, 0)"
      h={56}
      radius={4}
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
      w={width}
      when={variant !== 'filled'}
    />
    <Rect
      id="box-on"
      fill="rgba(0, 0, 0, 0)"
      h={56}
      opacity={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return f;
      }}
      radius={4}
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
      w={width}
      when={variant !== 'filled'}
    />
    <Icon
      id="lead"
      color="{md.sys.color.on-surface-variant}"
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
      when={!empty(icon)}
      x={-width / 2 + 24}
    />
    <Text id="label-measure" opacity={0} size={12} text={label} />
    <Rect
      id="notch"
      fill="{md.sys.color.surface}"
      h={4}
      opacity={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return up;
      }}
      w={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return size('label-measure').w + 8;
      }}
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
    />
    <Text
      id="label"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      size={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return mix(16, 12, up);
      }}
      text={label}
      w={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return width - left - 16;
      }}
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
    />
    <Text
      id="label-on"
      align="left"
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
      size={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return mix(16, 12, up);
      }}
      text={label}
      w={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return width - left - 16;
      }}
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
    />
    <Text
      id="value"
      align="left"
      color="{md.sys.color.on-surface}"
      size={16}
      text={value}
      typed={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return shown;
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
    />
    <Text
      id="typed-measure"
      hug={true}
      opacity={0}
      size={16}
      text={value}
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
    <Rect
      id="caret"
      fill="{md.sys.color.primary}"
      h={20}
      opacity={(t) => {
        const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.4), 0, 1);
        const n = len(value);
        const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
        const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
        const filled = variant === 'filled' ? 1 : 0;
        const left = empty(icon) ? 16 : 52;
        return f > 0.5 && floor((phase >= 0 ? phase : t) * 2) - floor(phase >= 0 ? phase : t) * 2 === 0 ? 1 : 0;
      }}
      w={2}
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
    />
    <Text
      id="supporting"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      size={12}
      text={supporting}
      w={width - 32}
      when={!empty(supporting)}
      x={0}
      y={44}
    />
  </Group>
);
