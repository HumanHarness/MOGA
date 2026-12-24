// <loading-indicator> (packages/m3e/m3e-loading-indicator), written by generate/m3e-ui.ts: M3 Expressive's loader,
// a shape that morphs through seven shapes (soft-burst, cookie-9, pentagon, pill, sunny, cookie-4, oval) while it spins, each morph landing on a spring.
// `phase` is seconds on its own loop (keyframe it linearly with time); below 0 it is the layer's own time. `contained`
// sits it on a primary-container disc. The shapes are the stage's 120-point outlines in one <Morph> (the eighth child
// is the first again, so the loop closes); `size` is in dp, scaled by `zoom`.
import LoadingIndicatorLoadingIndicator from './loading-indicator/loading-indicator.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4}};

export const params = {
  phase: { type: 'number', default: -1, group: 'Timing' },
  contained: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  size: { type: 'number', default: 48, min: 0, group: 'Look' },
  color: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="root">
    <LoadingIndicatorLoadingIndicator id="loading-indicator" color={color} contained={contained} phase={phase} scale={zoom} size={size} />
  </Group>
);
