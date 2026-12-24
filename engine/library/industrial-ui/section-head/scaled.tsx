import SectionHeadNum from './num.tsx';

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
  entrance: { type: 'string', default: 'roll', group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.1, group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  bodyColor: { type: 'color', default: 'light-dark(#5C5C5C, #A3A3A3)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
};

export default () => (
  <Group id="root-2">
    <Text
      id="num-measure"
      font="IU Saira"
      lineHeight={0.8}
      opacity={0}
      size={layout === 'side' ? 340 : 190}
      stretch={125}
      tabular={true}
      text={number}
      weight={800}
      when={layout !== 'text' && !empty(number)}
    />
    <Column id="root" align="start" gap={40} when={layout !== 'side'} x={(t) => size('root').w / 2} y={(t) => size('root').h / 2}>
      <Rect
        id="num-slot"
        h={(t) => size('num-measure').h + (layout === 'side' ? 340 : 190) * 0.08}
        w={(t) => size('num-measure').w}
        when={layout !== 'text' && !empty(number)}
      />
      <Column id="words" align="start">
        <Text
          id="eyebrow"
          color={ink}
          font="IU Saira"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          letterSpacing={0.14}
          lineHeight={1.574}
          size={(t) => max(24, 20 / zoom)}
          split="chars"
          stretch={125}
          text={eyebrow}
          unitGlyph={(t, u, units) => {
            const k = clamp((t - 0.1) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(11 * 7919 + f, u - settled) * 40);
          }}
          upper={true}
          weight={600}
          when={!empty(eyebrow)}
        />
        <Rect id="eyebrow-gap" h={layout === 'text' ? 10 : 12} w={0} when={!empty(eyebrow)} />
        <Text
          id="title"
          color={ink}
          font="IU Saira"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          letterSpacing={0.02}
          lineHeight={1.1}
          size={(t) => (layout === 'stack' ? max(28, 20 / zoom) : 44)}
          split="chars"
          stretch={125}
          text={title}
          unitGlyph={(t, u, units) => {
            const k = clamp((t - 0.16) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(13 * 7919 + f, u - settled) * 40);
          }}
          weight={700}
          when={!empty(title)}
        />
        <Rect id="title-gap" h={6} w={0} when={!empty(title)} />
        <Column
          id="cn-clip"
          align="start"
          clip={true}
          w={(t) => {
            const kc = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.22) / 0.34, 0, 1));
            return kc * size('cn').w;
          }}
          when={!empty(cn)}
        >
          <Text
            id="cn"
            color={ink}
            font="Noto Sans SC"
            lineHeight={1.18}
            mark={mark}
            markColor={signal}
            markProgress={(t) => (markOn === 'cn' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
            markStyle="fill"
            markText={onSignal}
            size={layout === 'text' ? 120 : 76}
            text={cn}
            weight={900}
            x={(t) => {
              const kc = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.22) / 0.34, 0, 1));
              return (1 - kc) * -18;
            }}
          />
        </Column>
        <Rect id="body-gap" h={30} w={0} when={!empty(body) && bodyStyle !== 'bold'} />
        <Text
          id="body"
          color={bodyColor}
          font="Noto Sans SC"
          lineHeight={1.6}
          mark={mark}
          markColor={signal}
          markProgress={(t) => (markOn === 'body' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
          markStyle="fill"
          markText={onSignal}
          opacity={(t) => {
            const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
            return kb;
          }}
          size={32}
          text={body}
          weight={400}
          when={!empty(body) && bodyStyle !== 'bold'}
          y={(t) => {
            const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
            return (1 - kb) * 8;
          }}
        />
        <Rect id="body-gap-bold" h={4} w={0} when={!empty(body) && bodyStyle === 'bold'} />
        <Text
          id="body-bold"
          color={bodyColor}
          font="Noto Sans SC"
          lineHeight={1.6}
          mark={mark}
          markColor={signal}
          markProgress={(t) => (markOn === 'body' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
          markStyle="fill"
          markText={onSignal}
          opacity={(t) => {
            const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
            return kb;
          }}
          size={44}
          text={body}
          weight={800}
          when={!empty(body) && bodyStyle === 'bold'}
          y={(t) => {
            const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
            return (1 - kb) * 8;
          }}
        />
      </Column>
    </Column>
    <Row id="root-side" align="center" gap={64} when={layout === 'side'} x={(t) => size('root-side').w / 2} y={(t) => size('root-side').h / 2}>
      <Rect
        id="num-slot-side"
        h={(t) => size('num-measure').h + (layout === 'side' ? 340 : 190) * 0.08}
        w={(t) => size('num-measure').w}
        when={layout !== 'text' && !empty(number)}
      />
      <Column id="words-side" align="start">
        <Text
          id="eyebrow-side"
          color={ink}
          font="IU Saira"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          letterSpacing={0.14}
          lineHeight={1.574}
          size={(t) => max(24, 20 / zoom)}
          split="chars"
          stretch={125}
          text={eyebrow}
          unitGlyph={(t, u, units) => {
            const k = clamp((t - 0.1) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(11 * 7919 + f, u - settled) * 40);
          }}
          upper={true}
          weight={600}
          when={!empty(eyebrow)}
        />
        <Rect id="eyebrow-gap-side" h={12} w={0} when={!empty(eyebrow)} />
        <Text
          id="title-side"
          color={ink}
          font="IU Saira"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          letterSpacing={0.02}
          lineHeight={1.1}
          size={44}
          split="chars"
          stretch={125}
          text={title}
          unitGlyph={(t, u, units) => {
            const k = clamp((t - 0.16) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(13 * 7919 + f, u - settled) * 40);
          }}
          weight={700}
          when={!empty(title)}
        />
        <Rect id="title-gap-side" h={8} w={0} when={!empty(title)} />
        <Column
          id="cn-clip-side"
          align="start"
          clip={true}
          w={(t) => {
            const kc = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.22) / 0.34, 0, 1));
            return kc * size('cn-side').w;
          }}
          when={!empty(cn)}
        >
          <Text
            id="cn-side"
            color={ink}
            font="Noto Sans SC"
            lineHeight={1.18}
            mark={mark}
            markColor={signal}
            markProgress={(t) => (markOn === 'cn' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
            markStyle="fill"
            markText={onSignal}
            size={76}
            text={cn}
            weight={900}
            x={(t) => {
              const kc = ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.22) / 0.34, 0, 1));
              return (1 - kc) * -18;
            }}
          />
        </Column>
        <Rect id="body-gap-side" h={22} w={0} when={!empty(body) && bodyStyle !== 'bold'} />
        <Text
          id="body-side"
          color={bodyColor}
          font="Noto Sans SC"
          lineHeight={1.6}
          mark={mark}
          markColor={signal}
          markProgress={(t) => (markOn === 'body' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
          markStyle="fill"
          markText={onSignal}
          opacity={(t) => {
            const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
            return kb;
          }}
          size={32}
          text={body}
          weight={400}
          when={!empty(body) && bodyStyle !== 'bold'}
          y={(t) => {
            const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
            return (1 - kb) * 8;
          }}
        />
        <Rect id="body-gap-bold-side" h={4} w={0} when={!empty(body) && bodyStyle === 'bold'} />
        <Text
          id="body-bold-side"
          color={bodyColor}
          font="Noto Sans SC"
          lineHeight={1.6}
          mark={mark}
          markColor={signal}
          markProgress={(t) => (markOn === 'body' ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.55) / 0.45, 0, 1)) : 0)}
          markStyle="fill"
          markText={onSignal}
          opacity={(t) => {
            const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
            return kb;
          }}
          size={44}
          text={body}
          weight={800}
          when={!empty(body) && bodyStyle === 'bold'}
          y={(t) => {
            const kb = ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.34) / 0.4, 0, 1));
            return (1 - kb) * 8;
          }}
        />
      </Column>
    </Row>
    <SectionHeadNum
      id="num"
      entrance={entrance}
      ink={ink}
      layout={layout}
      numMeasureH={(t) => size('num-measure').h}
      numMeasureW={(t) => size('num-measure').w}
      number={number}
      when={layout !== 'text' && !empty(number)}
      x={(t) => size('num-measure').w / 2}
      y={(t) =>
        (layout === 'side' ? (size('root-side').h - size('num-measure').h - (layout === 'side' ? 340 : 190) * 0.08) / 2 : 0) +
        (layout === 'side' ? 340 : 190) * 0.04 +
        size('num-measure').h / 2
      }
    />
  </Group>
);
