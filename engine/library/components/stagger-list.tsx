// <stagger-list> (examples/components/components/stagger-list): rows that enter one after another on M3E's expressive
// spatial spring, and a selection that moves between them (the layer keyframes `selected`, on any spring). Each row's
// avatar is a rounded square that turns into a circle, and a quarter, when its row is picked. Rows are 132 px apart
// from the top of its box (`boxW` × `boxH`, centred where it is placed), each as wide as the box.
import StaggerListList from './stagger-list/list.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4.5}};

export const params = {
  items: { type: 'list', default: ['Write a component', 'Keyframe its props', 'Lint and preview', 'Render the video'], group: 'Text', translate: true },
  delay: { type: 'number', default: 0.4, min: 0, group: 'Timing' },
  each: { type: 'number', default: 0.08, min: 0, group: 'Timing' },
  selected: { type: 'number', default: 0, group: 'Look' },
  boxW: { type: 'number', default: 900, min: 0, group: 'Box' },
  boxH: { type: 'number', default: 516, min: 0, group: 'Box' },
};

export default () => (
  <Group id="root">
    <StaggerListList id="list" boxW={boxW} delay={delay} each={each} items={items} selected={selected} x={(t) => -boxW / 2} y={(t) => -boxH / 2} />
  </Group>
);
