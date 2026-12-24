// <wide-title> (examples/industrial-ui/components/wide-title): a wordmark: a wide solid line whose letters rise out of a
// slot, a hollow second line wiping in behind it, a Chinese title with part of it on the accent (`subM`; `subA` and
// `subB` the words round it), a note beside it, an address and small print under them; and, with `frame`, a
// cut-corner hairline frame closing round it, a hatched shadow, and label|value lines (`metaLabels`, `metaValues`) at
// its top right. Anchored at the top left of its box.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  line1: { type: 'string', default: 'INDUSTRIAL', group: 'Text', translate: true },
  line2: { type: 'string', default: '-UI-KIT', group: 'Text', translate: true },
  sub: { type: 'string', default: '工业风格界面', group: 'Text', translate: true },
  subA: { type: 'string', default: '', group: 'Text' },
  subM: { type: 'string', default: '工业风格界面', group: 'Text' },
  subB: { type: 'string', default: '', group: 'Text' },
  noteEyebrow: { type: 'string', default: '// A MOTION KIT FOR MOGA', group: 'Text', translate: true },
  note: { type: 'string', default: '纸与墨、一种强调色、切角和细线\n给 MOGA 视频用的一套部件', group: 'Text', translate: true },
  url: { type: 'string', default: '', group: 'Text' },
  credits: { type: 'string', default: '', group: 'Text', translate: true },
  frame: { type: 'number', default: 0, min: 0, max: 1, group: 'Frame' },
  frameAt: { type: 'number', default: 1.2, min: 0, group: 'Frame' },
  metaLabels: { type: 'list', default: ['No', 'DATE', 'BUILD'], group: 'Frame', translate: true },
  metaValues: { type: 'list', default: ['001', '2026.12.04', '1.0.0'], group: 'Frame', translate: true },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 1300, group: 'Box' },
  boxH: { type: 'number', default: 560, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  hatchLine: { type: 'color', default: 'light-dark(rgba(22, 22, 22, 0.22), rgba(237, 237, 237, 0.22))', group: 'Colour' },
};

