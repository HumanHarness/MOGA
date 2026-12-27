import type { App } from 'nsh/test';

/** The seed can open on any composition. Wait for its timeline independently of the preview and tab layout. */
export async function openTimeline(app: App, composition: 'cut' | 'timed') {
  // a project just read opens a composition, whose clock this is: until then the palette has none to list
  await app.waitFor('id:clock', { timeout: 30000 });
  await app.press('id:rail-search');
  await app.type('id:palette-input', composition);
  const row = `id:palette-row-composition:${composition}`;
  await app.waitFor(row, { timeout: 5000 });
  await app.press(row);
  if (!app.shows('id:timeline-ruler')) await app.press('id:rail-timeline');
  await app.waitFor(composition === 'cut' ? 'id:timeline-clip-v2/title' : 'id:timeline-clip-intro', { timeout: 10000 });
  await app.wait(600);
}
