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