export default () => (
  <Group
    id="exit"
    opacity={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return exit === 'fade' ? 1 - k : 1;
    }}
    x={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return -boxW / 2 + left - (exit === 'wipe' ? k * 24 : 0);
    }}
    y={(t) => -boxH / 2 - boxH}
    w={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return 2 * boxW - left;
    }}
    h={(t) => 3 * boxH}
    clip
  >
    <Group
      id="box"
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -left;
      }}
      y={(t) => boxH}
    >
      <Group
        id="shadow"
        when={frame > 0.5}
        x={(t) => 16 * zoom}
        y={(t) => 16 * zoom}
        opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - frameAt + 0.4) / 0.3, 0, 1))}
      >
        <Group
          id="shadow-right"
          clip
          x={(t) =>
            max(
              max(size('line1').w, empty(line2) ? 0 : size('line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
              ),
            ) +
            2 * 44 * zoom +
            260 * zoom -
            16 * zoom
          }
          w={(t) => 16 * zoom}
          h={(t) =>
            (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
            (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
            (!empty(sub) || !empty(note)
              ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
              : 0) +
            (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
            (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
            2 * 44 * zoom
          }
        >
          <Repeat id="stripes-r" count={300}>
            <Rect
              id="stripe-r"
              fill={hatchLine}
              w={(t) => 30 * zoom}
              h={(t) => 1.5 * zoom}
              rotate={-45}
              x={(t) => 8 * zoom}
              y={(t) =>
                max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                  2 * 44 * zoom) -
                1.4142 * (5.75 + 6.5 * i) * zoom -
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom -
                  8 * zoom) -
                0
              }
            />
          </Repeat>
        </Group>
        <Group
          id="shadow-bottom"
          clip
          y={(t) =>
            (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
            (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
            (!empty(sub) || !empty(note)
              ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
              : 0) +
            (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
            (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
            2 * 44 * zoom -
            16 * zoom
          }
          w={(t) =>
            max(
              max(size('line1').w, empty(line2) ? 0 : size('line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
              ),
            ) +
            2 * 44 * zoom +
            260 * zoom -
            16 * zoom
          }
          h={(t) => 16 * zoom}
        >
          <Repeat id="stripes-b" count={300}>
            <Rect
              id="stripe-b"
              fill={hatchLine}
              w={(t) => 30 * zoom}
              h={(t) => 1.5 * zoom}
              rotate={-45}
              x={(t) =>
                max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                  2 * 44 * zoom) -
                1.4142 * (5.75 + 6.5 * i) * zoom -
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                  2 * 44 * zoom -
                  8 * zoom)
              }
              y={(t) => 8 * zoom}
            />
          </Repeat>
        </Group>
      </Group>
      <Group id="frame" when={frame > 0.5}>
        <Rect
          id="frame-top"
          fill={ink}
          h={(t) => 1.5 * zoom}
          y={0}
          w={(t) =>
            clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                0) /
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom -
                  52 * zoom),
              0,
              1,
            ) *
            (max(
              max(size('line1').w, empty(line2) ? 0 : size('line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
              ),
            ) +
              2 * 44 * zoom +
              260 * zoom -
              52 * zoom)
          }
          x={(t) =>
            52 * zoom +
            (clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                0) /
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom -
                  52 * zoom),
              0,
              1,
            ) *
              (max(
                max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom -
                52 * zoom)) /
              2
          }
        />
        <Rect
          id="frame-right"
          fill={ink}
          w={(t) => 1.5 * zoom}
          x={(t) =>
            max(
              max(size('line1').w, empty(line2) ? 0 : size('line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
              ),
            ) +
            2 * 44 * zoom +
            260 * zoom
          }
          h={(t) =>
            clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom -
                  52 * zoom)) /
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                  2 * 44 * zoom -
                  52 * zoom),
              0,
              1,
            ) *
            ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              (!empty(sub) || !empty(note)
                ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                : 0) +
              (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
              (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
              2 * 44 * zoom -
              52 * zoom)
          }
          y={(t) =>
            (clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom -
                  52 * zoom)) /
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                  2 * 44 * zoom -
                  52 * zoom),
              0,
              1,
            ) *
              ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                (!empty(sub) || !empty(note)
                  ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                  : 0) +
                (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                2 * 44 * zoom -
                52 * zoom)) /
            2
          }
        />
        <Rect
          id="frame-cut"
          fill={ink}
          h={(t) => 1.5 * zoom}
          rotate={135}
          w={(t) =>
            clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom) -
                  2 * (52 * zoom))) /
                (1.4142 * (52 * zoom)),
              0,
              1,
            ) *
            1.4142 *
            (52 * zoom)
          }
          x={(t) =>
            max(
              max(size('line1').w, empty(line2) ? 0 : size('line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
              ),
            ) +
            2 * 44 * zoom +
            260 * zoom -
            (clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom) -
                  2 * (52 * zoom))) /
                (1.4142 * (52 * zoom)),
              0,
              1,
            ) *
              (52 * zoom)) /
              2
          }
          y={(t) =>
            (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
            (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
            (!empty(sub) || !empty(note)
              ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
              : 0) +
            (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
            (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
            2 * 44 * zoom -
            52 * zoom +
            (clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom) -
                  2 * (52 * zoom))) /
                (1.4142 * (52 * zoom)),
              0,
              1,
            ) *
              (52 * zoom)) /
              2
          }
        />
        <Rect
          id="frame-bottom"
          fill={ink}
          h={(t) => 1.5 * zoom}
          y={(t) =>
            (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
            (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
            (!empty(sub) || !empty(note)
              ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
              : 0) +
            (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
            (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
            2 * 44 * zoom
          }
          w={(t) =>
            clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom) -
                  2 * (52 * zoom) +
                  1.4142 * (52 * zoom))) /
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom -
                  52 * zoom),
              0,
              1,
            ) *
            (max(
              max(size('line1').w, empty(line2) ? 0 : size('line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
              ),
            ) +
              2 * 44 * zoom +
              260 * zoom -
              52 * zoom)
          }
          x={(t) =>
            max(
              max(size('line1').w, empty(line2) ? 0 : size('line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
              ),
            ) +
            2 * 44 * zoom +
            260 * zoom -
            52 * zoom -
            (clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom) -
                  2 * (52 * zoom) +
                  1.4142 * (52 * zoom))) /
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom -
                  52 * zoom),
              0,
              1,
            ) *
              (max(
                max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom -
                52 * zoom)) /
              2
          }
        />
        <Rect
          id="frame-left"
          fill={ink}
          w={(t) => 1.5 * zoom}
          x={0}
          h={(t) =>
            clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (2 *
                  (max(
                    max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                    max(
                      !empty(sub) || !empty(note)
                        ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                            (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                            (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                        : 0,
                      max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                    ),
                  ) +
                    2 * 44 * zoom +
                    260 * zoom) +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom) -
                  3 * (52 * zoom) +
                  1.4142 * (52 * zoom))) /
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                  2 * 44 * zoom -
                  52 * zoom),
              0,
              1,
            ) *
            ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              (!empty(sub) || !empty(note)
                ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                : 0) +
              (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
              (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
              2 * 44 * zoom -
              52 * zoom)
          }
          y={(t) =>
            (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
            (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
            (!empty(sub) || !empty(note)
              ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
              : 0) +
            (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
            (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
            2 * 44 * zoom -
            (clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (2 *
                  (max(
                    max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                    max(
                      !empty(sub) || !empty(note)
                        ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                            (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                            (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                        : 0,
                      max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                    ),
                  ) +
                    2 * 44 * zoom +
                    260 * zoom) +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom) -
                  3 * (52 * zoom) +
                  1.4142 * (52 * zoom))) /
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                  2 * 44 * zoom -
                  52 * zoom),
              0,
              1,
            ) *
              ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                (!empty(sub) || !empty(note)
                  ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                  : 0) +
                (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                2 * 44 * zoom -
                52 * zoom)) /
              2
          }
        />
        <Rect
          id="frame-cut2"
          fill={ink}
          h={(t) => 1.5 * zoom}
          rotate={-45}
          w={(t) =>
            clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (2 *
                  (max(
                    max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                    max(
                      !empty(sub) || !empty(note)
                        ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                            (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                            (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                        : 0,
                      max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                    ),
                  ) +
                    2 * 44 * zoom +
                    260 * zoom) +
                  2 *
                    ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                      (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                      (!empty(sub) || !empty(note)
                        ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                        : 0) +
                      (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                      (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                      2 * 44 * zoom) -
                  4 * (52 * zoom) +
                  1.4142 * (52 * zoom))) /
                (1.4142 * (52 * zoom)),
              0,
              1,
            ) *
            1.4142 *
            (52 * zoom)
          }
          x={(t) =>
            (clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (2 *
                  (max(
                    max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                    max(
                      !empty(sub) || !empty(note)
                        ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                            (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                            (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                        : 0,
                      max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                    ),
                  ) +
                    2 * 44 * zoom +
                    260 * zoom) +
                  2 *
                    ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                      (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                      (!empty(sub) || !empty(note)
                        ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                        : 0) +
                      (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                      (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                      2 * 44 * zoom) -
                  4 * (52 * zoom) +
                  1.4142 * (52 * zoom))) /
                (1.4142 * (52 * zoom)),
              0,
              1,
            ) *
              (52 * zoom)) /
            2
          }
          y={(t) =>
            52 * zoom -
            (clamp(
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
                2 *
                (max(
                  max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom +
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                    2 * 44 * zoom)) -
                (2 *
                  (max(
                    max(size('line1').w, empty(line2) ? 0 : size('line2').w),
                    max(
                      !empty(sub) || !empty(note)
                        ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                            (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                            (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                        : 0,
                      max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
                    ),
                  ) +
                    2 * 44 * zoom +
                    260 * zoom) +
                  2 *
                    ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                      (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                      (!empty(sub) || !empty(note)
                        ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
                        : 0) +
                      (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                      (empty(credits) ? 0 : 18 * zoom + size('credits').h) +
                      2 * 44 * zoom) -
                  4 * (52 * zoom) +
                  1.4142 * (52 * zoom))) /
                (1.4142 * (52 * zoom)),
              0,
              1,
            ) *
              (52 * zoom)) /
              2
          }
        />
      </Group>
      <Group id="meta" when={frame > 0.5}>
        <Column
          id="meta-labels"
          align="end"
          gap={(t) => 0.4 * max(24 * zoom, 20)}
          x={(t) =>
            max(
              max(size('line1').w, empty(line2) ? 0 : size('line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
              ),
            ) +
            2 * 44 * zoom +
            260 * zoom -
            276 * zoom +
            size('meta-labels').w +
            max(0, 240 * zoom - size('meta-labels').w - size('meta-values').w - 2.6 * max(24 * zoom, 20)) / 2 -
            size('meta-labels').w / 2
          }
          y={(t) => 36 * zoom + size('meta-labels').h / 2}
        >
          {metaLabels.map((m, i) => (
            <Text
              id="meta-label"
              text={m}
              upper
              font="'IU Saira', 'Noto Sans SC'"
              weight={600}
              stretch={112}
              tabular
              letterSpacing={0.1}
              size={(t) => max(24 * zoom, 20)}
              lineHeight={1.574}
              color={ink2}
              split="chars"
              glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
              unitGlyph={(t, u, units) => {
                const k = clamp((t - (frameAt + 0.3 + i * 0.1)) / 0.36, 0, 1);
                const settled = floor(units * k + 0.000001);
                const shown = -floor(-(units * min(1, k * 1.6)));
                const f = floor(floor(t * rate + 0.000001) / 2);
                return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(23 + i * 7919 + f, u - settled) * 40);
              }}
            />
          ))}
        </Column>
        <Column
          id="meta-values"
          align="end"
          gap={(t) => 0.4 * max(24 * zoom, 20)}
          x={(t) =>
            max(
              max(size('line1').w, empty(line2) ? 0 : size('line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('note-eyebrow').w, size('note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('url').w, empty(credits) ? 0 : size('credits').w),
              ),
            ) +
            2 * 44 * zoom +
            260 * zoom -
            276 * zoom +
            size('meta-labels').w +
            max(0, 240 * zoom - size('meta-labels').w - size('meta-values').w - 2.6 * max(24 * zoom, 20)) +
            2.6 * max(24 * zoom, 20) +
            size('meta-values').w / 2
          }
          y={(t) => 36 * zoom + size('meta-values').h / 2}
        >
          {metaValues.map((m, i) => (
            <Text
              id="meta-value"
              text={m}
              font="'IU Saira', 'Noto Sans SC'"
              weight={700}
              stretch={112}
              tabular
              letterSpacing={0.1}
              size={(t) => max(24 * zoom, 20)}
              lineHeight={1.574}
              color={ink2}
              split="chars"
              glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
              unitGlyph={(t, u, units) => {
                const k = clamp((t - (frameAt + 0.3 + i * 0.1)) / 0.36, 0, 1);
                const settled = floor(units * k + 0.000001);
                const shown = -floor(-(units * min(1, k * 1.6)));
                const f = floor(floor(t * rate + 0.000001) / 2);
                return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(29 + i * 7919 + f, u - settled) * 40);
              }}
            />
          ))}
        </Column>
      </Group>
      <Group id="stack" x={(t) => (frame > 0.5 ? 44 * zoom : 0)} y={(t) => (frame > 0.5 ? 44 * zoom : 0)}>
        <Group id="slot1" clip w={(t) => size('line1').w + 0.2 * (152 * zoom)} h={(t) => 0.94 * (152 * zoom)}>
          <Text
            id="line1"
            text={line1}
            font="IU Saira"
            weight={800}
            stretch={125}
            letterSpacing={0.01}
            size={(t) => 152 * zoom}
            lineHeight={0.92}
            color={ink}
            split="chars"
            unitY={(t, u, units) => (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - u * 0.038) / 0.36, 0, 1))) * 1.04 * 0.92 * (152 * zoom)}
            x={(t) => size('line1').w / 2}
            y={(t) => 0.46 * (152 * zoom)}
          />
        </Group>
        <Group
          id="slot2"
          clip
          y={(t) => (empty(line1) ? 0.02 : 0.94) * (152 * zoom) + 4 * zoom}
          w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.22) / 0.46, 0, 1)) * (size('line2').w + 0.1 * (117.8 * zoom))}
          h={(t) => 0.94 * (117.8 * zoom)}
        >
          <Text
            id="line2"
            text={line2}
            font="IU Saira"
            weight={700}
            stretch={125}
            letterSpacing={0.01}
            size={(t) => 117.8 * zoom}
            lineHeight={0.92}
            color="transparent"
            stroke={ink}
            strokeWidth={(t) => 2.4 * zoom}
            x={(t) => size('line2').w / 2}
            y={(t) => 0.46 * (117.8 * zoom)}
          />
        </Group>
        <Group id="sub" opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.42) / 0.2, 0, 1))}>
          <Rect
            id="sub-mark"
            fill={signal}
            x={(t) =>
              size('sub-a').w -
              0.08 * (50.16 * zoom) +
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.5) / 0.45, 0, 1)) * (size('sub-m').w + 0.16 * (50.16 * zoom))) / 2
            }
            y={(t) =>
              (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              34 * zoom +
              (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
                (empty(sub) ? 0 : 50.16 * zoom * 1.448)) /
                2 +
              0.724 * (50.16 * zoom)
            }
            w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.5) / 0.45, 0, 1)) * (size('sub-m').w + 0.16 * (50.16 * zoom))}
            h={(t) => (empty(subM) ? 0 : 1.448 * (50.16 * zoom))}
          />
          <Text
            id="sub-a"
            text={subA}
            font="'Noto Sans SC', 'IU Saira'"
            weight={900}
            size={(t) => 50.16 * zoom}
            lineHeight={1.448}
            color={ink}
            x={(t) => 0 + size('sub-a').w / 2}
            y={(t) =>
              (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              34 * zoom +
              (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
                (empty(sub) ? 0 : 50.16 * zoom * 1.448)) /
                2 +
              0.724 * (50.16 * zoom)
            }
          />
          <Text
            id="sub-m"
            text={subM}
            font="'Noto Sans SC', 'IU Saira'"
            weight={900}
            size={(t) => 50.16 * zoom}
            lineHeight={1.448}
            color={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.5) / 0.45, 0, 1)) > 0.45 ? onSignal : ink)}
            x={(t) => size('sub-a').w + size('sub-m').w / 2}
            y={(t) =>
              (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              34 * zoom +
              (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
                (empty(sub) ? 0 : 50.16 * zoom * 1.448)) /
                2 +
              0.724 * (50.16 * zoom)
            }
          />
          <Text
            id="sub-b"
            text={subB}
            font="'Noto Sans SC', 'IU Saira'"
            weight={900}
            size={(t) => 50.16 * zoom}
            lineHeight={1.448}
            color={ink}
            x={(t) => size('sub-a').w + size('sub-m').w + size('sub-b').w / 2}
            y={(t) =>
              (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              34 * zoom +
              (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
                (empty(sub) ? 0 : 50.16 * zoom * 1.448)) /
                2 +
              0.724 * (50.16 * zoom)
            }
          />
        </Group>
        <Group id="note" opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.72) / 0.4, 0, 1))}>
          <Text
            id="note-eyebrow"
            text={noteEyebrow}
            font="'IU Saira', 'Noto Sans SC'"
            weight={600}
            stretch={125}
            upper
            letterSpacing={0.14}
            size={(t) => max(24 * zoom, 20)}
            lineHeight={1.5}
            color={ink2}
            x={(t) => (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w + 28 * zoom) + size('note-eyebrow').w / 2}
            y={(t) =>
              empty(note)
                ? -9999
                : (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  34 * zoom +
                  (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
                    (empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)) /
                    2 +
                  0.75 * max(24 * zoom, 20)
            }
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - 0.7) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(17 * 7919 + f, u - settled) * 40);
            }}
          />
          <Text
            id="note-text"
            align="left"
            text={note}
            font="'Noto Sans SC', 'IU Saira'"
            weight={400}
            size={(t) => max(28 * zoom, 20)}
            lineHeight={1.5}
            color={ink2}
            x={(t) => (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w + 28 * zoom) + size('note-text').w / 2}
            y={(t) =>
              (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              34 * zoom +
              (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
                (empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)) /
                2 +
              1.5 * max(24 * zoom, 20) +
              size('note-text').h / 2
            }
          />
        </Group>
        <Text
          id="url"
          text={url}
          font="'IU Saira', 'Noto Sans SC'"
          weight={700}
          size={(t) => 32 * zoom}
          lineHeight={1.574}
          color={ink}
          x={(t) => size('url').w / 2}
          y={(t) =>
            (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
            (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
            (!empty(sub) || !empty(note)
              ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
              : 0) +
            30 * zoom +
            32 * zoom * 0.787
          }
          split="chars"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          unitGlyph={(t, u, units) => {
            const k = clamp((t - 0.8) / 0.4, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(19 * 7919 + f, u - settled) * 40);
          }}
        />
        <Text
          id="credits"
          align="left"
          text={credits}
          font="'Noto Sans SC', 'IU Saira'"
          weight={400}
          size={(t) => max(24 * zoom, 20)}
          lineHeight={1.6}
          color={ink2}
          opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 1) / 0.4, 0, 1))}
          x={(t) => size('credits').w / 2}
          y={(t) =>
            (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
            (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
            (!empty(sub) || !empty(note)
              ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
              : 0) +
            (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
            18 * zoom +
            size('credits').h / 2
          }
        />
      </Group>
    </Group>
  </Group>
);
