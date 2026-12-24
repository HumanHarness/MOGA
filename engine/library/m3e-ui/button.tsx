// <button> (packages/m3e/m3e-button), written by generate/m3e-ui.ts: M3 Expressive's common button in five sizes
// (xs … xl) and five colour styles (filled, tonal, outlined, elevated, text). `pressed` squishes its corners and, with
// `hovered`, lays the state layer over it; a `toggle` morphs round ↔ square and changes colour as `selected` goes
// 0 → 1. Each state below 0 plays on the layer's own clock: hovered at 0.6 s, pressed at 1.1 s (and toggled at 1.3 s).
// `icon` is a Lucide icon by name (see icon.tsx). The elevated style's shadow is not drawn.
import Icon from './icon.tsx';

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
  <Group id="button" scale={zoom}>
    <Text id="measure" text={label} size={size === 'm' ? 16 : size === 'l' ? 24 : size === 'xl' ? 32 : 14} weight={500} letterSpacing={0.007} opacity={0} />
    <Rect
      id="plate"
      w={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return (
          (size === 'xs' ? 12 : size === 'm' ? 24 : size === 'l' ? 48 : size === 'xl' ? 64 : 16) * 2 +
          size('measure').w +
          (empty(icon)
            ? 0
            : (size === 'xs' ? 20 : size === 'm' ? 24 : size === 'l' ? 32 : size === 'xl' ? 40 : 20) +
              (size === 'xs' ? 4 : size === 'm' ? 8 : size === 'l' ? 12 : size === 'xl' ? 16 : 8))
        );
      }}
      h={size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40}
      radius={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return max(
          0,
          mix(
            mix(
              shape === 'square'
                ? size === 'xs'
                  ? 12
                  : size === 'm'
                    ? 16
                    : size === 'l'
                      ? 28
                      : size === 'xl'
                        ? 28
                        : 12
                : (size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40) / 2,
              shape === 'square'
                ? (size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40) / 2
                : size === 'xs'
                  ? 12
                  : size === 'm'
                    ? 16
                    : size === 'l'
                      ? 28
                      : size === 'xl'
                        ? 28
                        : 12,
              sel,
            ),
            size === 'xs' ? 8 : size === 'm' ? 12 : size === 'l' ? 16 : size === 'xl' ? 16 : 8,
            pr,
          ),
        );
      }}
      fill={
        toggle > 0.5
          ? variant === 'tonal'
            ? '{md.sys.color.secondary-container}'
            : variant === 'outlined'
              ? 'rgba(0, 0, 0, 0)'
              : variant === 'elevated'
                ? '{md.sys.color.surface-container-low}'
                : variant === 'text'
                  ? 'rgba(0, 0, 0, 0)'
                  : variant === 'standard'
                    ? 'rgba(0, 0, 0, 0)'
                    : '{md.sys.color.surface-container}'
          : variant === 'tonal'
            ? '{md.sys.color.secondary-container}'
            : variant === 'outlined'
              ? 'rgba(0, 0, 0, 0)'
              : variant === 'elevated'
                ? '{md.sys.color.surface-container-low}'
                : variant === 'text'
                  ? 'rgba(0, 0, 0, 0)'
                  : variant === 'standard'
                    ? 'rgba(0, 0, 0, 0)'
                    : '{md.sys.color.primary}'
      }
    />
    <Rect
      id="plate-on"
      w={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return (
          (size === 'xs' ? 12 : size === 'm' ? 24 : size === 'l' ? 48 : size === 'xl' ? 64 : 16) * 2 +
          size('measure').w +
          (empty(icon)
            ? 0
            : (size === 'xs' ? 20 : size === 'm' ? 24 : size === 'l' ? 32 : size === 'xl' ? 40 : 20) +
              (size === 'xs' ? 4 : size === 'm' ? 8 : size === 'l' ? 12 : size === 'xl' ? 16 : 8))
        );
      }}
      h={size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40}
      radius={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return max(
          0,
          mix(
            mix(
              shape === 'square'
                ? size === 'xs'
                  ? 12
                  : size === 'm'
                    ? 16
                    : size === 'l'
                      ? 28
                      : size === 'xl'
                        ? 28
                        : 12
                : (size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40) / 2,
              shape === 'square'
                ? (size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40) / 2
                : size === 'xs'
                  ? 12
                  : size === 'm'
                    ? 16
                    : size === 'l'
                      ? 28
                      : size === 'xl'
                        ? 28
                        : 12,
              sel,
            ),
            size === 'xs' ? 8 : size === 'm' ? 12 : size === 'l' ? 16 : size === 'xl' ? 16 : 8,
            pr,
          ),
        );
      }}
      fill={
        variant === 'tonal'
          ? '{md.sys.color.secondary}'
          : variant === 'outlined'
            ? '{md.sys.color.inverse-surface}'
            : variant === 'elevated'
              ? '{md.sys.color.primary}'
              : variant === 'text'
                ? 'rgba(0, 0, 0, 0)'
                : variant === 'standard'
                  ? 'rgba(0, 0, 0, 0)'
                  : '{md.sys.color.primary}'
      }
      opacity={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return sel;
      }}
    />
    <Rect
      id="outline"
      when={variant === 'outlined'}
      w={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return (
          (size === 'xs' ? 12 : size === 'm' ? 24 : size === 'l' ? 48 : size === 'xl' ? 64 : 16) * 2 +
          size('measure').w +
          (empty(icon)
            ? 0
            : (size === 'xs' ? 20 : size === 'm' ? 24 : size === 'l' ? 32 : size === 'xl' ? 40 : 20) +
              (size === 'xs' ? 4 : size === 'm' ? 8 : size === 'l' ? 12 : size === 'xl' ? 16 : 8))
        );
      }}
      h={size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40}
      radius={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return max(
          0,
          mix(
            mix(
              shape === 'square'
                ? size === 'xs'
                  ? 12
                  : size === 'm'
                    ? 16
                    : size === 'l'
                      ? 28
                      : size === 'xl'
                        ? 28
                        : 12
                : (size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40) / 2,
              shape === 'square'
                ? (size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40) / 2
                : size === 'xs'
                  ? 12
                  : size === 'm'
                    ? 16
                    : size === 'l'
                      ? 28
                      : size === 'xl'
                        ? 28
                        : 12,
              sel,
            ),
            size === 'xs' ? 8 : size === 'm' ? 12 : size === 'l' ? 16 : size === 'xl' ? 16 : 8,
            pr,
          ),
        );
      }}
      fill="rgba(0, 0, 0, 0)"
      stroke={toggle > 0.5 ? '{md.sys.color.inverse-surface}' : '{md.sys.color.outline-variant}'}
      strokeWidth={size === 'xs' ? 1 : size === 'm' ? 1 : size === 'l' ? 2 : size === 'xl' ? 3 : 1}
      opacity={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return toggle > 0.5 ? max(1 - sel, sel) : 1;
      }}
    />
    <Rect
      id="state"
      w={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return (
          (size === 'xs' ? 12 : size === 'm' ? 24 : size === 'l' ? 48 : size === 'xl' ? 64 : 16) * 2 +
          size('measure').w +
          (empty(icon)
            ? 0
            : (size === 'xs' ? 20 : size === 'm' ? 24 : size === 'l' ? 32 : size === 'xl' ? 40 : 20) +
              (size === 'xs' ? 4 : size === 'm' ? 8 : size === 'l' ? 12 : size === 'xl' ? 16 : 8))
        );
      }}
      h={size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40}
      radius={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return max(
          0,
          mix(
            mix(
              shape === 'square'
                ? size === 'xs'
                  ? 12
                  : size === 'm'
                    ? 16
                    : size === 'l'
                      ? 28
                      : size === 'xl'
                        ? 28
                        : 12
                : (size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40) / 2,
              shape === 'square'
                ? (size === 'xs' ? 32 : size === 'm' ? 56 : size === 'l' ? 96 : size === 'xl' ? 136 : 40) / 2
                : size === 'xs'
                  ? 12
                  : size === 'm'
                    ? 16
                    : size === 'l'
                      ? 28
                      : size === 'xl'
                        ? 28
                        : 12,
              sel,
            ),
            size === 'xs' ? 8 : size === 'm' ? 12 : size === 'l' ? 16 : size === 'xl' ? 16 : 8,
            pr,
          ),
        );
      }}
      fill={
        toggle > 0.5
          ? variant === 'tonal'
            ? '{md.sys.color.on-secondary-container}'
            : variant === 'outlined'
              ? '{md.sys.color.on-surface-variant}'
              : variant === 'elevated'
                ? '{md.sys.color.primary}'
                : variant === 'text'
                  ? '{md.sys.color.primary}'
                  : variant === 'standard'
                    ? '{md.sys.color.on-surface-variant}'
                    : '{md.sys.color.on-surface-variant}'
          : variant === 'tonal'
            ? '{md.sys.color.on-secondary-container}'
            : variant === 'outlined'
              ? '{md.sys.color.on-surface-variant}'
              : variant === 'elevated'
                ? '{md.sys.color.primary}'
                : variant === 'text'
                  ? '{md.sys.color.primary}'
                  : variant === 'standard'
                    ? '{md.sys.color.on-surface-variant}'
                    : '{md.sys.color.on-primary}'
      }
      opacity={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return hov * 0.08 + pr * 0.1;
      }}
    />
    <Icon
      id="icon"
      when={!empty(icon)}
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
      x={(t) =>
        -(
          size('measure').w +
          (size === 'xs' ? 20 : size === 'm' ? 24 : size === 'l' ? 32 : size === 'xl' ? 40 : 20) +
          (size === 'xs' ? 4 : size === 'm' ? 8 : size === 'l' ? 12 : size === 'xl' ? 16 : 8)
        ) /
          2 +
        (size === 'xs' ? 20 : size === 'm' ? 24 : size === 'l' ? 32 : size === 'xl' ? 40 : 20) / 2
      }
      size={size === 'xs' ? 20 : size === 'm' ? 24 : size === 'l' ? 32 : size === 'xl' ? 40 : 20}
      color={(t) =>
        mix(
          toggle > 0.5
            ? variant === 'tonal'
              ? '{md.sys.color.on-secondary-container}'
              : variant === 'outlined'
                ? '{md.sys.color.on-surface-variant}'
                : variant === 'elevated'
                  ? '{md.sys.color.primary}'
                  : variant === 'text'
                    ? '{md.sys.color.primary}'
                    : variant === 'standard'
                      ? '{md.sys.color.on-surface-variant}'
                      : '{md.sys.color.on-surface-variant}'
            : variant === 'tonal'
              ? '{md.sys.color.on-secondary-container}'
              : variant === 'outlined'
                ? '{md.sys.color.on-surface-variant}'
                : variant === 'elevated'
                  ? '{md.sys.color.primary}'
                  : variant === 'text'
                    ? '{md.sys.color.primary}'
                    : variant === 'standard'
                      ? '{md.sys.color.on-surface-variant}'
                      : '{md.sys.color.on-primary}',
          variant === 'tonal'
            ? '{md.sys.color.on-secondary}'
            : variant === 'outlined'
              ? '{md.sys.color.inverse-on-surface}'
              : variant === 'elevated'
                ? '{md.sys.color.on-primary}'
                : variant === 'text'
                  ? '{md.sys.color.primary}'
                  : variant === 'standard'
                    ? '{md.sys.color.primary}'
                    : '{md.sys.color.on-primary}',
          clamp(toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0, 0, 1),
        )
      }
      stroke={(size === 'xs' ? 20 : size === 'm' ? 24 : size === 'l' ? 32 : size === 'xl' ? 40 : 20) >= 32 ? 2.25 : 2}
    />
    <Text
      id="label-off"
      text={label}
      size={size === 'm' ? 16 : size === 'l' ? 24 : size === 'xl' ? 32 : 14}
      weight={500}
      letterSpacing={0.007}
      x={(t) =>
        empty(icon)
          ? 0
          : ((size === 'xs' ? 20 : size === 'm' ? 24 : size === 'l' ? 32 : size === 'xl' ? 40 : 20) +
              (size === 'xs' ? 4 : size === 'm' ? 8 : size === 'l' ? 12 : size === 'xl' ? 16 : 8)) /
            2
      }
      color={
        toggle > 0.5
          ? variant === 'tonal'
            ? '{md.sys.color.on-secondary-container}'
            : variant === 'outlined'
              ? '{md.sys.color.on-surface-variant}'
              : variant === 'elevated'
                ? '{md.sys.color.primary}'
                : variant === 'text'
                  ? '{md.sys.color.primary}'
                  : variant === 'standard'
                    ? '{md.sys.color.on-surface-variant}'
                    : '{md.sys.color.on-surface-variant}'
          : variant === 'tonal'
            ? '{md.sys.color.on-secondary-container}'
            : variant === 'outlined'
              ? '{md.sys.color.on-surface-variant}'
              : variant === 'elevated'
                ? '{md.sys.color.primary}'
                : variant === 'text'
                  ? '{md.sys.color.primary}'
                  : variant === 'standard'
                    ? '{md.sys.color.on-surface-variant}'
                    : '{md.sys.color.on-primary}'
      }
      opacity={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return 1 - sel;
      }}
    />
    <Text
      id="label-on"
      text={label}
      size={size === 'm' ? 16 : size === 'l' ? 24 : size === 'xl' ? 32 : 14}
      weight={500}
      letterSpacing={0.007}
      x={(t) =>
        empty(icon)
          ? 0
          : ((size === 'xs' ? 20 : size === 'm' ? 24 : size === 'l' ? 32 : size === 'xl' ? 40 : 20) +
              (size === 'xs' ? 4 : size === 'm' ? 8 : size === 'l' ? 12 : size === 'xl' ? 16 : 8)) /
            2
      }
      color={
        variant === 'tonal'
          ? '{md.sys.color.on-secondary}'
          : variant === 'outlined'
            ? '{md.sys.color.inverse-on-surface}'
            : variant === 'elevated'
              ? '{md.sys.color.on-primary}'
              : variant === 'text'
                ? '{md.sys.color.primary}'
                : variant === 'standard'
                  ? '{md.sys.color.primary}'
                  : '{md.sys.color.on-primary}'
      }
      opacity={(t) => {
        const hov = hovered >= 0 ? hovered : clamp(ease('{md.sys.motion.spring.expressive.effects.fast}', t - 0.6), 0, 1);
        const pr =
          pressed >= 0
            ? pressed
            : clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.1), 0, 1) *
              (1 - clamp(ease('{md.sys.motion.spring.expressive.spatial.fast}', t - 1.4), 0, 1));
        const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1.3)) : 0;
        return sel;
      }}
    />
  </Group>
);
