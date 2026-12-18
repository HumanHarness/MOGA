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
