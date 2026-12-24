// Which of a project's files the Studio is told of when they are written (`{ file }` on /api/events), by an operation,
// an agent, live sync or another program: the desktop's server (server/http.ts) and the web version's in the tab
// (web/src/serve.ts) tell of the same ones.
import { isTsxPath } from '../core/tsx-tree.ts';
import { halfCopy } from './rel.ts';

/** A clip or picture replaced under the same name: the Studio draws again what uses it (media-state.ts mediaHeard),
 * with the stamp of the files it names, so frames kept of the old one go. A copy still being made (halfCopy,
 * `.partial`) or a hidden file is not. */
const mediaFile = (f: string) => f.startsWith('media/') && inPlace(f);
/** Not hidden, and not a copy still being made. */
const inPlace = (f: string) => !f.endsWith('.partial') && f.split('/').every((part) => !part.startsWith('.') && !halfCopy(part));
/** A page an <Html> element shows, or what it loads from beside it (`pages/ring.html`, `pages/ring/scene.js`). */
const pageFile = (f: string) => f.startsWith('pages/') && inPlace(f);

/** `f` is relative to the project, with `/` between its parts. A project component's code is drawn too
 * (components/<tag>/component.js). */
export const tellsStudio = (f: string) =>
  !f.startsWith('out/') &&
  (f.endsWith('.json') || f.startsWith('components/') || (f.startsWith('compositions/') && isTsxPath(f)) || mediaFile(f) || pageFile(f));
