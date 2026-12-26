// Compile-only cases for the Studio call signatures.
import { rpc } from '../api';

async function frameQueries() {
  const frame = await rpc('elements_at', { composition: 'teaser', t: '80f' });
  frame.elements.map((e) => e.box);
  // @ts-expect-error only a stretch reports its end
  void frame.to;
  const frames = await rpc('elements_at', { composition: 'card', t: [0, 1] });
  frames.map((f) => f.frame);
  // @ts-expect-error a list of frame results has no elements property
  void frames.elements;
  const stretch = await rpc('elements_at', { composition: 'teaser', t: 1, to: 2 });
  stretch.elements.map((e) => e.boxTo);
  // @ts-expect-error a stretch has no single frame number
  void stretch.frame;
}
void frameQueries;
