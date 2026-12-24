export const params = {
  fig: { type: 'string', default: 'FIG. 01-5 · 示意', group: 'Text', translate: true },
  title: { type: 'string', default: '// LEDGER', group: 'Text', translate: true },
  words: { type: 'list', default: ['数据库', '', '正常', '磁盘', '', ''], group: 'Text', translate: true },
  ncols: { type: 'number', default: 3, min: 1, group: 'Text' },
  rowHeight: { type: 'number', default: 120, min: 24, group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  boxW: { type: 'number', default: 860, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    {words.map((w, i) => (
      <Rect
        id="top"
        fill={ink}
        h={1}
        w={(t) =>
          ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.2 + (floor(i / max(1, ncols)) + 1) * 0.06) / 0.42, 0, 1)) *
          (i % max(1, ncols) === 0 ? 0.8 : 1) *
          (boxW / (max(1, ncols) - 0.2))
        }
        x={(t) =>
          (i % max(1, ncols) === 0 ? 0 : ((i % max(1, ncols)) - 0.2) * (boxW / (max(1, ncols) - 0.2))) +
          (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.2 + (floor(i / max(1, ncols)) + 1) * 0.06) / 0.42, 0, 1)) *
            (i % max(1, ncols) === 0 ? 0.8 : 1) *
            (boxW / (max(1, ncols) - 0.2))) /
            2
        }
        y={(t) =>
          (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) +
          24 * zoom +
          max(24 * zoom, 20) * (cjk(title) ? 1.599 : 1.574) +
          14 * zoom +
          42 * zoom +
          (max(24 * zoom, 20) * 1.15 + 14 * zoom) +
          (floor(i / max(1, ncols)) + 1 - 1) * rowHeight * zoom +
          0.5
        }
      />
    ))}
  </Group>
);
