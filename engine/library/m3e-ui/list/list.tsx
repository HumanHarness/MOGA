import ListRow1 from './row-1.tsx';
import ListRow2 from './row-2.tsx';
import ListRow3 from './row-3.tsx';
import ListRow4 from './row-4.tsx';

export const params = {
  icon1: { type: 'string', default: 'bot', group: 'Row 1' },
  headline1: { type: 'string', default: '托布', group: 'Row 1', translate: true },
  line1: { type: 'string', default: '总管 · 在线', group: 'Row 1', translate: true },
  icon2: { type: 'string', default: 'compass', group: 'Row 2' },
  headline2: { type: 'string', default: '架构师', group: 'Row 2', translate: true },
  line2: { type: 'string', default: '正在评审 PR', group: 'Row 2', translate: true },
  icon3: { type: 'string', default: 'flask-conical', group: 'Row 3' },
  headline3: { type: 'string', default: '测试工程师', group: 'Row 3', translate: true },
  line3: { type: 'string', default: '跑完 128 个用例', group: 'Row 3', translate: true },
  icon4: { type: 'string', default: '', group: 'Row 4' },
  headline4: { type: 'string', default: '', group: 'Row 4', translate: true },
  line4: { type: 'string', default: '', group: 'Row 4', translate: true },
  active: { type: 'number', default: -1, min: -1, group: 'State' },
  width: { type: 'number', default: 320, min: 0, group: 'Look' },
  segmented: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <ListRow1
      id="row-1"
      active={active}
      headline1={headline1}
      icon1={icon1}
      line1={line1}
      segmented={segmented}
      when={!empty(headline1)}
      width={width}
      y={(t) =>
        -(
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1)) * 72 +
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) - 1) * (segmented > 0.5 ? 2 : 0)
        ) /
          2 +
        0 * (72 + (segmented > 0.5 ? 2 : 0)) +
        36
      }
    />
    <ListRow2
      id="row-2"
      active={active}
      headline1={headline1}
      headline2={headline2}
      headline3={headline3}
      headline4={headline4}
      icon2={icon2}
      line2={line2}
      segmented={segmented}
      when={!empty(headline2)}
      width={width}
      y={(t) =>
        -(
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1)) * 72 +
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) - 1) * (segmented > 0.5 ? 2 : 0)
        ) /
          2 +
        1 * (72 + (segmented > 0.5 ? 2 : 0)) +
        36
      }
    />
    <ListRow3
      id="row-3"
      active={active}
      headline1={headline1}
      headline2={headline2}
      headline3={headline3}
      headline4={headline4}
      icon3={icon3}
      line3={line3}
      segmented={segmented}
      when={!empty(headline3)}
      width={width}
      y={(t) =>
        -(
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1)) * 72 +
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) - 1) * (segmented > 0.5 ? 2 : 0)
        ) /
          2 +
        2 * (72 + (segmented > 0.5 ? 2 : 0)) +
        36
      }
    />
    <ListRow4
      id="row-4"
      active={active}
      headline1={headline1}
      headline2={headline2}
      headline3={headline3}
      headline4={headline4}
      icon4={icon4}
      line4={line4}
      segmented={segmented}
      when={!empty(headline4)}
      width={width}
      y={(t) =>
        -(
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1)) * 72 +
          ((empty(headline1) ? 0 : 1) + (empty(headline2) ? 0 : 1) + (empty(headline3) ? 0 : 1) + (empty(headline4) ? 0 : 1) - 1) * (segmented > 0.5 ? 2 : 0)
        ) /
          2 +
        3 * (72 + (segmented > 0.5 ? 2 : 0)) +
        36
      }
    />
  </Group>
);
