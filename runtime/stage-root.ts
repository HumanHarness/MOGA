// Where the stage's own routes are (/media/…, /baked/…, /api/pages): beside the folder its pages and workers lie in
// (<root>/runtime/). It is not always the root of the origin: `moga serve` answers below its key and a project's
// /p/<id> (server/serve-key.ts, server/http.ts).
/** The stage's root, as an address that ends in a slash. */
export const stageRoot = () => new URL('../', typeof document === 'undefined' ? location.href : document.baseURI).href;
/** The address of `/media/x` and the like below the stage's root. */
export const atRoot = (path: string, root = stageRoot()) => new URL(path.replace(/^\.?\//, ''), root).href;
