import ScreenCardScreen from './screen.tsx';

export const params = {
  src: { type: 'string', default: '', group: 'Picture' },
  look: { type: 'string', default: 'window', group: 'Look' },
  label: { type: 'string', default: 'FIG. 01  /  SCREEN', group: 'Text', translate: true },
  rec: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  scroll: { type: 'number', default: 0, min: 0, group: 'Picture' },
  fit: { type: 'string', default: 'width', group: 'Picture' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 960, group: 'Box' },
  boxH: { type: 'number', default: 600, group: 'Box' },
  imageW: { type: 'number', default: 1280, group: 'Picture' },
  imageH: { type: 'number', default: 800, group: 'Picture' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  panel: { type: 'color', default: 'light-dark(#FFFFFF, #222222)', group: 'Colour' },
  bar: { type: 'color', default: '#161616', group: 'Colour' },
  barText: { type: 'color', default: '#EDEDED', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Rect
      id="ground"
      fill={panel}
      h={(t) => boxH + (look === 'phone' ? 0 : max(1, look === 'phone' ? boxW / 390 : boxW / 1280))}
      stroke={ink}
      strokeWidth={(t) => (look === 'phone' ? 0 : max(1, look === 'phone' ? boxW / 390 : boxW / 1280))}
      w={(t) => boxW + (look === 'phone' ? 0 : max(1, look === 'phone' ? boxW / 390 : boxW / 1280))}
      x={(t) => boxW / 2}
      y={(t) => boxH / 2}
    />
    <Rect id="phone-body" fill={bar} h={(t) => boxH} w={(t) => boxW} when={look === 'phone'} x={(t) => boxW / 2} y={(t) => boxH / 2} />
    <ScreenCardScreen
      id="screen"
      boxH={boxH}
      boxW={boxW}
      clip={true}
      fit={fit}
      h={(t) =>
        boxH -
        (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) -
        (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) -
        2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)
      }
      imageH={imageH}
      imageW={imageW}
      look={look}
      panel={panel}
      scroll={scroll}
      src={src}
      w={(t) => boxW - 2 * (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)}
      x={(t) => (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)}
      y={(t) =>
        (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) +
        (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) +
        (look === 'phone' ? (look === 'phone' ? boxW / 390 : boxW / 1280) * 10 : 0)
      }
    />
    <Rect
      id="bar"
      fill={bar}
      h={(t) => (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4)}
      w={(t) => boxW}
      when={look !== 'phone'}
      x={(t) => boxW / 2}
      y={(t) => (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) / 2}
    />
    <Text
      id="label"
      color={barText}
      font="IU Saira"
      glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
      letterSpacing={0.14}
      size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
      split="chars"
      stretch={125}
      text={label}
      unitGlyph={(t, u, units) => {
        const k = clamp((t - 0.2) / 0.36, 0, 1);
        const settled = floor(units * k + 0.000001);
        const shown = -floor(-(units * min(1, k * 1.6)));
        const f = floor(floor(t * rate + 0.000001) / 2);
        return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(3 * 7919 + f, u - settled) * 40);
      }}
      upper={true}
      weight={600}
      when={look !== 'phone' && !empty(label)}
      x={(t) => (look === 'phone' ? boxW / 390 : boxW / 1280) * 28.8 + size('label').w / 2}
      y={(t) => (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) / 2}
    />
    <Row
      id="rec-row"
      align="center"
      when={look !== 'phone' && rec}
      x={(t) => boxW - (look === 'phone' ? boxW / 390 : boxW / 1280) * 28.8 - size('rec-row').w / 2}
      y={(t) => (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) / 2}
    >
      <Text
        id="rec-word"
        color={barText}
        font="IU Saira"
        letterSpacing={0.14}
        size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
        stretch={112}
        tabular={true}
        text="■ REC "
        upper={true}
        weight={600}
      />
      <Text
        id="rec-m1"
        color={barText}
        font="IU Saira"
        letterSpacing={0.14}
        size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
        stretch={112}
        tabular={true}
        text="{}"
        upper={true}
        value={(t) => floor(floor(max(0, t) / 60) / 10) % 10}
        weight={600}
      />
      <Text
        id="rec-m2"
        color={barText}
        font="IU Saira"
        letterSpacing={0.14}
        size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
        stretch={112}
        tabular={true}
        text="{}"
        upper={true}
        value={(t) => floor(max(0, t) / 60) % 10}
        weight={600}
      />
      <Text
        id="rec-colon"
        color={barText}
        font="IU Saira"
        letterSpacing={0.14}
        size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
        stretch={112}
        tabular={true}
        text=":"
        upper={true}
        weight={600}
      />
      <Text
        id="rec-s1"
        color={barText}
        font="IU Saira"
        letterSpacing={0.14}
        size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
        stretch={112}
        tabular={true}
        text="{}"
        upper={true}
        value={(t) => floor((floor(max(0, t)) % 60) / 10)}
        weight={600}
      />
      <Text
        id="rec-s2"
        color={barText}
        font="IU Saira"
        letterSpacing={0.14}
        size={(t) => 20 * max(1, max(look === 'phone' ? boxW / 390 : boxW / 1280, 0.6))}
        stretch={112}
        tabular={true}
        text="{}"
        upper={true}
        value={(t) => floor(max(0, t)) % 10}
        weight={600}
      />
    </Row>
    <Rect
      id="strip-0"
      fill="#FF00F0"
      h={(t) => (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8))}
      w={(t) => boxW / 3 + 0.5}
      when={look !== 'phone'}
      x={(t) => (boxW * 1) / 6}
      y={(t) =>
        (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) +
        (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) / 2
      }
    />
    <Rect
      id="strip-1"
      fill={signal}
      h={(t) => (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8))}
      w={(t) => boxW / 3 + 0.5}
      when={look !== 'phone'}
      x={(t) => (boxW * 3) / 6}
      y={(t) =>
        (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) +
        (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) / 2
      }
    />
    <Rect
      id="strip-2"
      fill="#00FFA2"
      h={(t) => (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8))}
      w={(t) => boxW / 3 + 0.5}
      when={look !== 'phone'}
      x={(t) => (boxW * 5) / 6}
      y={(t) =>
        (look === 'phone' ? 0 : (look === 'phone' ? boxW / 390 : boxW / 1280) * 54.4) +
        (look === 'phone' ? 0 : max(2, (look === 'phone' ? boxW / 390 : boxW / 1280) * 4.8)) / 2
      }
    />
  </Group>
);
