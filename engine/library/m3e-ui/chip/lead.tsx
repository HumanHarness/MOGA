// <chip> (packages/m3e/m3e-chip), written by generate/m3e-ui.ts: M3 Expressive's assist, filter, input and
// suggestion chips. A filter chip's check grows in and it turns secondary-container as `selected` goes 0 → 1; an input
// chip carries a close icon; `pressed` lays the state layer over it. Below 0 they play on the layer's own clock:
// pressed at 0.8 s, selected at 1 s. `icon` is a Lucide icon by name (see icon.tsx). The elevated chip's shadow is not
// drawn.
import Icon from '../icon.tsx';

export const params = { kind: { type: 'string', default: 'filter', group: 'Look' }, icon: { type: 'string', default: '', group: 'Text' } };

export default () => (
  <Group id="root">
    <Icon id="check" color="{md.sys.color.on-secondary-container}" name="check" size={18} when={kind === 'filter'} />
    <Icon
      id="lead-icon"
      color={kind === 'assist' ? '{md.sys.color.primary}' : '{md.sys.color.on-surface-variant}'}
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
      size={18}
      when={kind !== 'filter'}
    />
  </Group>
);
