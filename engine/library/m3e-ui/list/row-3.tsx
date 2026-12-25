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
  icon3: { type: 'string', default: 'flask-conical', group: 'Row 3' },
  headline3: { type: 'string', default: '测试工程师', group: 'Row 3', translate: true },
  line3: { type: 'string', default: '跑完 128 个用例', group: 'Row 3', translate: true },
  headline4: { type: 'string', default: '', group: 'Row 4', translate: true },
  active: { type: 'number', default: -1, min: -1, group: 'State' },
  width: { type: 'number', default: 320, min: 0, group: 'Look' },
  segmented: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <Rect
      id="row-3-plate"
      fill={segmented > 0.5 ? '{md.sys.color.surface-container}' : '{md.sys.color.surface}'}
      h={72}
      radius={(t) =>
        segmented > 0.5
          ? mix(
              (empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) === 3 ? 20 : 4,
              28,
              active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0,
            )
          : 0
      }
      w={width}
    />
    <Rect
      id="row-3-on"
      fill="{md.sys.color.secondary-container}"
      h={72}
      opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0, 0, 1)}
      radius={(t) =>
        segmented > 0.5
          ? mix(
              (empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) === 3 ? 20 : 4,
              28,
              active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0,
            )
          : 0
      }
      w={width}
    />
    <Rect
      id="row-3-tile"
      fill="{md.sys.color.primary-container}"
      h={40}
      radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0)}
      w={40}
      when={!empty(icon3)}
      x={-width / 2 + 36}
    />
    <Rect
      id="row-3-tile-on"
      fill="{md.sys.color.primary}"
      h={40}
      opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0, 0, 1)}
      radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0)}
      w={40}
      when={!empty(icon3)}
      x={-width / 2 + 36}
    />
    <Icon
      id="row-3-icon"
      color={(t) => mix('{md.sys.color.on-primary-container}', '{md.sys.color.on-primary}', clamp(active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0, 0, 1))}
      index={
        icon3 === 'bot'
          ? 1
          : icon3 === 'folder'
            ? 2
            : icon3 === 'send'
              ? 3
              : icon3 === 'server'
                ? 4
                : icon3 === 'terminal'
                  ? 5
                  : icon3 === 'thumbs-up'
                    ? 6
                    : icon3 === 'thumbs-down'
                      ? 7
                      : icon3 === 'x'
                        ? 8
                        : icon3 === 'check'
                          ? 9
                          : icon3 === 'plus'
                            ? 10
                            : icon3 === 'minus'
                              ? 11
                              : icon3 === 'search'
                                ? 12
                                : icon3 === 'settings'
                                  ? 13
                                  : icon3 === 'house'
                                    ? 14
                                    : icon3 === 'menu'
                                      ? 15
                                      : icon3 === 'chevron-down'
                                        ? 16
                                        : icon3 === 'chevron-up'
                                          ? 17
                                          : icon3 === 'chevron-left'
                                            ? 18
                                            : icon3 === 'chevron-right'
                                              ? 19
                                              : icon3 === 'arrow-left'
                                                ? 20
                                                : icon3 === 'arrow-right'
                                                  ? 21
                                                  : icon3 === 'arrow-up'
                                                    ? 22
                                                    : icon3 === 'arrow-down'
                                                      ? 23
                                                      : icon3 === 'star'
                                                        ? 24
                                                        : icon3 === 'heart'
                                                          ? 25
                                                          : icon3 === 'share'
                                                            ? 26
                                                            : icon3 === 'share-2'
                                                              ? 27
                                                              : icon3 === 'bell'
                                                                ? 28
                                                                : icon3 === 'mail'
                                                                  ? 29
                                                                  : icon3 === 'message-circle'
                                                                    ? 30
                                                                    : icon3 === 'message-square'
                                                                      ? 31
                                                                      : icon3 === 'user'
                                                                        ? 32
                                                                        : icon3 === 'users'
                                                                          ? 33
                                                                          : icon3 === 'camera'
                                                                            ? 34
                                                                            : icon3 === 'image'
                                                                              ? 35
                                                                              : icon3 === 'video'
                                                                                ? 36
                                                                                : icon3 === 'play'
                                                                                  ? 37
                                                                                  : icon3 === 'pause'
                                                                                    ? 38
                                                                                    : icon3 === 'square'
                                                                                      ? 39
                                                                                      : icon3 === 'circle'
                                                                                        ? 40
                                                                                        : icon3 === 'trash-2'
                                                                                          ? 41
                                                                                          : icon3 === 'pencil'
                                                                                            ? 42
                                                                                            : icon3 === 'copy'
                                                                                              ? 43
                                                                                              : icon3 === 'download'
                                                                                                ? 44
                                                                                                : icon3 === 'upload'
                                                                                                  ? 45
                                                                                                  : icon3 === 'link'
                                                                                                    ? 46
                                                                                                    : icon3 === 'external-link'
                                                                                                      ? 47
                                                                                                      : icon3 === 'lock'
                                                                                                        ? 48
                                                                                                        : icon3 === 'lock-open'
                                                                                                          ? 49
                                                                                                          : icon3 === 'eye'
                                                                                                            ? 50
                                                                                                            : icon3 === 'eye-off'
                                                                                                              ? 51
                                                                                                              : icon3 === 'calendar'
                                                                                                                ? 52
                                                                                                                : icon3 === 'clock'
                                                                                                                  ? 53
                                                                                                                  : icon3 === 'map-pin'
                                                                                                                    ? 54
                                                                                                                    : icon3 === 'phone'
                                                                                                                      ? 55
                                                                                                                      : icon3 === 'globe'
                                                                                                                        ? 56
                                                                                                                        : icon3 === 'file'
                                                                                                                          ? 57
                                                                                                                          : icon3 === 'file-text'
                                                                                                                            ? 58
                                                                                                                            : icon3 === 'folder-open'
                                                                                                                              ? 59
                                                                                                                              : icon3 === 'code'
                                                                                                                                ? 60
                                                                                                                                : icon3 === 'git-branch'
                                                                                                                                  ? 61
                                                                                                                                  : icon3 === 'git-pull-request'
                                                                                                                                    ? 62
                                                                                                                                    : icon3 === 'cpu'
                                                                                                                                      ? 63
                                                                                                                                      : icon3 === 'database'
                                                                                                                                        ? 64
                                                                                                                                        : icon3 === 'cloud'
                                                                                                                                          ? 65
                                                                                                                                          : icon3 === 'wifi'
                                                                                                                                            ? 66
                                                                                                                                            : icon3 === 'sun'
                                                                                                                                              ? 67
                                                                                                                                              : icon3 === 'moon'
                                                                                                                                                ? 68
                                                                                                                                                : icon3 ===
                                                                                                                                                    'zap'
                                                                                                                                                  ? 69
                                                                                                                                                  : icon3 ===
                                                                                                                                                      'sparkles'
                                                                                                                                                    ? 70
                                                                                                                                                    : icon3 ===
                                                                                                                                                        'rocket'
                                                                                                                                                      ? 71
                                                                                                                                                      : icon3 ===
                                                                                                                                                          'bookmark'
                                                                                                                                                        ? 72
                                                                                                                                                        : icon3 ===
                                                                                                                                                            'tag'
                                                                                                                                                          ? 73
                                                                                                                                                          : icon3 ===
                                                                                                                                                              'funnel'
                                                                                                                                                            ? 74
                                                                                                                                                            : icon3 ===
                                                                                                                                                                'list'
                                                                                                                                                              ? 75
                                                                                                                                                              : icon3 ===
                                                                                                                                                                  'layout-grid'
                                                                                                                                                                ? 76
                                                                                                                                                                : icon3 ===
                                                                                                                                                                    'ellipsis'
                                                                                                                                                                  ? 77
                                                                                                                                                                  : icon3 ===
                                                                                                                                                                      'ellipsis-vertical'
                                                                                                                                                                    ? 78
                                                                                                                                                                    : icon3 ===
                                                                                                                                                                        'refresh-cw'
                                                                                                                                                                      ? 79
                                                                                                                                                                      : icon3 ===
                                                                                                                                                                          'rotate-ccw'
                                                                                                                                                                        ? 80
                                                                                                                                                                        : icon3 ===
                                                                                                                                                                            'info'
                                                                                                                                                                          ? 81
                                                                                                                                                                          : icon3 ===
                                                                                                                                                                              'circle-alert'
                                                                                                                                                                            ? 82
                                                                                                                                                                            : icon3 ===
                                                                                                                                                                                'circle-help'
                                                                                                                                                                              ? 83
                                                                                                                                                                              : icon3 ===
                                                                                                                                                                                  'circle-check'
                                                                                                                                                                                ? 84
                                                                                                                                                                                : icon3 ===
                                                                                                                                                                                    'circle-x'
                                                                                                                                                                                  ? 85
                                                                                                                                                                                  : icon3 ===
                                                                                                                                                                                      'mic'
                                                                                                                                                                                    ? 86
                                                                                                                                                                                    : icon3 ===
                                                                                                                                                                                        'volume-2'
                                                                                                                                                                                      ? 87
                                                                                                                                                                                      : icon3 ===
                                                                                                                                                                                          'music'
                                                                                                                                                                                        ? 88
                                                                                                                                                                                        : icon3 ===
                                                                                                                                                                                            'headphones'
                                                                                                                                                                                          ? 89
                                                                                                                                                                                          : icon3 ===
                                                                                                                                                                                              'shopping-cart'
                                                                                                                                                                                            ? 90
                                                                                                                                                                                            : icon3 ===
                                                                                                                                                                                                'credit-card'
                                                                                                                                                                                              ? 91
                                                                                                                                                                                              : icon3 ===
                                                                                                                                                                                                  'gift'
                                                                                                                                                                                                ? 92
                                                                                                                                                                                                : icon3 ===
                                                                                                                                                                                                    'trending-up'
                                                                                                                                                                                                  ? 93
                                                                                                                                                                                                  : icon3 ===
                                                                                                                                                                                                      'trending-down'
                                                                                                                                                                                                    ? 94
                                                                                                                                                                                                    : icon3 ===
                                                                                                                                                                                                        'chart-column'
                                                                                                                                                                                                      ? 95
                                                                                                                                                                                                      : icon3 ===
                                                                                                                                                                                                          'chart-line'
                                                                                                                                                                                                        ? 96
                                                                                                                                                                                                        : icon3 ===
                                                                                                                                                                                                            'chart-pie'
                                                                                                                                                                                                          ? 97
                                                                                                                                                                                                          : icon3 ===
                                                                                                                                                                                                              'activity'
                                                                                                                                                                                                            ? 98
                                                                                                                                                                                                            : icon3 ===
                                                                                                                                                                                                                'layers'
                                                                                                                                                                                                              ? 99
                                                                                                                                                                                                              : icon3 ===
                                                                                                                                                                                                                  'palette'
                                                                                                                                                                                                                ? 100
                                                                                                                                                                                                                : icon3 ===
                                                                                                                                                                                                                    'sliders-horizontal'
                                                                                                                                                                                                                  ? 101
                                                                                                                                                                                                                  : icon3 ===
                                                                                                                                                                                                                      'log-in'
                                                                                                                                                                                                                    ? 102
                                                                                                                                                                                                                    : icon3 ===
                                                                                                                                                                                                                        'log-out'
                                                                                                                                                                                                                      ? 103
                                                                                                                                                                                                                      : icon3 ===
                                                                                                                                                                                                                          'wand-sparkles'
                                                                                                                                                                                                                        ? 104
                                                                                                                                                                                                                        : icon3 ===
                                                                                                                                                                                                                            'compass'
                                                                                                                                                                                                                          ? 105
                                                                                                                                                                                                                          : icon3 ===
                                                                                                                                                                                                                              'flask-conical'
                                                                                                                                                                                                                            ? 106
                                                                                                                                                                                                                            : -1
      }
      size={20}
      when={!empty(icon3)}
      x={-width / 2 + 36}
    />
    <Text
      id="row-3-headline"
      align="left"
      color="{md.sys.color.on-surface}"
      lineHeight={1.5}
      size={16}
      text={headline3}
      w={(t) => width - (empty(icon3) ? 16 : 72) - 16}
      x={(t) => -width / 2 + (empty(icon3) ? 16 : 72) + (width - (empty(icon3) ? 16 : 72) - 16) / 2}
      y={(t) => (empty(line3) ? 0 : -10)}
    />
    <Text
      id="row-3-line"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      lineHeight={1.43}
      size={14}
      text={line3}
      w={(t) => width - (empty(icon3) ? 16 : 72) - 16}
      when={!empty(line3)}
      x={(t) => -width / 2 + (empty(icon3) ? 16 : 72) + (width - (empty(icon3) ? 16 : 72) - 16) / 2}
      y={12}
    />
  </Group>
);
