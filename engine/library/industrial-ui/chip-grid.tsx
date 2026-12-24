// <chip-grid> (examples/industrial-ui/components/chip-grid): cut-corner tiles in a grid, each a number tag and a
// name, stepping in one after another; the current one (`active`, keyable: between two tiles it slides from one to
// the next) fills with the accent and gets an ink bar. Fills its box (`boxW` × `boxH`, which the converter passes,
// with `tiles`' rows as `numbers` and `labels`).
// prettier-ignore
export const meta = {"preview":{"duration":2.5}};
export const params = {
  numbers: { type: 'list', default: ['No.021', 'No.022', 'No.023', 'No.024', 'No.025', 'No.026'], group: 'Text' },
  labels: { type: 'list', default: ['仓储', '布线', '巡检', '清单', '夜班', '替换'], group: 'Text', translate: true },
  columns: { type: 'number', default: 3, min: 1, max: 8, group: 'Look' },
  active: { type: 'number', default: 5, group: 'Look' },
  activeAt: { type: 'number', default: 0.6, min: 0, group: 'Timing' },
  gap: { type: 'number', default: 14, min: 0, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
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
      {labels.map((label, i) => (
        <Group
          id="tile"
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
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - i * 0.038) / 0.32, 0, 1)) * 1.6, 0, 1)}
        >
          <Group
            id="tile-clip"
            clip
            w={(t) => (boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5))}
            h={(t) =>
              (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) / max(1, -floor(-labels.length / max(1, floor(columns + 0.5))))
            }
            mask="inverse"
          >
            <Path
              id="tile-corner"
              d="M0,-1V0H-1Z"
              fill="#fff"
              x={(t) => (boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5))}
              y={(t) =>
                (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                max(1, -floor(-labels.length / max(1, floor(columns + 0.5))))
              }
              scale={(t) =>
                12 *
                ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                  max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
                  100)
              }
            />
            <Rect
              id="tile-ground"
              x={(t) => (boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)) / 2}
              y={(t) =>
                (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
                2
              }
              w={(t) => (boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5))}
              h={(t) =>
                (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                max(1, -floor(-labels.length / max(1, floor(columns + 0.5))))
              }
              fill={chip}
            />
            <Rect
              id="tile-fill"
              fill={signal}
              y={(t) =>
                (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
                2
              }
              h={(t) =>
                (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                max(1, -floor(-labels.length / max(1, floor(columns + 0.5))))
              }
              w={(t) =>
                clamp(1 - abs(active - i), 0, 1) *
                ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) *
                ((boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)))
              }
              x={(t) =>
                active >= i
                  ? (clamp(1 - abs(active - i), 0, 1) *
                      ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) *
                      ((boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)))) /
                    2
                  : (boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)) -
                    (clamp(1 - abs(active - i), 0, 1) *
                      ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) *
                      ((boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5)))) /
                      2
              }
            />
            <Rect
              id="tile-bar"
              fill={ink}
              x={(t) =>
                2.5 *
                ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                  max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
                  100)
              }
              w={(t) =>
                5 *
                ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                  max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
                  100)
              }
              h={(t) =>
                clamp(1 - abs(active - i), 0, 1) *
                ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) *
                ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                  max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))))
              }
              y={(t) =>
                (clamp(1 - abs(active - i), 0, 1) *
                  ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) *
                  ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                    max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))))) /
                2
              }
            />
            <Text
              id="tile-label"
              text={label}
              font="Noto Sans SC"
              size={(t) =>
                (32 *
                  ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                    max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))))) /
                160
              }
              weight={800}
              lineHeight={1.448}
              color={ink}
              opacity={(t) => (clamp(1 - abs(active - i), 0, 1) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) > 0.5 ? 0 : 1)}
              x={(t) =>
                14 *
                  ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                    max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
                    100) +
                size('tile-label').w / 2
              }
              y={(t) =>
                (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                  max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) -
                16 *
                  ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                    max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
                    100) -
                size('tile-label').h / 2
              }
            />
            <Text
              id="tile-label-on"
              text={label}
              font="Noto Sans SC"
              size={(t) =>
                (32 *
                  ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                    max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))))) /
                160
              }
              weight={800}
              lineHeight={1.448}
              color={onSignal}
              opacity={(t) => (clamp(1 - abs(active - i), 0, 1) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - activeAt) / 0.45, 0, 1)) > 0.5 ? 1 : 0)}
              x={(t) =>
                14 *
                  ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                    max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
                    100) +
                size('tile-label-on').w / 2
              }
              y={(t) =>
                (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                  max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) -
                16 *
                  ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                    max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
                    100) -
                size('tile-label-on').h / 2
              }
            />
          </Group>
        </Group>
      ))}
      {numbers.map((number, i) => (
        <Row
          id="tag"
          fill={tagBg}
          paddingTop={(t) =>
            2 *
            ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
              max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) /
              100)
          }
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
          opacity={(t) => (i < labels.length ? clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - i * 0.038) / 0.32, 0, 1)) * 1.6, 0, 1) : 0)}
        >
          <Text
            id="tag-text"
            text={number}
            font="IU Saira"
            size={(t) =>
              max(
                (24 *
                  ((boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) /
                    max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))))) /
                  160,
                20,
              )
            }
            weight={700}
            stretch={112}
            lineHeight={1.574}
            color={tagFg}
          />
        </Row>
      ))}
    </Group>
  </Group>
);
