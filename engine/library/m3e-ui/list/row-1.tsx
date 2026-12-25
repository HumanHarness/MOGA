// <list> (packages/m3e/m3e-list), written by generate/m3e-ui.ts: M3 Expressive's segmented list, up to 4 rows. Each
// row has an icon (a Lucide name), a headline and a supporting line (the stage's "icon|headline|supporting" row, as
// `icon1`, `headline1`, `line1` …; a row with no headline is left out); a selected row rounds its corners fully and
// turns secondary-container, its icon tile turning primary. `active` is the selected row from 0 (keyframe it to move
// the selection; between two rows both are half selected); below 0 the second row is selected at 1 s on the layer's
// own clock.
import Icon from '../icon.tsx';

export const params = {
  icon1: { type: 'string', default: 'bot', group: 'Row 1' },
  headline1: { type: 'string', default: '托布', group: 'Row 1', translate: true },
  line1: { type: 'string', default: '总管 · 在线', group: 'Row 1', translate: true },
  active: { type: 'number', default: -1, min: -1, group: 'State' },
  width: { type: 'number', default: 320, min: 0, group: 'Look' },
  segmented: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <Rect
      id="row-1-plate"
      fill={segmented > 0.5 ? '{md.sys.color.surface-container}' : '{md.sys.color.surface}'}
      h={72}
      radius={(t) => (segmented > 0.5 ? mix(20, 28, active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0) : 0)}
      w={width}
    />
    <Rect
      id="row-1-on"
      fill="{md.sys.color.secondary-container}"
      h={72}
      opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0, 0, 1)}
      radius={(t) => (segmented > 0.5 ? mix(20, 28, active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0) : 0)}
      w={width}
    />
    <Rect
      id="row-1-tile"
      fill="{md.sys.color.primary-container}"
      h={40}
      radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0)}
      w={40}
      when={!empty(icon1)}
      x={-width / 2 + 36}
    />
    <Rect
      id="row-1-tile-on"
      fill="{md.sys.color.primary}"
      h={40}
      opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0, 0, 1)}
      radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0)}
      w={40}
      when={!empty(icon1)}
      x={-width / 2 + 36}
    />
    <Icon
      id="row-1-icon"
      color={(t) => mix('{md.sys.color.on-primary-container}', '{md.sys.color.on-primary}', clamp(active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0, 0, 1))}
      index={
        icon1 === 'bot'
          ? 1
          : icon1 === 'folder'
            ? 2
            : icon1 === 'send'
              ? 3
              : icon1 === 'server'
                ? 4
                : icon1 === 'terminal'
                  ? 5
                  : icon1 === 'thumbs-up'
                    ? 6
                    : icon1 === 'thumbs-down'
                      ? 7
                      : icon1 === 'x'
                        ? 8
                        : icon1 === 'check'
                          ? 9
                          : icon1 === 'plus'
                            ? 10
                            : icon1 === 'minus'
                              ? 11
                              : icon1 === 'search'
                                ? 12
                                : icon1 === 'settings'
                                  ? 13
                                  : icon1 === 'house'
                                    ? 14
                                    : icon1 === 'menu'
                                      ? 15
                                      : icon1 === 'chevron-down'
                                        ? 16
                                        : icon1 === 'chevron-up'
                                          ? 17
                                          : icon1 === 'chevron-left'
                                            ? 18
                                            : icon1 === 'chevron-right'
                                              ? 19
                                              : icon1 === 'arrow-left'
                                                ? 20
                                                : icon1 === 'arrow-right'
                                                  ? 21
                                                  : icon1 === 'arrow-up'
                                                    ? 22
                                                    : icon1 === 'arrow-down'
                                                      ? 23
                                                      : icon1 === 'star'
                                                        ? 24
                                                        : icon1 === 'heart'
                                                          ? 25
                                                          : icon1 === 'share'
                                                            ? 26
                                                            : icon1 === 'share-2'
                                                              ? 27
                                                              : icon1 === 'bell'
                                                                ? 28
                                                                : icon1 === 'mail'
                                                                  ? 29
                                                                  : icon1 === 'message-circle'
                                                                    ? 30
                                                                    : icon1 === 'message-square'
                                                                      ? 31
                                                                      : icon1 === 'user'
                                                                        ? 32
                                                                        : icon1 === 'users'
                                                                          ? 33
                                                                          : icon1 === 'camera'
                                                                            ? 34
                                                                            : icon1 === 'image'
                                                                              ? 35
                                                                              : icon1 === 'video'
                                                                                ? 36
                                                                                : icon1 === 'play'
                                                                                  ? 37
                                                                                  : icon1 === 'pause'
                                                                                    ? 38
                                                                                    : icon1 === 'square'
                                                                                      ? 39
                                                                                      : icon1 === 'circle'
                                                                                        ? 40
                                                                                        : icon1 === 'trash-2'
                                                                                          ? 41
                                                                                          : icon1 === 'pencil'
                                                                                            ? 42
                                                                                            : icon1 === 'copy'
                                                                                              ? 43
                                                                                              : icon1 === 'download'
                                                                                                ? 44
                                                                                                : icon1 === 'upload'
                                                                                                  ? 45
                                                                                                  : icon1 === 'link'
                                                                                                    ? 46
                                                                                                    : icon1 === 'external-link'
                                                                                                      ? 47
                                                                                                      : icon1 === 'lock'
                                                                                                        ? 48
                                                                                                        : icon1 === 'lock-open'
                                                                                                          ? 49
                                                                                                          : icon1 === 'eye'
                                                                                                            ? 50
                                                                                                            : icon1 === 'eye-off'
                                                                                                              ? 51
                                                                                                              : icon1 === 'calendar'
                                                                                                                ? 52
                                                                                                                : icon1 === 'clock'
                                                                                                                  ? 53
                                                                                                                  : icon1 === 'map-pin'
                                                                                                                    ? 54
                                                                                                                    : icon1 === 'phone'
                                                                                                                      ? 55
                                                                                                                      : icon1 === 'globe'
                                                                                                                        ? 56
                                                                                                                        : icon1 === 'file'
                                                                                                                          ? 57
                                                                                                                          : icon1 === 'file-text'
                                                                                                                            ? 58
                                                                                                                            : icon1 === 'folder-open'
                                                                                                                              ? 59
                                                                                                                              : icon1 === 'code'
                                                                                                                                ? 60
                                                                                                                                : icon1 === 'git-branch'
                                                                                                                                  ? 61
                                                                                                                                  : icon1 === 'git-pull-request'
                                                                                                                                    ? 62
                                                                                                                                    : icon1 === 'cpu'
                                                                                                                                      ? 63
                                                                                                                                      : icon1 === 'database'
                                                                                                                                        ? 64
                                                                                                                                        : icon1 === 'cloud'
                                                                                                                                          ? 65
                                                                                                                                          : icon1 === 'wifi'
                                                                                                                                            ? 66
                                                                                                                                            : icon1 === 'sun'
                                                                                                                                              ? 67
                                                                                                                                              : icon1 === 'moon'
                                                                                                                                                ? 68
                                                                                                                                                : icon1 ===
                                                                                                                                                    'zap'
                                                                                                                                                  ? 69
                                                                                                                                                  : icon1 ===
                                                                                                                                                      'sparkles'
                                                                                                                                                    ? 70
                                                                                                                                                    : icon1 ===
                                                                                                                                                        'rocket'
                                                                                                                                                      ? 71
                                                                                                                                                      : icon1 ===
                                                                                                                                                          'bookmark'
                                                                                                                                                        ? 72
                                                                                                                                                        : icon1 ===
                                                                                                                                                            'tag'
                                                                                                                                                          ? 73
                                                                                                                                                          : icon1 ===
                                                                                                                                                              'funnel'
                                                                                                                                                            ? 74
                                                                                                                                                            : icon1 ===
                                                                                                                                                                'list'
                                                                                                                                                              ? 75
                                                                                                                                                              : icon1 ===
                                                                                                                                                                  'layout-grid'
                                                                                                                                                                ? 76
                                                                                                                                                                : icon1 ===
                                                                                                                                                                    'ellipsis'
                                                                                                                                                                  ? 77
                                                                                                                                                                  : icon1 ===
                                                                                                                                                                      'ellipsis-vertical'
                                                                                                                                                                    ? 78
                                                                                                                                                                    : icon1 ===
                                                                                                                                                                        'refresh-cw'
                                                                                                                                                                      ? 79
                                                                                                                                                                      : icon1 ===
                                                                                                                                                                          'rotate-ccw'
                                                                                                                                                                        ? 80
                                                                                                                                                                        : icon1 ===
                                                                                                                                                                            'info'
                                                                                                                                                                          ? 81
                                                                                                                                                                          : icon1 ===
                                                                                                                                                                              'circle-alert'
                                                                                                                                                                            ? 82
                                                                                                                                                                            : icon1 ===
                                                                                                                                                                                'circle-help'
                                                                                                                                                                              ? 83
                                                                                                                                                                              : icon1 ===
                                                                                                                                                                                  'circle-check'
                                                                                                                                                                                ? 84
                                                                                                                                                                                : icon1 ===
                                                                                                                                                                                    'circle-x'
                                                                                                                                                                                  ? 85
                                                                                                                                                                                  : icon1 ===
                                                                                                                                                                                      'mic'
                                                                                                                                                                                    ? 86
                                                                                                                                                                                    : icon1 ===
                                                                                                                                                                                        'volume-2'
                                                                                                                                                                                      ? 87
                                                                                                                                                                                      : icon1 ===
                                                                                                                                                                                          'music'
                                                                                                                                                                                        ? 88
                                                                                                                                                                                        : icon1 ===
                                                                                                                                                                                            'headphones'
                                                                                                                                                                                          ? 89
                                                                                                                                                                                          : icon1 ===
                                                                                                                                                                                              'shopping-cart'
                                                                                                                                                                                            ? 90
                                                                                                                                                                                            : icon1 ===
                                                                                                                                                                                                'credit-card'
                                                                                                                                                                                              ? 91
                                                                                                                                                                                              : icon1 ===
                                                                                                                                                                                                  'gift'
                                                                                                                                                                                                ? 92
                                                                                                                                                                                                : icon1 ===
                                                                                                                                                                                                    'trending-up'
                                                                                                                                                                                                  ? 93
                                                                                                                                                                                                  : icon1 ===
                                                                                                                                                                                                      'trending-down'
                                                                                                                                                                                                    ? 94
                                                                                                                                                                                                    : icon1 ===
                                                                                                                                                                                                        'chart-column'
                                                                                                                                                                                                      ? 95
                                                                                                                                                                                                      : icon1 ===
                                                                                                                                                                                                          'chart-line'
                                                                                                                                                                                                        ? 96
                                                                                                                                                                                                        : icon1 ===
                                                                                                                                                                                                            'chart-pie'
                                                                                                                                                                                                          ? 97
                                                                                                                                                                                                          : icon1 ===
                                                                                                                                                                                                              'activity'
                                                                                                                                                                                                            ? 98
                                                                                                                                                                                                            : icon1 ===
                                                                                                                                                                                                                'layers'
                                                                                                                                                                                                              ? 99
                                                                                                                                                                                                              : icon1 ===
                                                                                                                                                                                                                  'palette'
                                                                                                                                                                                                                ? 100
                                                                                                                                                                                                                : icon1 ===
                                                                                                                                                                                                                    'sliders-horizontal'
                                                                                                                                                                                                                  ? 101
                                                                                                                                                                                                                  : icon1 ===
                                                                                                                                                                                                                      'log-in'
                                                                                                                                                                                                                    ? 102
                                                                                                                                                                                                                    : icon1 ===
                                                                                                                                                                                                                        'log-out'
                                                                                                                                                                                                                      ? 103
                                                                                                                                                                                                                      : icon1 ===
                                                                                                                                                                                                                          'wand-sparkles'
                                                                                                                                                                                                                        ? 104
                                                                                                                                                                                                                        : icon1 ===
                                                                                                                                                                                                                            'compass'
                                                                                                                                                                                                                          ? 105
                                                                                                                                                                                                                          : icon1 ===
                                                                                                                                                                                                                              'flask-conical'
                                                                                                                                                                                                                            ? 106
                                                                                                                                                                                                                            : -1
      }
      size={20}
      when={!empty(icon1)}
      x={-width / 2 + 36}
    />
    <Text
      id="row-1-headline"
      align="left"
      color="{md.sys.color.on-surface}"
      lineHeight={1.5}
      size={16}
      text={headline1}
      w={(t) => width - (empty(icon1) ? 16 : 72) - 16}
      x={(t) => -width / 2 + (empty(icon1) ? 16 : 72) + (width - (empty(icon1) ? 16 : 72) - 16) / 2}
      y={(t) => (empty(line1) ? 0 : -10)}
    />
    <Text
      id="row-1-line"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      lineHeight={1.43}
      size={14}
      text={line1}
      w={(t) => width - (empty(icon1) ? 16 : 72) - 16}
      when={!empty(line1)}
      x={(t) => -width / 2 + (empty(icon1) ? 16 : 72) + (width - (empty(icon1) ? 16 : 72) - 16) / 2}
      y={12}
    />
  </Group>
);
