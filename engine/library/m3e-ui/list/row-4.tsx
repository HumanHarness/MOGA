// <list> (packages/m3e/m3e-list), written by generate/m3e-ui.ts: M3 Expressive's segmented list, up to 4 rows. Each
// row has an icon (a Lucide name), a headline and a supporting line (the stage's "icon|headline|supporting" row, as
// `icon1`, `headline1`, `line1` …; a row with no headline is left out); a selected row rounds its corners fully and
// turns secondary-container, its icon tile turning primary. `active` is the selected row from 0 (keyframe it to move
// the selection; between two rows both are half selected); below 0 the second row is selected at 1 s on the layer's
// own clock.
import Icon from '../icon.tsx';

export const params = {
  headline1: { type: 'string', default: '托布', group: 'Row 1', translate: true },
  headline2: { type: 'string', default: '架构师', group: 'Row 2', translate: true },
  headline3: { type: 'string', default: '测试工程师', group: 'Row 3', translate: true },
  icon4: { type: 'string', default: '', group: 'Row 4' },
  headline4: { type: 'string', default: '', group: 'Row 4', translate: true },
  line4: { type: 'string', default: '', group: 'Row 4', translate: true },
  active: { type: 'number', default: -1, min: -1, group: 'State' },
  width: { type: 'number', default: 320, min: 0, group: 'Look' },
  segmented: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <Rect
      id="row-4-plate"
      fill={segmented > 0.5 ? '{md.sys.color.surface-container}' : '{md.sys.color.surface}'}
      h={72}
      radius={(t) =>
        segmented > 0.5
          ? mix(
              (empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) === 4 ? 20 : 4,
              28,
              active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0,
            )
          : 0
      }
      w={width}
    />
    <Rect
      id="row-4-on"
      fill="{md.sys.color.secondary-container}"
      h={72}
      opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0, 0, 1)}
      radius={(t) =>
        segmented > 0.5
          ? mix(
              (empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) === 4 ? 20 : 4,
              28,
              active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0,
            )
          : 0
      }
      w={width}
    />
    <Rect
      id="row-4-tile"
      fill="{md.sys.color.primary-container}"
      h={40}
      radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0)}
      w={40}
      when={!empty(icon4)}
      x={-width / 2 + 36}
    />
    <Rect
      id="row-4-tile-on"
      fill="{md.sys.color.primary}"
      h={40}
      opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0, 0, 1)}
      radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0)}
      w={40}
      when={!empty(icon4)}
      x={-width / 2 + 36}
    />
    <Icon
      id="row-4-icon"
      color={(t) => mix('{md.sys.color.on-primary-container}', '{md.sys.color.on-primary}', clamp(active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0, 0, 1))}
      index={
        icon4 === 'bot'
          ? 1
          : icon4 === 'folder'
            ? 2
            : icon4 === 'send'
              ? 3
              : icon4 === 'server'
                ? 4
                : icon4 === 'terminal'
                  ? 5
                  : icon4 === 'thumbs-up'
                    ? 6
                    : icon4 === 'thumbs-down'
                      ? 7
                      : icon4 === 'x'
                        ? 8
                        : icon4 === 'check'
                          ? 9
                          : icon4 === 'plus'
                            ? 10
                            : icon4 === 'minus'
                              ? 11
                              : icon4 === 'search'
                                ? 12
                                : icon4 === 'settings'
                                  ? 13
                                  : icon4 === 'house'
                                    ? 14
                                    : icon4 === 'menu'
                                      ? 15
                                      : icon4 === 'chevron-down'
                                        ? 16
                                        : icon4 === 'chevron-up'
                                          ? 17
                                          : icon4 === 'chevron-left'
                                            ? 18
                                            : icon4 === 'chevron-right'
                                              ? 19
                                              : icon4 === 'arrow-left'
                                                ? 20
                                                : icon4 === 'arrow-right'
                                                  ? 21
                                                  : icon4 === 'arrow-up'
                                                    ? 22
                                                    : icon4 === 'arrow-down'
                                                      ? 23
                                                      : icon4 === 'star'
                                                        ? 24
                                                        : icon4 === 'heart'
                                                          ? 25
                                                          : icon4 === 'share'
                                                            ? 26
                                                            : icon4 === 'share-2'
                                                              ? 27
                                                              : icon4 === 'bell'
                                                                ? 28
                                                                : icon4 === 'mail'
                                                                  ? 29
                                                                  : icon4 === 'message-circle'
                                                                    ? 30
                                                                    : icon4 === 'message-square'
                                                                      ? 31
                                                                      : icon4 === 'user'
                                                                        ? 32
                                                                        : icon4 === 'users'
                                                                          ? 33
                                                                          : icon4 === 'camera'
                                                                            ? 34
                                                                            : icon4 === 'image'
                                                                              ? 35
                                                                              : icon4 === 'video'
                                                                                ? 36
                                                                                : icon4 === 'play'
                                                                                  ? 37
                                                                                  : icon4 === 'pause'
                                                                                    ? 38
                                                                                    : icon4 === 'square'
                                                                                      ? 39
                                                                                      : icon4 === 'circle'
                                                                                        ? 40
                                                                                        : icon4 === 'trash-2'
                                                                                          ? 41
                                                                                          : icon4 === 'pencil'
                                                                                            ? 42
                                                                                            : icon4 === 'copy'
                                                                                              ? 43
                                                                                              : icon4 === 'download'
                                                                                                ? 44
                                                                                                : icon4 === 'upload'
                                                                                                  ? 45
                                                                                                  : icon4 === 'link'
                                                                                                    ? 46
                                                                                                    : icon4 === 'external-link'
                                                                                                      ? 47
                                                                                                      : icon4 === 'lock'
                                                                                                        ? 48
                                                                                                        : icon4 === 'lock-open'
                                                                                                          ? 49
                                                                                                          : icon4 === 'eye'
                                                                                                            ? 50
                                                                                                            : icon4 === 'eye-off'
                                                                                                              ? 51
                                                                                                              : icon4 === 'calendar'
                                                                                                                ? 52
                                                                                                                : icon4 === 'clock'
                                                                                                                  ? 53
                                                                                                                  : icon4 === 'map-pin'
                                                                                                                    ? 54
                                                                                                                    : icon4 === 'phone'
                                                                                                                      ? 55
                                                                                                                      : icon4 === 'globe'
                                                                                                                        ? 56
                                                                                                                        : icon4 === 'file'
                                                                                                                          ? 57
                                                                                                                          : icon4 === 'file-text'
                                                                                                                            ? 58
                                                                                                                            : icon4 === 'folder-open'
                                                                                                                              ? 59
                                                                                                                              : icon4 === 'code'
                                                                                                                                ? 60
                                                                                                                                : icon4 === 'git-branch'
                                                                                                                                  ? 61
                                                                                                                                  : icon4 === 'git-pull-request'
                                                                                                                                    ? 62
                                                                                                                                    : icon4 === 'cpu'
                                                                                                                                      ? 63
                                                                                                                                      : icon4 === 'database'
                                                                                                                                        ? 64
                                                                                                                                        : icon4 === 'cloud'
                                                                                                                                          ? 65
                                                                                                                                          : icon4 === 'wifi'
                                                                                                                                            ? 66
                                                                                                                                            : icon4 === 'sun'
                                                                                                                                              ? 67
                                                                                                                                              : icon4 === 'moon'
                                                                                                                                                ? 68
                                                                                                                                                : icon4 ===
                                                                                                                                                    'zap'
                                                                                                                                                  ? 69
                                                                                                                                                  : icon4 ===
                                                                                                                                                      'sparkles'
                                                                                                                                                    ? 70
                                                                                                                                                    : icon4 ===
                                                                                                                                                        'rocket'
                                                                                                                                                      ? 71
                                                                                                                                                      : icon4 ===
                                                                                                                                                          'bookmark'
                                                                                                                                                        ? 72
                                                                                                                                                        : icon4 ===
                                                                                                                                                            'tag'
                                                                                                                                                          ? 73
                                                                                                                                                          : icon4 ===
                                                                                                                                                              'funnel'
                                                                                                                                                            ? 74
                                                                                                                                                            : icon4 ===
                                                                                                                                                                'list'
                                                                                                                                                              ? 75
                                                                                                                                                              : icon4 ===
                                                                                                                                                                  'layout-grid'
                                                                                                                                                                ? 76
                                                                                                                                                                : icon4 ===
                                                                                                                                                                    'ellipsis'
                                                                                                                                                                  ? 77
                                                                                                                                                                  : icon4 ===
                                                                                                                                                                      'ellipsis-vertical'
                                                                                                                                                                    ? 78
                                                                                                                                                                    : icon4 ===
                                                                                                                                                                        'refresh-cw'
                                                                                                                                                                      ? 79
                                                                                                                                                                      : icon4 ===
                                                                                                                                                                          'rotate-ccw'
                                                                                                                                                                        ? 80
                                                                                                                                                                        : icon4 ===
                                                                                                                                                                            'info'
                                                                                                                                                                          ? 81
                                                                                                                                                                          : icon4 ===
                                                                                                                                                                              'circle-alert'
                                                                                                                                                                            ? 82
                                                                                                                                                                            : icon4 ===
                                                                                                                                                                                'circle-help'
                                                                                                                                                                              ? 83
                                                                                                                                                                              : icon4 ===
                                                                                                                                                                                  'circle-check'
                                                                                                                                                                                ? 84
                                                                                                                                                                                : icon4 ===
                                                                                                                                                                                    'circle-x'
                                                                                                                                                                                  ? 85
                                                                                                                                                                                  : icon4 ===
                                                                                                                                                                                      'mic'
                                                                                                                                                                                    ? 86
                                                                                                                                                                                    : icon4 ===
                                                                                                                                                                                        'volume-2'
                                                                                                                                                                                      ? 87
                                                                                                                                                                                      : icon4 ===
                                                                                                                                                                                          'music'
                                                                                                                                                                                        ? 88
                                                                                                                                                                                        : icon4 ===
                                                                                                                                                                                            'headphones'
                                                                                                                                                                                          ? 89
                                                                                                                                                                                          : icon4 ===
                                                                                                                                                                                              'shopping-cart'
                                                                                                                                                                                            ? 90
                                                                                                                                                                                            : icon4 ===
                                                                                                                                                                                                'credit-card'
                                                                                                                                                                                              ? 91
                                                                                                                                                                                              : icon4 ===
                                                                                                                                                                                                  'gift'
                                                                                                                                                                                                ? 92
                                                                                                                                                                                                : icon4 ===
                                                                                                                                                                                                    'trending-up'
                                                                                                                                                                                                  ? 93
                                                                                                                                                                                                  : icon4 ===
                                                                                                                                                                                                      'trending-down'
                                                                                                                                                                                                    ? 94
                                                                                                                                                                                                    : icon4 ===
                                                                                                                                                                                                        'chart-column'
                                                                                                                                                                                                      ? 95
                                                                                                                                                                                                      : icon4 ===
                                                                                                                                                                                                          'chart-line'
                                                                                                                                                                                                        ? 96
                                                                                                                                                                                                        : icon4 ===
                                                                                                                                                                                                            'chart-pie'
                                                                                                                                                                                                          ? 97
                                                                                                                                                                                                          : icon4 ===
                                                                                                                                                                                                              'activity'
                                                                                                                                                                                                            ? 98
                                                                                                                                                                                                            : icon4 ===
                                                                                                                                                                                                                'layers'
                                                                                                                                                                                                              ? 99
                                                                                                                                                                                                              : icon4 ===
                                                                                                                                                                                                                  'palette'
                                                                                                                                                                                                                ? 100
                                                                                                                                                                                                                : icon4 ===
                                                                                                                                                                                                                    'sliders-horizontal'
                                                                                                                                                                                                                  ? 101
                                                                                                                                                                                                                  : icon4 ===
                                                                                                                                                                                                                      'log-in'
                                                                                                                                                                                                                    ? 102
                                                                                                                                                                                                                    : icon4 ===
                                                                                                                                                                                                                        'log-out'
                                                                                                                                                                                                                      ? 103
                                                                                                                                                                                                                      : icon4 ===
                                                                                                                                                                                                                          'wand-sparkles'
                                                                                                                                                                                                                        ? 104
                                                                                                                                                                                                                        : icon4 ===
                                                                                                                                                                                                                            'compass'
                                                                                                                                                                                                                          ? 105
                                                                                                                                                                                                                          : icon4 ===
                                                                                                                                                                                                                              'flask-conical'
                                                                                                                                                                                                                            ? 106
                                                                                                                                                                                                                            : -1
      }
      size={20}
      when={!empty(icon4)}
      x={-width / 2 + 36}
    />
    <Text
      id="row-4-headline"
      align="left"
      color="{md.sys.color.on-surface}"
      lineHeight={1.5}
      size={16}
      text={headline4}
      w={(t) => width - (empty(icon4) ? 16 : 72) - 16}
      x={(t) => -width / 2 + (empty(icon4) ? 16 : 72) + (width - (empty(icon4) ? 16 : 72) - 16) / 2}
      y={(t) => (empty(line4) ? 0 : -10)}
    />
    <Text
      id="row-4-line"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      lineHeight={1.43}
      size={14}
      text={line4}
      w={(t) => width - (empty(icon4) ? 16 : 72) - 16}
      when={!empty(line4)}
      x={(t) => -width / 2 + (empty(icon4) ? 16 : 72) + (width - (empty(icon4) ? 16 : 72) - 16) / 2}
      y={12}
    />
  </Group>
);
