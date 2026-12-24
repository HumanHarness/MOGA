export const params = {
  label: { type: 'string', default: '' },
  index: { type: 'number', default: 0 },
  labels: { type: 'list', default: ['仓储', '布线', '巡检', '清单', '夜班', '替换'], group: 'Text', translate: true },
  columns: { type: 'number', default: 3, min: 1, max: 8, group: 'Look' },
  active: { type: 'number', default: 5, group: 'Look' },
  activeAt: { type: 'number', default: 0.6, min: 0, group: 'Timing' },
  gap: { type: 'number', default: 14, min: 0, group: 'Look' },
  boxW: { type: 'number', default: 600, group: 'Box' },
  boxH: { type: 'number', default: 360, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  chip: { type: 'color', default: 'light-dark(#E4E4E0, #2E2E2E)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Path
      id="tile-corner"
      d="M0,-1V0H-1Z"
      fill="#fff"
      off={true}
      scale={(t) =>
        12 *
        ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
          max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
          100)
      }
      x={(t) => (boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5))}
      y={(t) =>
        (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) / max(1, -floor(-labels.length / max(1, floor(columns + 0.5))))
      }
    />
    <Layer id="tile-clip-shown" matte={ref('tile-corner')} matteMode="inverse">
      <Rect
        id="tile-ground"
        fill={chip}
        h={(t) =>
          (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) / max(1, -floor(-labels.length / max(1, floor(columns + 0.5))))
        }
        w={(t) => (boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5))}
        x={(t) => (boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)) / 2}
        y={(t) =>
          (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) / max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) / 2
        }
      />
      <Rect
        id="tile-fill"
        fill={signal}
        h={(t) =>
          (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) / max(1, -floor(-labels.length / max(1, floor(columns + 0.5))))
        }
        w={(t) =>
          clamp(1 - abs(active - index), 0, 1) *
          ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) *
          ((boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)))
        }
        x={(t) =>
          active >= index
            ? (clamp(1 - abs(active - index), 0, 1) *
                ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) *
                ((boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)))) /
              2
            : (boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)) -
              (clamp(1 - abs(active - index), 0, 1) *
                ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) *
                ((boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)))) /
                2
        }
        y={(t) =>
          (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) / max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) / 2
        }
      />
      <Rect
        id="tile-bar"
        fill={ink}
        h={(t) =>
          clamp(1 - abs(active - index), 0, 1) *
          ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) *
          ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) / max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))))
        }
        w={(t) =>
          5 *
          ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
            max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
            100)
        }
        x={(t) =>
          2.5 *
          ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
            max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
            100)
        }
        y={(t) =>
          (clamp(1 - abs(active - index), 0, 1) *
            ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))))) /
          2
        }
      />
      <Text
        id="tile-label"
        color={ink}
        font="Noto Sans SC"
        lineHeight={1.448}
        opacity={(t) => (clamp(1 - abs(active - index), 0, 1) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) > 0.5 ? 0 : 1)}
        size={(t) =>
          (32 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))))) /
          160
        }
        text={label}
        weight={800}
        x={(t) =>
          14 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
              100) +
          size('tile-label').w / 2
        }
        y={(t) =>
          (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) / max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) -
          16 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
              100) -
          size('tile-label').h / 2
        }
      />
      <Text
        id="tile-label-on"
        color={onSignal}
        font="Noto Sans SC"
        lineHeight={1.448}
        opacity={(t) => (clamp(1 - abs(active - index), 0, 1) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) > 0.5 ? 1 : 0)}
        size={(t) =>
          (32 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))))) /
          160
        }
        text={label}
        weight={800}
        x={(t) =>
          14 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
              100) +
          size('tile-label-on').w / 2
        }
        y={(t) =>
          (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) / max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) -
          16 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
              100) -
          size('tile-label-on').h / 2
        }
      />
      <Draw id="draw" in={[ref('tile-ground'), ref('tile-fill'), ref('tile-bar'), ref('tile-label'), ref('tile-label-on')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
