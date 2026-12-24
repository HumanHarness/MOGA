// <section-head> (examples/industrial-ui/components/section-head): the name of a section or a rule, as a development
// manual prints it. A huge wide number (its digits rolling up into place one after another, or drawn hollow and filled
// from the bottom like a gauge: `entrance` fill), a `//` eyebrow, a wide upper-case English title over a bold Chinese
// one, and a line of body text; any part can be left empty. `mark` lays the accent behind a few words of the Chinese
// title or the body (`markOn`, which the converter works out), wiping in once the words have landed. Three layouts:
// stack (number above the words), side (number to the left, words beside it) and text (no number). Anchored at the top
// left of its box (`boxW` × `boxH`, which the converter passes), drawn at `zoom` (the stage's `scale`); a label never goes under 20 px.
//
// The number is measured once out of the layout and drawn over its slot, so it can roll, wipe and fill without moving
// the words. Generated: both layouts write the words out once each.
// prettier-ignore
export const meta = {"preview":{"duration":2.5}};
export const params = {
  number: { type: 'string', default: '01', group: 'Text' },
  eyebrow: { type: 'string', default: '// RULE 01', group: 'Text', translate: true },
  title: { type: 'string', default: 'ONE ACCENT', group: 'Text', translate: true },
  cn: { type: 'string', default: '使用唯一强调色', group: 'Text', translate: true },
  body: { type: 'string', default: '', group: 'Text', translate: true },
  mark: { type: 'string', default: '', group: 'Text', translate: true },
  markOn: { type: 'string', default: 'body', group: 'Text' },
  layout: { type: 'string', default: 'stack', group: 'Look' },
  bodyStyle: { type: 'string', default: 'plain', group: 'Look' },
  outline: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  entrance: { type: 'string', default: 'roll', group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.1, group: 'Look' },
  exit: { type: 'string', default: 'wipe', group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 1000, group: 'Box' },
  boxH: { type: 'number', default: 300, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  bodyColor: { type: 'color', default: 'light-dark(#5C5C5C, #A3A3A3)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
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
      <Group id="scaled" scale={zoom}>
        <Text
          id="num-measure"
          when={layout !== 'text' && !empty(number)}
          text={number}
          font="IU Saira"
          size={layout === 'side' ? 340 : 190}
          weight={800}
          lineHeight={0.8}
          stretch={125}
          tabular
          opacity={0}
        />
        <Column id="root" when={layout !== 'side'} align="start" gap={40} x={(t) => size('root').w / 2} y={(t) => size('root').h / 2}>
          <Rect
            id="num-slot"
            when={layout !== 'text' && !empty(number)}
            w={(t) => size('num-measure').w}
            h={(t) => size('num-measure').h + (layout === 'side' ? 340 : 190) * 0.08}
          />
          <Column id="words" align="start">
            <Text
              id="eyebrow"
              when={!empty(eyebrow)}
              text={eyebrow}
              font="IU Saira"
              size={(t) => max(24, 20 / zoom)}
              weight={600}
              letterSpacing={0.14}
              lineHeight={1.574}
              color={ink}
              stretch={125}
              upper
              split="chars"
              glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
              unitGlyph={(t, u, units) => {
                const k = clamp((t - 0.1) / 0.36, 0, 1);
                const settled = floor(units * k + 0.000001);
                const shown = -floor(-(units * min(1, k * 1.6)));
                const f = floor(floor(t * rate + 0.000001) / 2);
                return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(11 * 7919 + f, u - settled) * 40);
              }}
            />
            <Rect id="eyebrow-gap" when={!empty(eyebrow)} w={0} h={layout === 'text' ? 10 : 12} />
            <Text
              id="title"
              when={!empty(title)}
              text={title}
              font="IU Saira"
              size={(t) => (layout === 'stack' ? max(28, 20 / zoom) : 44)}
              weight={700}
              letterSpacing={0.02}
              lineHeight={1.1}
              color={ink}
              stretch={125}
              split="chars"
              glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
              unitGlyph={(t, u, units) => {
                const k = clamp((t - 0.16) / 0.36, 0, 1);
                const settled = floor(units * k + 0.000001);
                const shown = -floor(-(units * min(1, k * 1.6)));
                const f = floor(floor(t * rate + 0.000001) / 2);
                return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(13 * 7919 + f, u - settled) * 40);
              }}
            />
            <Rect id="title-gap" when={!empty(title)} w={0} h={6} />
            <Column
              id="cn-clip"
              when={!empty(cn)}
              align="start"
              clip
              w={(t) => {
                const kc = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.22) / 0.34, 0, 1));
                return kc * size('cn').w;
              }}
            >
              <Text
                id="cn"
                text={cn}
                font="Noto Sans SC"
                size={layout === 'text' ? 120 : 76}
                weight={900}
                lineHeight={1.18}
                color={ink}
                mark={mark}
                markColor={signal}
                markStyle="fill"
                markText={onSignal}
                markProgress={(t) => (markOn === 'cn' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
                x={(t) => {
                  const kc = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.22) / 0.34, 0, 1));
                  return (1 - kc) * -18;
                }}
              />
            </Column>
            <Rect id="body-gap" when={!empty(body) && bodyStyle !== 'bold'} w={0} h={30} />
            <Text
              id="body"
              when={!empty(body) && bodyStyle !== 'bold'}
              text={body}
              font="Noto Sans SC"
              size={32}
              weight={400}
              lineHeight={1.6}
              color={bodyColor}
              mark={mark}
              markColor={signal}
              markStyle="fill"
              markText={onSignal}
              markProgress={(t) => (markOn === 'body' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
              opacity={(t) => {
                const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
                return kb;
              }}
              y={(t) => {
                const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
                return (1 - kb) * 8;
              }}
            />
            <Rect id="body-gap-bold" when={!empty(body) && bodyStyle === 'bold'} w={0} h={4} />
            <Text
              id="body-bold"
              when={!empty(body) && bodyStyle === 'bold'}
              text={body}
              font="Noto Sans SC"
              size={44}
              weight={800}
              lineHeight={1.6}
              color={bodyColor}
              mark={mark}
              markColor={signal}
              markStyle="fill"
              markText={onSignal}
              markProgress={(t) => (markOn === 'body' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
              opacity={(t) => {
                const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
                return kb;
              }}
              y={(t) => {
                const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
                return (1 - kb) * 8;
              }}
            />
          </Column>
        </Column>
        <Row id="root-side" when={layout === 'side'} align="center" gap={64} x={(t) => size('root-side').w / 2} y={(t) => size('root-side').h / 2}>
          <Rect
            id="num-slot-side"
            when={layout !== 'text' && !empty(number)}
            w={(t) => size('num-measure').w}
            h={(t) => size('num-measure').h + (layout === 'side' ? 340 : 190) * 0.08}
          />
          <Column id="words-side" align="start">
            <Text
              id="eyebrow-side"
              when={!empty(eyebrow)}
              text={eyebrow}
              font="IU Saira"
              size={(t) => max(24, 20 / zoom)}
              weight={600}
              letterSpacing={0.14}
              lineHeight={1.574}
              color={ink}
              stretch={125}
              upper
              split="chars"
              glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
              unitGlyph={(t, u, units) => {
                const k = clamp((t - 0.1) / 0.36, 0, 1);
                const settled = floor(units * k + 0.000001);
                const shown = -floor(-(units * min(1, k * 1.6)));
                const f = floor(floor(t * rate + 0.000001) / 2);
                return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(11 * 7919 + f, u - settled) * 40);
              }}
            />
            <Rect id="eyebrow-gap-side" when={!empty(eyebrow)} w={0} h={12} />
            <Text
              id="title-side"
              when={!empty(title)}
              text={title}
              font="IU Saira"
              size={44}
              weight={700}
              letterSpacing={0.02}
              lineHeight={1.1}
              color={ink}
              stretch={125}
              split="chars"
              glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
              unitGlyph={(t, u, units) => {
                const k = clamp((t - 0.16) / 0.36, 0, 1);
                const settled = floor(units * k + 0.000001);
                const shown = -floor(-(units * min(1, k * 1.6)));
                const f = floor(floor(t * rate + 0.000001) / 2);
                return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(13 * 7919 + f, u - settled) * 40);
              }}
            />
            <Rect id="title-gap-side" when={!empty(title)} w={0} h={8} />
            <Column
              id="cn-clip-side"
              when={!empty(cn)}
              align="start"
              clip
              w={(t) => {
                const kc = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.22) / 0.34, 0, 1));
                return kc * size('cn-side').w;
              }}
            >
              <Text
                id="cn-side"
                text={cn}
                font="Noto Sans SC"
                size={76}
                weight={900}
                lineHeight={1.18}
                color={ink}
                mark={mark}
                markColor={signal}
                markStyle="fill"
                markText={onSignal}
                markProgress={(t) => (markOn === 'cn' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
                x={(t) => {
                  const kc = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.22) / 0.34, 0, 1));
                  return (1 - kc) * -18;
                }}
              />
            </Column>
            <Rect id="body-gap-side" when={!empty(body) && bodyStyle !== 'bold'} w={0} h={22} />
            <Text
              id="body-side"
              when={!empty(body) && bodyStyle !== 'bold'}
              text={body}
              font="Noto Sans SC"
              size={32}
              weight={400}
              lineHeight={1.6}
              color={bodyColor}
              mark={mark}
              markColor={signal}
              markStyle="fill"
              markText={onSignal}
              markProgress={(t) => (markOn === 'body' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
              opacity={(t) => {
                const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
                return kb;
              }}
              y={(t) => {
                const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
                return (1 - kb) * 8;
              }}
            />
            <Rect id="body-gap-bold-side" when={!empty(body) && bodyStyle === 'bold'} w={0} h={4} />
            <Text
              id="body-bold-side"
              when={!empty(body) && bodyStyle === 'bold'}
              text={body}
              font="Noto Sans SC"
              size={44}
              weight={800}
              lineHeight={1.6}
              color={bodyColor}
              mark={mark}
              markColor={signal}
              markStyle="fill"
              markText={onSignal}
              markProgress={(t) => (markOn === 'body' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
              opacity={(t) => {
                const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
                return kb;
              }}
              y={(t) => {
                const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
                return (1 - kb) * 8;
              }}
            />
          </Column>
        </Row>
        <Group
          id="num"
          when={layout !== 'text' && !empty(number)}
          x={(t) => size('num-measure').w / 2}
          y={(t) =>
            (layout === 'side' ? (size('root-side').h - size('num-measure').h - (layout === 'side' ? 340 : 190) * 0.08) / 2 : 0) +
            (layout === 'side' ? 340 : 190) * 0.04 +
            size('num-measure').h / 2
          }
        >
          <Text
            id="num-roll"
            when={entrance !== 'fill'}
            text={number}
            font="IU Saira"
            size={layout === 'side' ? 340 : 190}
            weight={800}
            lineHeight={0.8}
            stretch={125}
            tabular
            color={ink}
            split="chars"
            unitMask
            unitY={(t, u, units) => (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - u * 0.045) / 0.42, 0, 1))) * 0.84 * (layout === 'side' ? 340 : 190)}
          />
          <Group
            id="num-hollow"
            when={entrance === 'fill'}
            clip
            x={(t) => -size('num-measure').w / 2}
            y={(t) => -size('num-measure').h}
            h={(t) => 2 * size('num-measure').h}
            w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.3, 0, 1)) * size('num-measure').w}
          >
            <Text
              id="num-hollow-text"
              text={number}
              font="IU Saira"
              size={layout === 'side' ? 340 : 190}
              weight={800}
              lineHeight={0.8}
              stretch={125}
              tabular
              color={ink}
              opacity={0.35}
              x={(t) => size('num-measure').w / 2}
              y={(t) => size('num-measure').h}
            />
          </Group>
          <Group
            id="num-fill"
            when={entrance === 'fill'}
            clip
            x={(t) => -size('num-measure').w}
            y={(t) =>
              -size('num-measure').h / 2 -
              (layout === 'side' ? 340 : 190) * 0.04 +
              (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.35) / 0.5, 0, 1))) * (size('num-measure').h + (layout === 'side' ? 340 : 190) * 0.08)
            }
            w={(t) => 2 * size('num-measure').w}
            h={(t) => 2 * size('num-measure').h}
          >
            <Text
              id="num-fill-text"
              text={number}
              font="IU Saira"
              size={layout === 'side' ? 340 : 190}
              weight={800}
              lineHeight={0.8}
              stretch={125}
              tabular
              color={ink}
              x={(t) => size('num-measure').w}
              y={(t) =>
                size('num-measure').h / 2 +
                (layout === 'side' ? 340 : 190) * 0.04 -
                (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.35) / 0.5, 0, 1))) * (size('num-measure').h + (layout === 'side' ? 340 : 190) * 0.08)
              }
            />
          </Group>
        </Group>
      </Group>
    </Group>
  </Group>
);
