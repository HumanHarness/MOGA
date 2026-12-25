// <list> (packages/m3e/m3e-list), written by generate/m3e-ui.ts: M3 Expressive's segmented list, up to 4 rows. Each
// row has an icon (a Lucide name), a headline and a supporting line (the stage's "icon|headline|supporting" row, as
// `icon1`, `headline1`, `line1` …; a row with no headline is left out); a selected row rounds its corners fully and
// turns secondary-container, its icon tile turning primary. `active` is the selected row from 0 (keyframe it to move
// the selection; between two rows both are half selected); below 0 the second row is selected at 1 s on the layer's
// own clock.
import ListList from './list/list.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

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
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="root">
    <ListList
      id="list"
      active={active}
      headline1={headline1}
      headline2={headline2}
      headline3={headline3}
      headline4={headline4}
      icon1={icon1}
      icon2={icon2}
      icon3={icon3}
      icon4={icon4}
      line1={line1}
      line2={line2}
      line3={line3}
      line4={line4}
      scale={zoom}
      segmented={segmented}
      width={width}
    />
  </Group>
);
