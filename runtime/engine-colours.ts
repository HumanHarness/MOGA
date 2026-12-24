// What the project says its files were recorded in (library/media.json `colour`), told to an engine that cannot read
// the project itself: a web engine reads its clips through its driver, so the driver hears each interpretation
// (`interpret`) and hands those clips' frames in as their own planes. A native engine reads the table itself; telling it
// too says the same thing. Only what changed since an engine last heard is sent, since each change lets go of the clip.

/** What each engine was last told, by file path; dropped with the engine. */
const told = new WeakMap<object, Map<string, string>>();

/** The `interpret` requests that bring `engine` to `colours` (path → interpretation id): new and changed files, and
 * null for files it was told about that the project no longer names. Records them as told. */
export function colourChanges(engine: object, colours: Record<string, string>): { op: 'interpret'; src: string; colour: string | null }[] {
  let was = told.get(engine);
  if (!was) told.set(engine, (was = new Map()));
  const out: { op: 'interpret'; src: string; colour: string | null }[] = [];
  for (const [src, colour] of Object.entries(colours)) {
    if (was.get(src) === colour) continue;
    was.set(src, colour);
    out.push({ op: 'interpret', src, colour });
  }
  for (const src of was.keys()) {
    if (src in colours) continue;
    was.delete(src);
    out.push({ op: 'interpret', src, colour: null });
  }
  return out;
}

/** What each engine was last told of the working space, as JSON. */
const workingTold = new WeakMap<object, string>();

/** The `working` request that brings `engine` to the project's working space, or null when it has it already. A new
 * engine starts in BT.709's, so a project without one sends nothing. */
export function workingChange(engine: object, fromBt709: number[][] | null): { op: 'working'; fromBt709: number[][] | null } | null {
  const key = JSON.stringify(fromBt709);
  if ((workingTold.get(engine) ?? 'null') === key) return null;
  workingTold.set(engine, key);
  return { op: 'working', fromBt709 };
}

/** A project's colour configuration as ops/project-working.ts bundles it for an engine that reads no files. */
export type ColourBundle = { config: string; working: string; paths: string[]; lengths: number[]; data: string };

/** What each engine was last told of the colour configuration, as a key of its texts and lengths. */
const configTold = new WeakMap<object, string>();

/** The `colourConfig` request (and its bytes) that brings `engine` to the project's colour configuration, or null
 * when it has it already. A new engine starts with none, so a project on MOGA's built-in path sends nothing. The
 * engine resolves each file's `ocio:<space>` itself, as a native engine does from the project's moga.json. */
export function configChange(
  engine: object,
  b: ColourBundle | null,
): { req: { op: 'colourConfig'; config: string | null; working: string; paths: string[]; lengths: number[] }; bytes: Uint8Array } | null {
  const key = b ? JSON.stringify([b.config, b.working, b.paths, b.lengths, b.data.length, b.data.slice(0, 64), b.data.slice(-64)]) : 'null';
  if ((configTold.get(engine) ?? 'null') === key) return null;
  configTold.set(engine, key);
  if (!b) return { req: { op: 'colourConfig', config: null, working: '', paths: [], lengths: [] }, bytes: new Uint8Array() };
  const bin = atob(b.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { req: { op: 'colourConfig', config: b.config, working: b.working, paths: b.paths, lengths: b.lengths }, bytes };
}

/** What each engine was last told of the display view, as JSON. */
const viewTold = new WeakMap<object, string>();

/** The `view` request that brings `engine` to the preview's display view (ops/colour-views.ts previewView: this
 * computer's monitor view, or null for MOGA's own output), or null when it has it already. Sent after the colour
 * configuration it names a display and view of. */
export function viewChange(engine: object, v: { display: string; view: string } | null): { op: 'view'; display: string | null; view: string | null } | null {
  const key = JSON.stringify(v);
  if ((viewTold.get(engine) ?? 'null') === key) return null;
  viewTold.set(engine, key);
  return { op: 'view', display: v?.display ?? null, view: v?.view ?? null };
}
