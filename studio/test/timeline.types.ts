// Compile-only checks for the HTTP reply before timelineOf adapts it for display.
import { rpc } from '../api';

async function timelineQueries() {
  const overview = await rpc('timeline', { composition: 'teaser' });
  overview.tracks.flatMap((track) => track.parts.map((part) => part.element));
  // @ts-expect-error scenes are added by the Studio adapter
  void overview.scenes;
  const frame = await rpc('timeline', { composition: 'card', t: 0 });
  void frame.elements[0]?.center;
  // @ts-expect-error width on an inspected frame is under size
  void frame.width;
  const frames = await rpc('timeline', { composition: 'teaser', t: [0, '80f'] });
  frames.map((frame) => frame.t);
  const stretch = await rpc('timeline', { composition: 'teaser', t: 0, to: 1 });
  void stretch.elements[0]?.to;
  // @ts-expect-error a stretch has no single frame number
  void stretch.frame;
  const detail = await rpc('timeline', { composition: 'teaser', t: 0, element: 'headline' });
  if ('at' in detail && 'element' in detail.element) void detail.element.element.props;
  if ('at' in detail && 'tsx' in detail.element) void detail.element.tsx.attrs;
  // @ts-expect-error a clip overview cannot inspect a composition element
  void rpc('timeline', { reference: 'movie.mp4', element: 'headline' });
  // @ts-expect-error misspelled property
  void rpc('timeline', { composition: 'teaser', times: [0, 1] });
}
void timelineQueries;
