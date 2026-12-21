// <shape> (packages/m3e/m3e-shape), written by generate/m3e-ui.ts: an M3 Expressive shape morphing to another
// (cookie-9 to flower, the stage's defaults) as `morph` goes 0 → 1 (springs overshoot), turned `rotation` degrees,
// filled, outlined (`strokeWidth`; with `fillOpacity` 0 a ring) or both, `draw` tracing its outline, with an optional
// Lucide icon in the middle. Below 0, `morph` springs at 1 s on the layer's own clock. The pair is fixed here, since a
// path cannot be chosen by a string: another pair is another run of generate/m3e-ui.ts (the 26 shapes alone are
// @moga/m3e-shapes). Stretching into a bar with round ends is not drawn.
import Icon from './icon.tsx';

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
  <Group id="shape" scale={zoom}>
    <Group id="size" scaleX={width / 100} scaleY={height / 100} rotate={(t) => rotation}>
      <Morph
        id="fill"
        fill={color}
        opacity={fillOpacity}
        progress={(t) => (morph >= 0 ? morph : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1))}
      >
        <Path
          id="fill-cookie-9"
          d="M-0.01 -49.99L2.65 -49.77L5.26 -49.11L7.75 -48.00L10.08 -46.45L12.25 -44.75L14.45 -43.48L16.73 -42.59L19.17 -42.06L21.85 -41.89L24.63 -41.67L27.28 -41.00L29.73 -39.92L31.96 -38.46L33.92 -36.66L35.57 -34.56L36.86 -32.18L37.77 -29.57L38.34 -26.84L39.11 -24.38L40.18 -22.18L41.57 -20.17L43.34 -18.28L45.39 -16.41L47.12 -14.29L48.45 -11.97L49.38 -9.48L49.90 -6.88L50.00 -4.24L49.67 -1.58L48.91 1.02L47.70 3.52L46.53 5.91L45.79 8.28L45.41 10.68L45.39 13.19L45.76 15.89L45.94 18.66L45.67 21.36L44.99 23.95L43.90 26.37L42.44 28.59L40.63 30.55L38.49 32.20L36.06 33.50L33.50 34.54L31.28 35.77L29.35 37.28L27.64 39.08L26.13 41.28L24.60 43.65L22.75 45.70L20.62 47.37L18.27 48.66L15.75 49.53L13.11 49.99L10.40 49.99L7.67 49.52L4.99 48.65L2.45 48.05L-0.01 47.86L-2.48 48.05L-5.02 48.66L-7.70 49.53L-10.42 49.99L-13.13 49.98L-15.77 49.53L-18.29 48.65L-20.64 47.36L-22.77 45.68L-24.62 43.63L-26.14 41.26L-27.66 39.07L-29.36 37.27L-31.29 35.76L-33.52 34.53L-36.08 33.50L-38.51 32.19L-40.64 30.54L-42.44 28.58L-43.90 26.36L-44.99 23.94L-45.68 21.35L-45.94 18.65L-45.75 15.88L-45.39 13.18L-45.41 10.67L-45.79 8.27L-46.53 5.91L-47.71 3.52L-48.91 1.02L-49.67 -1.58L-50.00 -4.23L-49.90 -6.88L-49.38 -9.47L-48.45 -11.96L-47.12 -14.29L-45.40 -16.40L-43.35 -18.28L-41.57 -20.16L-40.19 -22.17L-39.11 -24.37L-38.34 -26.83L-37.77 -29.56L-36.87 -32.17L-35.58 -34.54L-33.93 -36.65L-31.98 -38.45L-29.75 -39.91L-27.30 -41.00L-24.66 -41.66L-21.88 -41.89L-19.19 -42.05L-16.75 -42.58L-14.47 -43.47L-12.27 -44.73L-10.10 -46.43L-7.77 -47.98L-5.28 -49.10L-2.67 -49.77Z"
        />
        <Path
          id="fill-flower"
          d="M0.00 -50.00L2.60 -49.62L5.10 -48.49L7.38 -46.63L9.37 -44.07L10.95 -40.86L12.01 -36.97L12.36 -32.20L14.03 -31.51L17.65 -34.64L21.15 -36.63L24.54 -37.79L27.75 -38.19L30.68 -37.89L33.25 -36.93L35.36 -35.36L36.93 -33.25L37.89 -30.68L38.19 -27.75L37.79 -24.54L36.63 -21.15L34.64 -17.65L31.51 -14.03L32.20 -12.36L36.97 -12.01L40.86 -10.95L44.07 -9.37L46.63 -7.38L48.49 -5.10L49.62 -2.60L50.00 0.00L49.62 2.60L48.49 5.10L46.63 7.38L44.07 9.37L40.86 10.95L36.97 12.01L32.20 12.36L31.51 14.03L34.64 17.65L36.63 21.15L37.79 24.54L38.19 27.75L37.89 30.68L36.93 33.25L35.36 35.36L33.25 36.93L30.68 37.89L27.75 38.19L24.54 37.79L21.15 36.63L17.65 34.64L14.03 31.51L12.36 32.20L12.01 36.97L10.95 40.86L9.37 44.07L7.38 46.63L5.10 48.49L2.60 49.62L0.00 50.00L-2.60 49.62L-5.10 48.49L-7.38 46.63L-9.37 44.07L-10.95 40.86L-12.01 36.97L-12.36 32.20L-14.03 31.51L-17.65 34.64L-21.15 36.63L-24.54 37.79L-27.75 38.19L-30.68 37.89L-33.25 36.93L-35.36 35.36L-36.93 33.25L-37.89 30.68L-38.19 27.75L-37.79 24.54L-36.63 21.15L-34.64 17.65L-31.51 14.03L-32.20 12.36L-36.97 12.01L-40.86 10.95L-44.07 9.37L-46.63 7.38L-48.49 5.10L-49.62 2.60L-50.00 0.00L-49.62 -2.60L-48.49 -5.10L-46.63 -7.38L-44.07 -9.37L-40.86 -10.95L-36.97 -12.01L-32.20 -12.36L-31.51 -14.03L-34.64 -17.65L-36.63 -21.15L-37.79 -24.54L-38.19 -27.75L-37.89 -30.68L-36.93 -33.25L-35.36 -35.36L-33.25 -36.93L-30.68 -37.89L-27.75 -38.19L-24.54 -37.79L-21.15 -36.63L-17.65 -34.64L-14.03 -31.51L-12.36 -32.20L-12.01 -36.97L-10.95 -40.86L-9.37 -44.07L-7.38 -46.63L-5.10 -48.49L-2.60 -49.62Z"
        />
      </Morph>
      <Trim id="trace" end={draw}>
        <Morph
          id="line"
          when={strokeWidth > 0}
          fill="rgba(0, 0, 0, 0)"
          stroke={strokeColor}
          strokeWidth={(strokeWidth * 100) / max(1, min(width, height))}
          progress={(t) => (morph >= 0 ? morph : ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1))}
        >
          <Path
            id="line-cookie-9"
            d="M-0.01 -49.99L2.65 -49.77L5.26 -49.11L7.75 -48.00L10.08 -46.45L12.25 -44.75L14.45 -43.48L16.73 -42.59L19.17 -42.06L21.85 -41.89L24.63 -41.67L27.28 -41.00L29.73 -39.92L31.96 -38.46L33.92 -36.66L35.57 -34.56L36.86 -32.18L37.77 -29.57L38.34 -26.84L39.11 -24.38L40.18 -22.18L41.57 -20.17L43.34 -18.28L45.39 -16.41L47.12 -14.29L48.45 -11.97L49.38 -9.48L49.90 -6.88L50.00 -4.24L49.67 -1.58L48.91 1.02L47.70 3.52L46.53 5.91L45.79 8.28L45.41 10.68L45.39 13.19L45.76 15.89L45.94 18.66L45.67 21.36L44.99 23.95L43.90 26.37L42.44 28.59L40.63 30.55L38.49 32.20L36.06 33.50L33.50 34.54L31.28 35.77L29.35 37.28L27.64 39.08L26.13 41.28L24.60 43.65L22.75 45.70L20.62 47.37L18.27 48.66L15.75 49.53L13.11 49.99L10.40 49.99L7.67 49.52L4.99 48.65L2.45 48.05L-0.01 47.86L-2.48 48.05L-5.02 48.66L-7.70 49.53L-10.42 49.99L-13.13 49.98L-15.77 49.53L-18.29 48.65L-20.64 47.36L-22.77 45.68L-24.62 43.63L-26.14 41.26L-27.66 39.07L-29.36 37.27L-31.29 35.76L-33.52 34.53L-36.08 33.50L-38.51 32.19L-40.64 30.54L-42.44 28.58L-43.90 26.36L-44.99 23.94L-45.68 21.35L-45.94 18.65L-45.75 15.88L-45.39 13.18L-45.41 10.67L-45.79 8.27L-46.53 5.91L-47.71 3.52L-48.91 1.02L-49.67 -1.58L-50.00 -4.23L-49.90 -6.88L-49.38 -9.47L-48.45 -11.96L-47.12 -14.29L-45.40 -16.40L-43.35 -18.28L-41.57 -20.16L-40.19 -22.17L-39.11 -24.37L-38.34 -26.83L-37.77 -29.56L-36.87 -32.17L-35.58 -34.54L-33.93 -36.65L-31.98 -38.45L-29.75 -39.91L-27.30 -41.00L-24.66 -41.66L-21.88 -41.89L-19.19 -42.05L-16.75 -42.58L-14.47 -43.47L-12.27 -44.73L-10.10 -46.43L-7.77 -47.98L-5.28 -49.10L-2.67 -49.77Z"
          />
          <Path
            id="line-flower"
            d="M0.00 -50.00L2.60 -49.62L5.10 -48.49L7.38 -46.63L9.37 -44.07L10.95 -40.86L12.01 -36.97L12.36 -32.20L14.03 -31.51L17.65 -34.64L21.15 -36.63L24.54 -37.79L27.75 -38.19L30.68 -37.89L33.25 -36.93L35.36 -35.36L36.93 -33.25L37.89 -30.68L38.19 -27.75L37.79 -24.54L36.63 -21.15L34.64 -17.65L31.51 -14.03L32.20 -12.36L36.97 -12.01L40.86 -10.95L44.07 -9.37L46.63 -7.38L48.49 -5.10L49.62 -2.60L50.00 0.00L49.62 2.60L48.49 5.10L46.63 7.38L44.07 9.37L40.86 10.95L36.97 12.01L32.20 12.36L31.51 14.03L34.64 17.65L36.63 21.15L37.79 24.54L38.19 27.75L37.89 30.68L36.93 33.25L35.36 35.36L33.25 36.93L30.68 37.89L27.75 38.19L24.54 37.79L21.15 36.63L17.65 34.64L14.03 31.51L12.36 32.20L12.01 36.97L10.95 40.86L9.37 44.07L7.38 46.63L5.10 48.49L2.60 49.62L0.00 50.00L-2.60 49.62L-5.10 48.49L-7.38 46.63L-9.37 44.07L-10.95 40.86L-12.01 36.97L-12.36 32.20L-14.03 31.51L-17.65 34.64L-21.15 36.63L-24.54 37.79L-27.75 38.19L-30.68 37.89L-33.25 36.93L-35.36 35.36L-36.93 33.25L-37.89 30.68L-38.19 27.75L-37.79 24.54L-36.63 21.15L-34.64 17.65L-31.51 14.03L-32.20 12.36L-36.97 12.01L-40.86 10.95L-44.07 9.37L-46.63 7.38L-48.49 5.10L-49.62 2.60L-50.00 0.00L-49.62 -2.60L-48.49 -5.10L-46.63 -7.38L-44.07 -9.37L-40.86 -10.95L-36.97 -12.01L-32.20 -12.36L-31.51 -14.03L-34.64 -17.65L-36.63 -21.15L-37.79 -24.54L-38.19 -27.75L-37.89 -30.68L-36.93 -33.25L-35.36 -35.36L-33.25 -36.93L-30.68 -37.89L-27.75 -38.19L-24.54 -37.79L-21.15 -36.63L-17.65 -34.64L-14.03 -31.51L-12.36 -32.20L-12.01 -36.97L-10.95 -40.86L-9.37 -44.07L-7.38 -46.63L-5.10 -48.49L-2.60 -49.62Z"
          />
        </Morph>
      </Trim>
    </Group>
    <Icon
      id="glyph"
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
      size={min(width, height) * 0.4}
      color={iconColor}
    />
  </Group>
);
