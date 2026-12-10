// Compile-only tests run by pnpm typecheck.
import { requestOperation } from '../studio/operation-client.ts';

async function elementParams(base: string) {
  const body = await (await requestOperation(base, 'element_params', { composition: 'main', element: 'title' })).json();
  if (body.ok) {
    body.result.params.map((p) => p.name);
    // @ts-expect-error the service has no such result field
    void body.result.parameters;
  }
  // @ts-expect-error element is required
  void requestOperation(base, 'element_params', { composition: 'main' });
  // @ts-expect-error the operation name must exist
  void requestOperation(base, 'element_param', { composition: 'main', element: 'title' });
}
void elementParams;

async function library(base: string) {
  const listing = await (await requestOperation(base, 'browse', { scope: 'here', kind: ['asset'], sort: 'name' })).json();
  if (listing.ok) {
    listing.result.folders.map((folder) => folder.path);
    // @ts-expect-error a library row has a name
    listing.result.items.map((item) => item.filename);
  }
  // @ts-expect-error only local library scopes go to browse
  void requestOperation(base, 'browse', { scope: 'cloud' });
  // @ts-expect-error moving a folder requires its destination
  void requestOperation(base, 'rename_folder', { folder: 'cards' });
}
void library;

function invalidFrameQueries(base: string) {
  // @ts-expect-error a stretch starts at one time
  void requestOperation(base, 'elements_at', { composition: 'teaser', t: [0, 1], to: 2 });
  // @ts-expect-error a frame query needs a composition or an asset
  void requestOperation(base, 'elements_at', { t: 0 });
  // @ts-expect-error nearest elements are ranked on one frame
  void requestOperation(base, 'elements_at', { asset: 'card', t: 0, to: 1, near: ['title'] });
}
void invalidFrameQueries;

async function judgedExamples(base: string) {
  const said = { verdict: 'good', note: 'The title lands on the beat' } as const;
  const region = { x: 1, y: 2, w: 10, h: 20 };
  const mark = await (
    await requestOperation(base, 'mark_example', {
      ...said,
      scope: 'element',
      composition: 'main',
      element: 'title',
      from: 1,
      to: 2,
      message: 'Keep the title',
    })
  ).json();
  if (mark.ok) {
    mark.result.verdict.toUpperCase();
    mark.result.layer?.toLowerCase();
    // @ts-expect-error listing supplies the address
    void mark.result.address;
    // @ts-expect-error only get_example returns the snapshot
    void mark.result.snapshot;
    // @ts-expect-error the stored element id is called layer
    void mark.result.element;
  }
  void requestOperation(base, 'mark_example', { ...said, scope: 'asset', asset: 'title' });
  void requestOperation(base, 'mark_example', { ...said, scope: 'reference', reference: 'media/film.mp4', from: 1, to: 2, region });
  void requestOperation(base, 'mark_example', { ...said, scope: 'frame', composition: 'main', t: 0, elements: ['title'], region });
  // @ts-expect-error a verdict needs words
  void requestOperation(base, 'mark_example', { verdict: 'bad', scope: 'composition', composition: 'main' });
  // @ts-expect-error an element judgement needs the element
  void requestOperation(base, 'mark_example', { ...said, scope: 'element', composition: 'main' });
  // @ts-expect-error a track judgement needs the track
  void requestOperation(base, 'mark_example', { ...said, scope: 'track', composition: 'main' });
  // @ts-expect-error a reference judgement needs the video path
  void requestOperation(base, 'mark_example', { ...said, scope: 'reference', composition: 'main' });
  // @ts-expect-error an asset judgement names only an asset
  void requestOperation(base, 'mark_example', { ...said, scope: 'asset', asset: 'title', composition: 'main' });
  // @ts-expect-error a circled frame needs a complete rectangle
  void requestOperation(base, 'mark_example', { ...said, scope: 'frame', composition: 'main', region: { x: 0, y: 0 } });
  const removed = await (await requestOperation(base, 'remove_example', { id: 'x1234', basis: ['taste'] })).json();
  if (removed.ok) {
    removed.result.removed.toLowerCase();
    // @ts-expect-error removal returns only the removed id
    void removed.result.id;
  }
  // @ts-expect-error removal needs an id
  void requestOperation(base, 'remove_example', {});
}
void judgedExamples;
