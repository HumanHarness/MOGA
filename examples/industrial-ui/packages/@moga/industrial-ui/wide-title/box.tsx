import WideTitleShadow from './shadow.tsx';
import WideTitleStack from './stack.tsx';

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
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  hatchLine: { type: 'color', default: 'light-dark(rgba(22, 22, 22, 0.22), rgba(237, 237, 237, 0.22))', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <WideTitleShadow
      id="shadow"
      credits={credits}
      creditsH={(t) => size('stack/credits').h}
      creditsW={(t) => size('stack/credits').w}
      hatchLine={hatchLine}
      line1={line1}
      line1W={(t) => size('stack/line1').w}
      line2={line2}
      line2W={(t) => size('stack/line2').w}
      note={note}
      noteEyebrowW={(t) => size('stack/note-eyebrow').w}
      noteTextH={(t) => size('stack/note-text').h}
      noteTextW={(t) => size('stack/note-text').w}
      opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - frameAt + 0.4) / 0.3, 0, 1))}
      sub={sub}
      subAW={(t) => size('stack/sub-a').w}
      subBW={(t) => size('stack/sub-b').w}
      subMW={(t) => size('stack/sub-m').w}
      url={url}
      urlW={(t) => size('stack/url').w}
      when={frame > 0.5}
      x={(t) => 16 * zoom}
      y={(t) => 16 * zoom}
      zoom={zoom}
    />
    <Layer id="frame" when={frame > 0.5}>
      <Rect
        id="frame-top"
        fill={ink}
        h={(t) => 1.5 * zoom}
        w={(t) =>
          clamp(
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
              2 *
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              0) /
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom -
                52 * zoom),
            0,
            1,
          ) *
          (max(
            max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
            max(
              !empty(sub) || !empty(note)
                ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                    (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                    (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                : 0,
              max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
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
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              0) /
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom -
                52 * zoom),
            0,
            1,
          ) *
            (max(
              max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
              ),
            ) +
              2 * 44 * zoom +
              260 * zoom -
              52 * zoom)) /
            2
        }
        y={0}
      />
      <Rect
        id="frame-right"
        fill={ink}
        h={(t) =>
          clamp(
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
              2 *
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom -
                52 * zoom)) /
              ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                (!empty(sub) || !empty(note)
                  ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                  : 0) +
                (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                2 * 44 * zoom -
                52 * zoom),
            0,
            1,
          ) *
          ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
            (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
            (!empty(sub) || !empty(note)
              ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
              : 0) +
            (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
            (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
            2 * 44 * zoom -
            52 * zoom)
        }
        w={(t) => 1.5 * zoom}
        x={(t) =>
          max(
            max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
            max(
              !empty(sub) || !empty(note)
                ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                    (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                    (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                : 0,
              max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
            ),
          ) +
          2 * 44 * zoom +
          260 * zoom
        }
        y={(t) =>
          (clamp(
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
              2 *
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom -
                52 * zoom)) /
              ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                (!empty(sub) || !empty(note)
                  ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                  : 0) +
                (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                2 * 44 * zoom -
                52 * zoom),
            0,
            1,
          ) *
            ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              (!empty(sub) || !empty(note)
                ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                : 0) +
              (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
              (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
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
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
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
            max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
            max(
              !empty(sub) || !empty(note)
                ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                    (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                    (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                : 0,
              max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
            ),
          ) +
          2 * 44 * zoom +
          260 * zoom -
          (clamp(
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
              2 *
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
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
            ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
            : 0) +
          (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
          (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
          2 * 44 * zoom -
          52 * zoom +
          (clamp(
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
              2 *
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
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
        w={(t) =>
          clamp(
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
              2 *
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom) -
                2 * (52 * zoom) +
                1.4142 * (52 * zoom))) /
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom -
                52 * zoom),
            0,
            1,
          ) *
          (max(
            max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
            max(
              !empty(sub) || !empty(note)
                ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                    (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                    (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                : 0,
              max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
            ),
          ) +
            2 * 44 * zoom +
            260 * zoom -
            52 * zoom)
        }
        x={(t) =>
          max(
            max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
            max(
              !empty(sub) || !empty(note)
                ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                    (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                    (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                : 0,
              max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
            ),
          ) +
          2 * 44 * zoom +
          260 * zoom -
          52 * zoom -
          (clamp(
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
              2 *
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom) -
                2 * (52 * zoom) +
                1.4142 * (52 * zoom))) /
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom -
                52 * zoom),
            0,
            1,
          ) *
            (max(
              max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                      (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                      (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                  : 0,
                max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
              ),
            ) +
              2 * 44 * zoom +
              260 * zoom -
              52 * zoom)) /
            2
        }
        y={(t) =>
          (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
          (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
          (!empty(sub) || !empty(note)
            ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
            : 0) +
          (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
          (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
          2 * 44 * zoom
        }
      />
      <Rect
        id="frame-left"
        fill={ink}
        h={(t) =>
          clamp(
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
              2 *
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (2 *
                (max(
                  max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom) +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom) -
                3 * (52 * zoom) +
                1.4142 * (52 * zoom))) /
              ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                (!empty(sub) || !empty(note)
                  ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                  : 0) +
                (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                2 * 44 * zoom -
                52 * zoom),
            0,
            1,
          ) *
          ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
            (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
            (!empty(sub) || !empty(note)
              ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
              : 0) +
            (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
            (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
            2 * 44 * zoom -
            52 * zoom)
        }
        w={(t) => 1.5 * zoom}
        x={0}
        y={(t) =>
          (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
          (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
          (!empty(sub) || !empty(note)
            ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
            : 0) +
          (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
          (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
          2 * 44 * zoom -
          (clamp(
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - frameAt) / 0.6, 0, 1)) *
              2 *
              (max(
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (2 *
                (max(
                  max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom) +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom) -
                3 * (52 * zoom) +
                1.4142 * (52 * zoom))) /
              ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                (!empty(sub) || !empty(note)
                  ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                  : 0) +
                (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                2 * 44 * zoom -
                52 * zoom),
            0,
            1,
          ) *
            ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              (!empty(sub) || !empty(note)
                ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                : 0) +
              (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
              (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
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
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (2 *
                (max(
                  max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom) +
                2 *
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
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
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (2 *
                (max(
                  max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom) +
                2 *
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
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
                max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                max(
                  !empty(sub) || !empty(note)
                    ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                        (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                        (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                    : 0,
                  max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                ),
              ) +
                2 * 44 * zoom +
                260 * zoom +
                ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                  (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                  (!empty(sub) || !empty(note)
                    ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                    : 0) +
                  (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                  (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
                  2 * 44 * zoom)) -
              (2 *
                (max(
                  max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
                  max(
                    !empty(sub) || !empty(note)
                      ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                          (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                          (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                      : 0,
                    max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
                  ),
                ) +
                  2 * 44 * zoom +
                  260 * zoom) +
                2 *
                  ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
                    (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
                    (!empty(sub) || !empty(note)
                      ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('stack/note-text').h)
                      : 0) +
                    (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
                    (empty(credits) ? 0 : 18 * zoom + size('stack/credits').h) +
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
      <Draw id="draw" in={[ref('frame-top'), ref('frame-right'), ref('frame-cut'), ref('frame-bottom'), ref('frame-left'), ref('frame-cut2')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="meta" when={frame > 0.5}>
      <Column
        id="meta-labels"
        align="end"
        gap={(t) => 0.4 * max(24 * zoom, 20)}
        x={(t) =>
          max(
            max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
            max(
              !empty(sub) || !empty(note)
                ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                    (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                    (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                : 0,
              max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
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
            color={ink2}
            font="'IU Saira', 'Noto Sans SC'"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            letterSpacing={0.1}
            lineHeight={1.574}
            size={(t) => max(24 * zoom, 20)}
            split="chars"
            stretch={112}
            tabular={true}
            text={m}
            unitGlyph={(t, u, units) => {
              const k = clamp((t - (frameAt + 0.3 + i * 0.1)) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(23 + i * 7919 + f, u - settled) * 40);
            }}
            upper={true}
            weight={600}
          />
        ))}
      </Column>
      <Column
        id="meta-values"
        align="end"
        gap={(t) => 0.4 * max(24 * zoom, 20)}
        x={(t) =>
          max(
            max(size('stack/line1').w, empty(line2) ? 0 : size('stack/line2').w),
            max(
              !empty(sub) || !empty(note)
                ? (empty(sub) ? 0 : size('stack/sub-a').w + size('stack/sub-m').w + size('stack/sub-b').w) +
                    (empty(sub) || empty(note) ? 0 : 28 * zoom) +
                    (empty(note) ? 0 : max(size('stack/note-eyebrow').w, size('stack/note-text').w))
                : 0,
              max(empty(url) ? 0 : size('stack/url').w, empty(credits) ? 0 : size('stack/credits').w),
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
            color={ink2}
            font="'IU Saira', 'Noto Sans SC'"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            letterSpacing={0.1}
            lineHeight={1.574}
            size={(t) => max(24 * zoom, 20)}
            split="chars"
            stretch={112}
            tabular={true}
            text={m}
            unitGlyph={(t, u, units) => {
              const k = clamp((t - (frameAt + 0.3 + i * 0.1)) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(29 + i * 7919 + f, u - settled) * 40);
            }}
            weight={700}
          />
        ))}
      </Column>
      <Draw id="draw" in={[ref('meta-labels'), ref('meta-values')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <WideTitleStack
      id="stack"
      credits={credits}
      ink={ink}
      ink2={ink2}
      line1={line1}
      line2={line2}
      note={note}
      noteEyebrow={noteEyebrow}
      onSignal={onSignal}
      rate={rate}
      signal={signal}
      sub={sub}
      subA={subA}
      subB={subB}
      subM={subM}
      url={url}
      x={(t) => (frame > 0.5 ? 44 * zoom : 0)}
      y={(t) => (frame > 0.5 ? 44 * zoom : 0)}
      zoom={zoom}
    />
  </Group>
);
