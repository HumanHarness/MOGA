export const params = {
  line1W: { type: 'number', default: 0 },
  line2W: { type: 'number', default: 0 },
  subAW: { type: 'number', default: 0 },
  subMW: { type: 'number', default: 0 },
  subBW: { type: 'number', default: 0 },
  noteEyebrowW: { type: 'number', default: 0 },
  noteTextW: { type: 'number', default: 0 },
  urlW: { type: 'number', default: 0 },
  creditsW: { type: 'number', default: 0 },
  noteTextH: { type: 'number', default: 0 },
  creditsH: { type: 'number', default: 0 },
  line1: { type: 'string', default: 'INDUSTRIAL', group: 'Text', translate: true },
  line2: { type: 'string', default: '-UI-KIT', group: 'Text', translate: true },
  sub: { type: 'string', default: '工业风格界面', group: 'Text', translate: true },
  note: { type: 'string', default: '纸与墨、一种强调色、切角和细线\n给 MOGA 视频用的一套部件', group: 'Text', translate: true },
  url: { type: 'string', default: '', group: 'Text' },
  credits: { type: 'string', default: '', group: 'Text', translate: true },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  hatchLine: { type: 'color', default: 'light-dark(rgba(22, 22, 22, 0.22), rgba(237, 237, 237, 0.22))', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Layer
      id="shadow-right"
      clip={true}
      h={(t) =>
        (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
        (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
        (!empty(sub) || !empty(note) ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + noteTextH) : 0) +
        (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
        (empty(credits) ? 0 : 18 * zoom + creditsH) +
        2 * 44 * zoom
      }
      w={(t) => 16 * zoom}
      x={(t) =>
        max(
          max(line1W, empty(line2) ? 0 : line2W),
          max(
            !empty(sub) || !empty(note)
              ? (empty(sub) ? 0 : subAW + subMW + subBW) + (empty(sub) || empty(note) ? 0 : 28 * zoom) + (empty(note) ? 0 : max(noteEyebrowW, noteTextW))
              : 0,
            max(empty(url) ? 0 : urlW, empty(credits) ? 0 : creditsW),
          ),
        ) +
        2 * 44 * zoom +
        260 * zoom -
        16 * zoom
      }
    >
      <Repeat id="stripes-r" count={300}>
        <Rect
          id="stripe-r"
          fill={hatchLine}
          h={(t) => 1.5 * zoom}
          rotate={-45}
          w={(t) => 30 * zoom}
          x={(t) => 8 * zoom}
          y={(t) =>
            max(
              max(line1W, empty(line2) ? 0 : line2W),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : subAW + subMW + subBW) + (empty(sub) || empty(note) ? 0 : 28 * zoom) + (empty(note) ? 0 : max(noteEyebrowW, noteTextW))
                  : 0,
                max(empty(url) ? 0 : urlW, empty(credits) ? 0 : creditsW),
              ),
            ) +
            2 * 44 * zoom +
            260 * zoom +
            ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              (!empty(sub) || !empty(note)
                ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + noteTextH)
                : 0) +
              (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
              (empty(credits) ? 0 : 18 * zoom + creditsH) +
              2 * 44 * zoom) -
            1.4142 * (5.75 + 6.5 * i) * zoom -
            (max(
              max(line1W, empty(line2) ? 0 : line2W),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : subAW + subMW + subBW) + (empty(sub) || empty(note) ? 0 : 28 * zoom) + (empty(note) ? 0 : max(noteEyebrowW, noteTextW))
                  : 0,
                max(empty(url) ? 0 : urlW, empty(credits) ? 0 : creditsW),
              ),
            ) +
              2 * 44 * zoom +
              260 * zoom -
              8 * zoom) -
            0
          }
        />
      </Repeat>
      <Draw id="draw" in={[ref('stripes-r')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer
      id="shadow-bottom"
      clip={true}
      h={(t) => 16 * zoom}
      w={(t) =>
        max(
          max(line1W, empty(line2) ? 0 : line2W),
          max(
            !empty(sub) || !empty(note)
              ? (empty(sub) ? 0 : subAW + subMW + subBW) + (empty(sub) || empty(note) ? 0 : 28 * zoom) + (empty(note) ? 0 : max(noteEyebrowW, noteTextW))
              : 0,
            max(empty(url) ? 0 : urlW, empty(credits) ? 0 : creditsW),
          ),
        ) +
        2 * 44 * zoom +
        260 * zoom -
        16 * zoom
      }
      y={(t) =>
        (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
        (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
        (!empty(sub) || !empty(note) ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + noteTextH) : 0) +
        (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
        (empty(credits) ? 0 : 18 * zoom + creditsH) +
        2 * 44 * zoom -
        16 * zoom
      }
    >
      <Repeat id="stripes-b" count={300}>
        <Rect
          id="stripe-b"
          fill={hatchLine}
          h={(t) => 1.5 * zoom}
          rotate={-45}
          w={(t) => 30 * zoom}
          x={(t) =>
            max(
              max(line1W, empty(line2) ? 0 : line2W),
              max(
                !empty(sub) || !empty(note)
                  ? (empty(sub) ? 0 : subAW + subMW + subBW) + (empty(sub) || empty(note) ? 0 : 28 * zoom) + (empty(note) ? 0 : max(noteEyebrowW, noteTextW))
                  : 0,
                max(empty(url) ? 0 : urlW, empty(credits) ? 0 : creditsW),
              ),
            ) +
            2 * 44 * zoom +
            260 * zoom +
            ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              (!empty(sub) || !empty(note)
                ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + noteTextH)
                : 0) +
              (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
              (empty(credits) ? 0 : 18 * zoom + creditsH) +
              2 * 44 * zoom) -
            1.4142 * (5.75 + 6.5 * i) * zoom -
            ((empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              (!empty(sub) || !empty(note)
                ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + noteTextH)
                : 0) +
              (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
              (empty(credits) ? 0 : 18 * zoom + creditsH) +
              2 * 44 * zoom -
              8 * zoom)
          }
          y={(t) => 8 * zoom}
        />
      </Repeat>
      <Draw id="draw" in={[ref('stripes-b')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
