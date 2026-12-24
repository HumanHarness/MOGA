// <list> (packages/m3e/m3e-list), written by generate/m3e-ui.ts: M3 Expressive's segmented list, up to 4 rows. Each
// row has an icon (a Lucide name), a headline and a supporting line (the stage's "icon|headline|supporting" row, as
// `icon1`, `headline1`, `line1` …; a row with no headline is left out); a selected row rounds its corners fully and
// turns secondary-container, its icon tile turning primary. `active` is the selected row from 0 (keyframe it to move
// the selection; between two rows both are half selected); below 0 the second row is selected at 1 s on the layer's
// own clock.
import Icon from '../icon.tsx';

export const params = {
  headline1: { type: 'string', default: '托布', group: 'Row 1', translate: true },
  icon2: { type: 'string', default: 'compass', group: 'Row 2' },
  headline2: { type: 'string', default: '架构师', group: 'Row 2', translate: true },
  line2: { type: 'string', default: '正在评审 PR', group: 'Row 2', translate: true },
  headline3: { type: 'string', default: '测试工程师', group: 'Row 3', translate: true },
  headline4: { type: 'string', default: '', group: 'Row 4', translate: true },
  active: { type: 'number', default: -1, min: -1, group: 'State' },
  width: { type: 'number', default: 320, min: 0, group: 'Look' },
  segmented: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <Rect
      id="row-2-plate"
      fill={segmented > 0.5 ? '{md.sys.color.surface-container}' : '{md.sys.color.surface}'}
      h={72}
      radius={(t) =>
        segmented > 0.5
          ? mix(
              (empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) === 2 ? 20 : 4,
              28,
              active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1),
            )
          : 0
      }
      w={width}
    />
    <Rect
      id="row-2-on"
      fill="{md.sys.color.secondary-container}"
      h={72}
      opacity={(t) =>
        clamp(active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1), 0, 1)
      }
      radius={(t) =>
        segmented > 0.5
          ? mix(
              (empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) === 2 ? 20 : 4,
              28,
              active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1),
            )
          : 0
      }
      w={width}
    />
    <Rect
      id="row-2-tile"
      fill="{md.sys.color.primary-container}"
      h={40}
      radius={(t) =>
        mix(20, 12, active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1))
      }
      w={40}
      when={!empty(icon2)}
      x={-width / 2 + 36}
    />
    <Rect
      id="row-2-tile-on"
      fill="{md.sys.color.primary}"
      h={40}
      opacity={(t) =>
        clamp(active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1), 0, 1)
      }
      radius={(t) =>
        mix(20, 12, active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1))
      }
      w={40}
      when={!empty(icon2)}
      x={-width / 2 + 36}
    />
    <Icon
      id="row-2-icon"
      color={(t) =>
        mix(
          '{md.sys.color.on-primary-container}',
          '{md.sys.color.on-primary}',
          clamp(active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1), 0, 1),
        )
      }
      index={
        icon2 === 'bot'
          ? 1
          : icon2 === 'folder'
            ? 2
            : icon2 === 'send'
              ? 3
              : icon2 === 'server'
                ? 4
                : icon2 === 'terminal'
                  ? 5
                  : icon2 === 'thumbs-up'
                    ? 6
                    : icon2 === 'thumbs-down'
                      ? 7
                      : icon2 === 'x'
                        ? 8
                        : icon2 === 'check'
                          ? 9
                          : icon2 === 'plus'
                            ? 10
                            : icon2 === 'minus'
                              ? 11
                              : icon2 === 'search'
                                ? 12
                                : icon2 === 'settings'
                                  ? 13
                                  : icon2 === 'house'
                                    ? 14
                                    : icon2 === 'menu'
                                      ? 15
                                      : icon2 === 'chevron-down'
                                        ? 16
                                        : icon2 === 'chevron-up'
                                          ? 17
                                          : icon2 === 'chevron-left'
                                            ? 18
                                            : icon2 === 'chevron-right'
                                              ? 19
                                              : icon2 === 'arrow-left'
                                                ? 20
                                                : icon2 === 'arrow-right'
                                                  ? 21
                                                  : icon2 === 'arrow-up'
                                                    ? 22
                                                    : icon2 === 'arrow-down'
                                                      ? 23
                                                      : icon2 === 'star'
                                                        ? 24
                                                        : icon2 === 'heart'
                                                          ? 25
                                                          : icon2 === 'share'
                                                            ? 26
                                                            : icon2 === 'share-2'
                                                              ? 27
                                                              : icon2 === 'bell'
                                                                ? 28
                                                                : icon2 === 'mail'
                                                                  ? 29
                                                                  : icon2 === 'message-circle'
                                                                    ? 30
                                                                    : icon2 === 'message-square'
                                                                      ? 31
                                                                      : icon2 === 'user'
                                                                        ? 32
                                                                        : icon2 === 'users'
                                                                          ? 33
                                                                          : icon2 === 'camera'
                                                                            ? 34
                                                                            : icon2 === 'image'
                                                                              ? 35
                                                                              : icon2 === 'video'
                                                                                ? 36
                                                                                : icon2 === 'play'
                                                                                  ? 37
                                                                                  : icon2 === 'pause'
                                                                                    ? 38
                                                                                    : icon2 === 'square'
                                                                                      ? 39
                                                                                      : icon2 === 'circle'
                                                                                        ? 40
                                                                                        : icon2 === 'trash-2'
                                                                                          ? 41
                                                                                          : icon2 === 'pencil'
                                                                                            ? 42
                                                                                            : icon2 === 'copy'
                                                                                              ? 43
                                                                                              : icon2 === 'download'
                                                                                                ? 44
                                                                                                : icon2 === 'upload'
                                                                                                  ? 45
                                                                                                  : icon2 === 'link'
                                                                                                    ? 46
                                                                                                    : icon2 === 'external-link'
                                                                                                      ? 47
                                                                                                      : icon2 === 'lock'
                                                                                                        ? 48
                                                                                                        : icon2 === 'lock-open'
                                                                                                          ? 49
                                                                                                          : icon2 === 'eye'
                                                                                                            ? 50
                                                                                                            : icon2 === 'eye-off'
                                                                                                              ? 51
                                                                                                              : icon2 === 'calendar'
                                                                                                                ? 52
                                                                                                                : icon2 === 'clock'
                                                                                                                  ? 53
                                                                                                                  : icon2 === 'map-pin'
                                                                                                                    ? 54
                                                                                                                    : icon2 === 'phone'
                                                                                                                      ? 55
                                                                                                                      : icon2 === 'globe'
                                                                                                                        ? 56
                                                                                                                        : icon2 === 'file'
                                                                                                                          ? 57
                                                                                                                          : icon2 === 'file-text'
                                                                                                                            ? 58
                                                                                                                            : icon2 === 'folder-open'
                                                                                                                              ? 59
                                                                                                                              : icon2 === 'code'
                                                                                                                                ? 60
                                                                                                                                : icon2 === 'git-branch'
                                                                                                                                  ? 61
                                                                                                                                  : icon2 === 'git-pull-request'
                                                                                                                                    ? 62
                                                                                                                                    : icon2 === 'cpu'
                                                                                                                                      ? 63
                                                                                                                                      : icon2 === 'database'
                                                                                                                                        ? 64
                                                                                                                                        : icon2 === 'cloud'
                                                                                                                                          ? 65
                                                                                                                                          : icon2 === 'wifi'
                                                                                                                                            ? 66
                                                                                                                                            : icon2 === 'sun'
                                                                                                                                              ? 67
                                                                                                                                              : icon2 === 'moon'
                                                                                                                                                ? 68
                                                                                                                                                : icon2 ===
                                                                                                                                                    'zap'
                                                                                                                                                  ? 69
                                                                                                                                                  : icon2 ===
                                                                                                                                                      'sparkles'
                                                                                                                                                    ? 70
                                                                                                                                                    : icon2 ===
                                                                                                                                                        'rocket'
                                                                                                                                                      ? 71
                                                                                                                                                      : icon2 ===
                                                                                                                                                          'bookmark'
                                                                                                                                                        ? 72
                                                                                                                                                        : icon2 ===
                                                                                                                                                            'tag'
                                                                                                                                                          ? 73
                                                                                                                                                          : icon2 ===
                                                                                                                                                              'funnel'
                                                                                                                                                            ? 74
                                                                                                                                                            : icon2 ===
                                                                                                                                                                'list'
                                                                                                                                                              ? 75
                                                                                                                                                              : icon2 ===
                                                                                                                                                                  'layout-grid'
                                                                                                                                                                ? 76
                                                                                                                                                                : icon2 ===
                                                                                                                                                                    'ellipsis'
                                                                                                                                                                  ? 77
                                                                                                                                                                  : icon2 ===
                                                                                                                                                                      'ellipsis-vertical'
                                                                                                                                                                    ? 78
                                                                                                                                                                    : icon2 ===
                                                                                                                                                                        'refresh-cw'
                                                                                                                                                                      ? 79
                                                                                                                                                                      : icon2 ===
                                                                                                                                                                          'rotate-ccw'
                                                                                                                                                                        ? 80
                                                                                                                                                                        : icon2 ===
                                                                                                                                                                            'info'
                                                                                                                                                                          ? 81
                                                                                                                                                                          : icon2 ===
                                                                                                                                                                              'circle-alert'
                                                                                                                                                                            ? 82
                                                                                                                                                                            : icon2 ===
                                                                                                                                                                                'circle-help'
                                                                                                                                                                              ? 83
                                                                                                                                                                              : icon2 ===
                                                                                                                                                                                  'circle-check'
                                                                                                                                                                                ? 84
                                                                                                                                                                                : icon2 ===
                                                                                                                                                                                    'circle-x'
                                                                                                                                                                                  ? 85
                                                                                                                                                                                  : icon2 ===
                                                                                                                                                                                      'mic'
                                                                                                                                                                                    ? 86
                                                                                                                                                                                    : icon2 ===
                                                                                                                                                                                        'volume-2'
                                                                                                                                                                                      ? 87
                                                                                                                                                                                      : icon2 ===
                                                                                                                                                                                          'music'
                                                                                                                                                                                        ? 88
                                                                                                                                                                                        : icon2 ===
                                                                                                                                                                                            'headphones'
                                                                                                                                                                                          ? 89
                                                                                                                                                                                          : icon2 ===
                                                                                                                                                                                              'shopping-cart'
                                                                                                                                                                                            ? 90
                                                                                                                                                                                            : icon2 ===
                                                                                                                                                                                                'credit-card'
                                                                                                                                                                                              ? 91
                                                                                                                                                                                              : icon2 ===
                                                                                                                                                                                                  'gift'
                                                                                                                                                                                                ? 92
                                                                                                                                                                                                : icon2 ===
                                                                                                                                                                                                    'trending-up'
                                                                                                                                                                                                  ? 93
                                                                                                                                                                                                  : icon2 ===
                                                                                                                                                                                                      'trending-down'
                                                                                                                                                                                                    ? 94
                                                                                                                                                                                                    : icon2 ===
                                                                                                                                                                                                        'chart-column'
                                                                                                                                                                                                      ? 95
                                                                                                                                                                                                      : icon2 ===
                                                                                                                                                                                                          'chart-line'
                                                                                                                                                                                                        ? 96
                                                                                                                                                                                                        : icon2 ===
                                                                                                                                                                                                            'chart-pie'
                                                                                                                                                                                                          ? 97
                                                                                                                                                                                                          : icon2 ===
                                                                                                                                                                                                              'activity'
                                                                                                                                                                                                            ? 98
                                                                                                                                                                                                            : icon2 ===
                                                                                                                                                                                                                'layers'
                                                                                                                                                                                                              ? 99
                                                                                                                                                                                                              : icon2 ===
                                                                                                                                                                                                                  'palette'
                                                                                                                                                                                                                ? 100
                                                                                                                                                                                                                : icon2 ===
                                                                                                                                                                                                                    'sliders-horizontal'
                                                                                                                                                                                                                  ? 101
                                                                                                                                                                                                                  : icon2 ===
                                                                                                                                                                                                                      'log-in'
                                                                                                                                                                                                                    ? 102
                                                                                                                                                                                                                    : icon2 ===
                                                                                                                                                                                                                        'log-out'
                                                                                                                                                                                                                      ? 103
                                                                                                                                                                                                                      : icon2 ===
                                                                                                                                                                                                                          'wand-sparkles'
                                                                                                                                                                                                                        ? 104
                                                                                                                                                                                                                        : icon2 ===
                                                                                                                                                                                                                            'compass'
                                                                                                                                                                                                                          ? 105
                                                                                                                                                                                                                          : icon2 ===
                                                                                                                                                                                                                              'flask-conical'
                                                                                                                                                                                                                            ? 106
                                                                                                                                                                                                                            : -1
      }
      size={20}
      when={!empty(icon2)}
      x={-width / 2 + 36}
    />
    <Text
      id="row-2-headline"
      align="left"
      color="{md.sys.color.on-surface}"
      lineHeight={1.5}
      size={16}
      text={headline2}
      w={(t) => width - (empty(icon2) ? 16 : 72) - 16}
      x={(t) => -width / 2 + (empty(icon2) ? 16 : 72) + (width - (empty(icon2) ? 16 : 72) - 16) / 2}
      y={(t) => (empty(line2) ? 0 : -10)}
    />
    <Text
      id="row-2-line"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      lineHeight={1.43}
      size={14}
      text={line2}
      w={(t) => width - (empty(icon2) ? 16 : 72) - 16}
      when={!empty(line2)}
      x={(t) => -width / 2 + (empty(icon2) ? 16 : 72) + (width - (empty(icon2) ? 16 : 72) - 16) / 2}
      y={12}
    />
  </Group>
);
