// <list> (packages/m3e/m3e-list), written by generate/m3e-ui.ts: M3 Expressive's segmented list, up to 4 rows. Each
// row has an icon (a Lucide name), a headline and a supporting line (the stage's "icon|headline|supporting" row, as
// `icon1`, `headline1`, `line1` …; a row with no headline is left out); a selected row rounds its corners fully and
// turns secondary-container, its icon tile turning primary. `active` is the selected row from 0 (keyframe it to move
// the selection; between two rows both are half selected); below 0 the second row is selected at 1 s on the layer's
// own clock.
import Icon from './icon.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  icon1: { type: 'string', default: 'bot', group: 'Row 1' },
  headline1: { type: 'string', default: '托布', group: 'Row 1', translate: true },
  line1: { type: 'string', default: '总管 · 在线', group: 'Row 1', translate: true },
  icon2: { type: 'string', default: 'compass', group: 'Row 2' },
  headline2: { type: 'string', default: '架构师', group: 'Row 2', translate: true },
  line2: { type: 'string', default: '正在评审 PR', group: 'Row 2', translate: true },
  icon3: { type: 'string', default: 'flask-conical', group: 'Row 3' },
  headline3: { type: 'string', default: '测试工程师', group: 'Row 3', translate: true },
  line3: { type: 'string', default: '跑完 128 个用例', group: 'Row 3', translate: true },
  icon4: { type: 'string', default: '', group: 'Row 4' },
  headline4: { type: 'string', default: '', group: 'Row 4', translate: true },
  line4: { type: 'string', default: '', group: 'Row 4', translate: true },
  active: { type: 'number', default: -1, min: -1, group: 'State' },
  width: { type: 'number', default: 320, min: 0, group: 'Look' },
  segmented: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="list" scale={zoom}>
    <Group
      id="row-1"
      when={!empty(headline1)}
      y={(t) =>
        -(
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1)) * 72 +
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) - 1) * (segmented > 0.5 ? 2 : 0)
        ) /
          2 +
        0 * (72 + (segmented > 0.5 ? 2 : 0)) +
        36
      }
    >
      <Rect
        id="row-1-plate"
        w={width}
        h={72}
        radius={(t) => (segmented > 0.5 ? mix(20, 28, active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0) : 0)}
        fill={segmented > 0.5 ? '{md.sys.color.surface-container}' : '{md.sys.color.surface}'}
      />
      <Rect
        id="row-1-on"
        w={width}
        h={72}
        radius={(t) => (segmented > 0.5 ? mix(20, 28, active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0) : 0)}
        fill="{md.sys.color.secondary-container}"
        opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0, 0, 1)}
      />
      <Rect
        id="row-1-tile"
        when={!empty(icon1)}
        x={-width / 2 + 36}
        w={40}
        h={40}
        radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0)}
        fill="{md.sys.color.primary-container}"
      />
      <Rect
        id="row-1-tile-on"
        when={!empty(icon1)}
        x={-width / 2 + 36}
        w={40}
        h={40}
        radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0)}
        fill="{md.sys.color.primary}"
        opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0, 0, 1)}
      />
      <Icon
        id="row-1-icon"
        when={!empty(icon1)}
        x={-width / 2 + 36}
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
                                                                                                                                    : icon1 ===
                                                                                                                                        'git-pull-request'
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
                                                                                                                                                : icon1 ===
                                                                                                                                                    'moon'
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
        color={(t) => mix('{md.sys.color.on-primary-container}', '{md.sys.color.on-primary}', clamp(active >= 0 ? clamp(1 - abs(active - 0), 0, 1) : 0, 0, 1))}
      />
      <Text
        id="row-1-headline"
        text={headline1}
        size={16}
        lineHeight={1.5}
        w={(t) => width - (empty(icon1) ? 16 : 72) - 16}
        align="left"
        x={(t) => -width / 2 + (empty(icon1) ? 16 : 72) + (width - (empty(icon1) ? 16 : 72) - 16) / 2}
        y={(t) => (empty(line1) ? 0 : -10)}
        color="{md.sys.color.on-surface}"
      />
      <Text
        id="row-1-line"
        when={!empty(line1)}
        text={line1}
        size={14}
        lineHeight={1.43}
        w={(t) => width - (empty(icon1) ? 16 : 72) - 16}
        align="left"
        x={(t) => -width / 2 + (empty(icon1) ? 16 : 72) + (width - (empty(icon1) ? 16 : 72) - 16) / 2}
        y={12}
        color="{md.sys.color.on-surface-variant}"
      />
    </Group>
    <Group
      id="row-2"
      when={!empty(headline2)}
      y={(t) =>
        -(
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1)) * 72 +
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) - 1) * (segmented > 0.5 ? 2 : 0)
        ) /
          2 +
        1 * (72 + (segmented > 0.5 ? 2 : 0)) +
        36
      }
    >
      <Rect
        id="row-2-plate"
        w={width}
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
        fill={segmented > 0.5 ? '{md.sys.color.surface-container}' : '{md.sys.color.surface}'}
      />
      <Rect
        id="row-2-on"
        w={width}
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
        fill="{md.sys.color.secondary-container}"
        opacity={(t) =>
          clamp(active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1), 0, 1)
        }
      />
      <Rect
        id="row-2-tile"
        when={!empty(icon2)}
        x={-width / 2 + 36}
        w={40}
        h={40}
        radius={(t) =>
          mix(20, 12, active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1))
        }
        fill="{md.sys.color.primary-container}"
      />
      <Rect
        id="row-2-tile-on"
        when={!empty(icon2)}
        x={-width / 2 + 36}
        w={40}
        h={40}
        radius={(t) =>
          mix(20, 12, active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1))
        }
        fill="{md.sys.color.primary}"
        opacity={(t) =>
          clamp(active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1), 0, 1)
        }
      />
      <Icon
        id="row-2-icon"
        when={!empty(icon2)}
        x={-width / 2 + 36}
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
                                                                                                                                    : icon2 ===
                                                                                                                                        'git-pull-request'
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
                                                                                                                                                : icon2 ===
                                                                                                                                                    'moon'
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
        color={(t) =>
          mix(
            '{md.sys.color.on-primary-container}',
            '{md.sys.color.on-primary}',
            clamp(active >= 0 ? clamp(1 - abs(active - 1), 0, 1) : clamp(ease('{md.sys.motion.spring.expressive.spatial.default}', t - 1), 0, 1.1), 0, 1),
          )
        }
      />
      <Text
        id="row-2-headline"
        text={headline2}
        size={16}
        lineHeight={1.5}
        w={(t) => width - (empty(icon2) ? 16 : 72) - 16}
        align="left"
        x={(t) => -width / 2 + (empty(icon2) ? 16 : 72) + (width - (empty(icon2) ? 16 : 72) - 16) / 2}
        y={(t) => (empty(line2) ? 0 : -10)}
        color="{md.sys.color.on-surface}"
      />
      <Text
        id="row-2-line"
        when={!empty(line2)}
        text={line2}
        size={14}
        lineHeight={1.43}
        w={(t) => width - (empty(icon2) ? 16 : 72) - 16}
        align="left"
        x={(t) => -width / 2 + (empty(icon2) ? 16 : 72) + (width - (empty(icon2) ? 16 : 72) - 16) / 2}
        y={12}
        color="{md.sys.color.on-surface-variant}"
      />
    </Group>
    <Group
      id="row-3"
      when={!empty(headline3)}
      y={(t) =>
        -(
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1)) * 72 +
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) - 1) * (segmented > 0.5 ? 2 : 0)
        ) /
          2 +
        2 * (72 + (segmented > 0.5 ? 2 : 0)) +
        36
      }
    >
      <Rect
        id="row-3-plate"
        w={width}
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
        fill={segmented > 0.5 ? '{md.sys.color.surface-container}' : '{md.sys.color.surface}'}
      />
      <Rect
        id="row-3-on"
        w={width}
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
        fill="{md.sys.color.secondary-container}"
        opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0, 0, 1)}
      />
      <Rect
        id="row-3-tile"
        when={!empty(icon3)}
        x={-width / 2 + 36}
        w={40}
        h={40}
        radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0)}
        fill="{md.sys.color.primary-container}"
      />
      <Rect
        id="row-3-tile-on"
        when={!empty(icon3)}
        x={-width / 2 + 36}
        w={40}
        h={40}
        radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0)}
        fill="{md.sys.color.primary}"
        opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0, 0, 1)}
      />
      <Icon
        id="row-3-icon"
        when={!empty(icon3)}
        x={-width / 2 + 36}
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
                                                                                                                                    : icon3 ===
                                                                                                                                        'git-pull-request'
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
                                                                                                                                                : icon3 ===
                                                                                                                                                    'moon'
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
        color={(t) => mix('{md.sys.color.on-primary-container}', '{md.sys.color.on-primary}', clamp(active >= 0 ? clamp(1 - abs(active - 2), 0, 1) : 0, 0, 1))}
      />
      <Text
        id="row-3-headline"
        text={headline3}
        size={16}
        lineHeight={1.5}
        w={(t) => width - (empty(icon3) ? 16 : 72) - 16}
        align="left"
        x={(t) => -width / 2 + (empty(icon3) ? 16 : 72) + (width - (empty(icon3) ? 16 : 72) - 16) / 2}
        y={(t) => (empty(line3) ? 0 : -10)}
        color="{md.sys.color.on-surface}"
      />
      <Text
        id="row-3-line"
        when={!empty(line3)}
        text={line3}
        size={14}
        lineHeight={1.43}
        w={(t) => width - (empty(icon3) ? 16 : 72) - 16}
        align="left"
        x={(t) => -width / 2 + (empty(icon3) ? 16 : 72) + (width - (empty(icon3) ? 16 : 72) - 16) / 2}
        y={12}
        color="{md.sys.color.on-surface-variant}"
      />
    </Group>
    <Group
      id="row-4"
      when={!empty(headline4)}
      y={(t) =>
        -(
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1)) * 72 +
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) - 1) * (segmented > 0.5 ? 2 : 0)
        ) /
          2 +
        3 * (72 + (segmented > 0.5 ? 2 : 0)) +
        36
      }
    >
      <Rect
        id="row-4-plate"
        w={width}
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
        fill={segmented > 0.5 ? '{md.sys.color.surface-container}' : '{md.sys.color.surface}'}
      />
      <Rect
        id="row-4-on"
        w={width}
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
        fill="{md.sys.color.secondary-container}"
        opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0, 0, 1)}
      />
      <Rect
        id="row-4-tile"
        when={!empty(icon4)}
        x={-width / 2 + 36}
        w={40}
        h={40}
        radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0)}
        fill="{md.sys.color.primary-container}"
      />
      <Rect
        id="row-4-tile-on"
        when={!empty(icon4)}
        x={-width / 2 + 36}
        w={40}
        h={40}
        radius={(t) => mix(20, 12, active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0)}
        fill="{md.sys.color.primary}"
        opacity={(t) => clamp(active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0, 0, 1)}
      />
      <Icon
        id="row-4-icon"
        when={!empty(icon4)}
        x={-width / 2 + 36}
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
                                                                                                                                    : icon4 ===
                                                                                                                                        'git-pull-request'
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
                                                                                                                                                : icon4 ===
                                                                                                                                                    'moon'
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
        color={(t) => mix('{md.sys.color.on-primary-container}', '{md.sys.color.on-primary}', clamp(active >= 0 ? clamp(1 - abs(active - 3), 0, 1) : 0, 0, 1))}
      />
      <Text
        id="row-4-headline"
        text={headline4}
        size={16}
        lineHeight={1.5}
        w={(t) => width - (empty(icon4) ? 16 : 72) - 16}
        align="left"
        x={(t) => -width / 2 + (empty(icon4) ? 16 : 72) + (width - (empty(icon4) ? 16 : 72) - 16) / 2}
        y={(t) => (empty(line4) ? 0 : -10)}
        color="{md.sys.color.on-surface}"
      />
      <Text
        id="row-4-line"
        when={!empty(line4)}
        text={line4}
        size={14}
        lineHeight={1.43}
        w={(t) => width - (empty(icon4) ? 16 : 72) - 16}
        align="left"
        x={(t) => -width / 2 + (empty(icon4) ? 16 : 72) + (width - (empty(icon4) ? 16 : 72) - 16) / 2}
        y={12}
        color="{md.sys.color.on-surface-variant}"
      />
    </Group>
  </Group>
);
