import ChipGridTile from './tile.tsx';

export const params = {
  numbers: { type: 'list', default: ['No.021', 'No.022', 'No.023', 'No.024', 'No.025', 'No.026'], group: 'Text' },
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
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    {labels.map((label, i) => (
      <ChipGridTile
        id="tile"
        active={active}
        activeAt={activeAt}
        boxH={boxH}
        boxW={boxW}
        chip={chip}
        columns={columns}
        gap={gap}
        index={i}
        ink={ink}
        label={label}
        labels={labels}
        onSignal={onSignal}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - i * 0.038) / 0.32, 0, 1)) * 1.6, 0, 1)}
        signal={signal}
        x={(t) => (i % max(1, floor(columns + 0.5))) * ((boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)) + gap)}
        y={(t) =>
          floor(i / max(1, floor(columns + 0.5))) *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) +
              gap) +
          (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - i * 0.038) / 0.32, 0, 1))) *
            10 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
              100)
        }
      />
    ))}
    {numbers.map((number, i) => (
      <Row
        id="tag"
        fill={tagBg}
        opacity={(t) => (i < labels.length ? clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - i * 0.038) / 0.32, 0, 1)) * 1.6, 0, 1) : 0)}
        paddingBottom={(t) =>
          2 *
          ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
            max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
            100)
        }
        paddingLeft={(t) =>
          6 *
          ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
            max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
            100)
        }
        paddingRight={(t) =>
          8 *
          ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
            max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
            100)
        }
        paddingTop={(t) =>
          2 *
          ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
            max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
            100)
        }
        x={(t) =>
          (i % max(1, floor(columns + 0.5))) * ((boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)) + gap) +
          14 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
              100) +
          size('tag').w / 2
        }
        y={(t) =>
          floor(i / max(1, floor(columns + 0.5))) *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) +
              gap) +
          (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - i * 0.038) / 0.32, 0, 1))) *
            10 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
              100) +
          14 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
              100) +
          size('tag').h / 2
        }
      >
        <Text
          id="tag-text"
          color={tagFg}
          font="IU Saira"
          lineHeight={1.574}
          size={(t) =>
            max(
              (24 *
                ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                  max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))))) /
                160,
              20,
            )
          }
          stretch={112}
          text={number}
          weight={700}
        />
      </Row>
    ))}
  </Group>
);
