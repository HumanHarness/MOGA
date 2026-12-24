// A composition in TSX open in a tab, as one explicit state machine (docs/decisions/nodes.md TB7; formal/tsx-open models
// it): what the tab column shows of the file (reading, ready, writing, failed) and why, and every edit of a layer's nodes
// sent in order, each ending written or refused with why, never dropped. One request per file is in flight at a time (a read or
// an edit): a read asked for meanwhile is owed and sent after it, so a file from before a write is never taken after it;
// each request carries its number, and a late answer after abandonment is dropped. `revision` goes up only when the file's text changed, after it
// was written: the preview reloads on it (studio/features/tsx-open.ts gives it as tsxOpen). Pure: `step` answers the next
// state and what to send; tsx-open.ts sends it.
import type { RpcInput } from '../../core/operation-rpc.ts';
import type { NodeEdit } from '../../core/node-edits.ts';
import type { GraphFile } from '../../core/node-places.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import type { TextConversion } from '../../core/text-convert.ts';

/** One edit of one layer's nodes, or (layer null) of the notes and sections written straight in the composition, as
 * write_tsx_nodes takes it. */
export type LayerEdit = { layer: string | null; edit: NodeEdit; at?: Record<string, { x: number; y: number }> };
/** One attribute of any element (a `<Layer>`'s parent or matte), as set_tsx_attr takes it: its source, or null to take
 * it away. */
export type AttrEdit = {
  set: {
    guard?: 'layout' | 'mapping' | 'definition' | 'independent' | 'control';
    expected?: string | null;
    instance?: string;
    element: string;
    attr: string;
    value: string | null;
  };
};
/** Several attributes in one write, as set_tsx_attrs takes them: the same move of several picked layers. */
export type AttrsEdit = { sets: AttrEdit['set'][] };
export type TakeEdit = Pick<RpcInput<'apply_take'>, 'expected' | 'take' | 'targets'>;
/** What the queue sends, in order: a node edit, an attribute, or several attributes. */
export type TsxEdit =
  | { parent: { element: string; parent: string | null } }
  | { link: { element: string; attr: string; expected: string | null; source?: { element: string; attr: string }; expression?: string; detachAt?: number } }
  | TakeEdit
  | LayerEdit
  | AttrEdit
  | AttrsEdit
  | { bake: { element: string; control: number; before: string; perFrame?: boolean; tolerances?: Record<string, number> } }
  /** One numeric expression baked alone (bake_expression), with the options its preview was made with. */
  | { bakeExpression: { element: string; attr: string; before: string; perFrame?: boolean; tolerance?: number } }
  /** A <Text> as a <Units> over it or an <Outline> around it (convert_text). */
  | { convert: { element: string; to: TextConversion } }
  | { gesture: import('../../core/tool-panel.ts').Gesture }
  | { consoleTake: import('../../core/tool-console.ts').ConsoleEdit };

export type TsxState = FileState & { draining?: FileState[] };
type FileState = {
  origin?: string;
  /** The file, compositions/….tsx, or null with no TSX tab in front. */
  path: string | null;
  /** closed: no file; reading: asked, no answer yet; ready: the tree is the file's; failed: the file could not be read
   * (why). Writing is ready with an edit in flight. */
  phase: 'closed' | 'reading' | 'ready' | 'failed';
  tree: TsxTree | null;
  text: string | null;
  /** Where the graph view draws its nodes (graph.json beside it), as last read, written or placed; null when it has
   * none. It changes no frame, so it never moves the revision. */
  places: GraphFile | null;
  /** Goes up by one each time the text taken changes. */
  revision: number;
  /** Why the file could not be read (phase failed). */
  why: string | null;
  /** The one request sent and not answered yet: a read, or an edit. Only one is ever in flight, so answers come back in
   * the order they were asked and an older file never replaces a newer one. */
  flight: { n: number; read: true } | (TsxEdit & { n: number; read?: false }) | null;
  /** Edits made while a request was in flight, sent after it in order. */
  queue: TsxEdit[];
  /** The file may have changed while a request was in flight: read it once that is answered. */
  owed: boolean;
  /** Why the last edit was refused, until the next edit is made. */
  refused: string | null;
  /** The number of the last request sent. */
  asked: number;
  /** The number of the last read sent: a change heard before it was sent is in what it answers. */
  lastRead: number;
};

export type TsxEvent =
  | { type: 'open'; path: string; origin?: string }
  | { type: 'close' }
  | { type: 'abandon'; path?: string; origin?: string }
  | { type: 'rename'; path: string; from?: string; origin?: string }
  /** The file may have changed (live sync, an agent, the history): read it again. `after`: the number of the last
   * request sent when the change was heard; a read sent after that (lastRead above it) answers the file with the change,
   * so none more is owed. Without it, read again whatever was sent. */
  | { type: 'reread'; after?: number }
  | { type: 'read'; n: number; origin?: string; tree: TsxTree; text: string; places?: GraphFile | null }
  | { type: 'unread'; n: number; why: string }
  | { type: 'edit'; edit: TsxEdit }
  | { type: 'written'; n: number; tree: TsxTree; text: string; places?: GraphFile | null }
  /** place_nodes answered: the places now. Outside the queue: graph.json alone changes, never the file. */
  | { type: 'placed'; path: string; places: GraphFile }
  | { type: 'refused'; n: number; why: string };

/** What to send: a read of the file, or an edit, each with its number. */
export type TsxSend = { type: 'read'; n: number; path: string } | { type: 'write'; n: number; path: string; edit: TsxEdit };

export const CLOSED: TsxState = {
  path: null,
  phase: 'closed',
  tree: null,
  text: null,
  places: null,
  revision: 0,
  why: null,
  flight: null,
  queue: [],
  owed: false,
  refused: null,
  asked: 0,
  lastRead: 0,
};

/** What the tab column says the file is doing. */
export const shownPhase = (s: TsxState): 'closed' | 'reading' | 'ready' | 'writing' | 'failed' =>
  s.phase === 'ready' && (s.queue.length || (s.flight && !s.flight.read)) ? 'writing' : s.phase;

/** The text and tree taken from an answer: the revision goes up when the text is not the one held. An answer that says
 * what is held already (one write is heard from its own refresh and from the file's change, so it is read twice) keeps
 * the tree held, and nothing worked out from it is worked out again. The same text can still come with another tree: its
 * imports' definitions are of other files. */
const took = (s: TsxState, tree: TsxTree, text: string, places: GraphFile | null | undefined): TsxState => ({
  ...s,
  tree: s.tree && text === s.text && JSON.stringify(tree) === JSON.stringify(s.tree) ? s.tree : tree,
  text,
  places: places === undefined ? s.places : places,
  phase: 'ready',
  why: null,
  revision: text === s.text ? s.revision : s.revision + 1,
});

/** With nothing in flight: the next edit of the queue sent, else the read owed, else nothing. */
function send(s: TsxState): [TsxState, TsxSend[]] {
  if (s.flight || !s.path) return [s, []];
  const n = s.asked + 1;
  const [e, ...rest] = s.queue;
  if (e && s.phase === 'ready') return [{ ...s, flight: { ...e, n }, queue: rest, asked: n }, [{ type: 'write', n, path: s.path, edit: e }]];
  if (s.owed || s.phase === 'reading') return [{ ...s, flight: { n, read: true }, owed: false, asked: n, lastRead: n }, [{ type: 'read', n, path: s.path }]];
  return [s, []];
}

export function abandoned(file: FileState, e: Extract<TsxEvent, { type: 'abandon' }>) {
  return !e.path || (e.origin ? file.origin === e.origin : !file.origin && file.path === e.path);
}

export function step(s: TsxState, e: TsxEvent): [TsxState, TsxSend[]] {
  const { draining = [], ...front } = s;
  const matches = (file: FileState, destination: { origin?: string }) => file.origin === destination.origin;
  const background = draining.find((x) => ('n' in e ? x.flight?.n === e.n : e.type === 'rename' && x.path === e.from && matches(x, e)));
  if (e.type === 'abandon') {
    const keep = draining.filter((x) => !abandoned(x, e));
    return [{ ...(abandoned(s, e) ? { ...CLOSED, asked: s.asked, lastRead: s.lastRead } : front), draining: keep }, []];
  }
  if (background) {
    const [next, out] = fileStep({ ...background, asked: s.asked, owed: false }, e);
    const keep = draining.filter((x) => x !== background);
    if (shownPhase(next) === 'writing') keep.push(next);
    return [{ ...front, asked: next.asked, draining: keep }, out];
  }
  if (e.type === 'rename' && e.from && (front.path !== e.from || !matches(front, e))) return [s, []];
  // A library open can discover only on read that this file already has a save in flight.
  if (e.type === 'read' && e.origin && front.flight?.read && e.n === front.flight.n && !front.origin) {
    const back = draining.find((x) => x.origin === e.origin);
    if (back) return [{ ...back, path: front.path, asked: s.asked, owed: true, draining: draining.filter((x) => x !== back) }, []];
  }
  if (e.type === 'close' || (e.type === 'open' && (e.path !== front.path || !matches(front, e)))) {
    const back = e.type === 'open' ? draining.find((x) => x.path === e.path && matches(x, e)) : undefined;
    const keep = draining.filter((x) => x !== back);
    // Keep accepted edits alive until answered. A reopened tab rejoins the same flight.
    if (shownPhase(front) === 'writing') keep.push({ ...front, owed: false });
    if (back) return [{ ...back, asked: s.asked, owed: true, draining: keep }, []];
    const [next, out] = fileStep({ ...CLOSED, asked: s.asked, lastRead: s.lastRead }, e);
    return [{ ...next, draining: keep }, out];
  }
  return fileStep(s, e);
}

function fileStep(s: TsxState, e: Exclude<TsxEvent, { type: 'abandon' }>): [TsxState, TsxSend[]] {
  switch (e.type) {
    case 'open':
      if (s.path === e.path) return [s, []];
      return send({ ...CLOSED, path: e.path, origin: e.origin, phase: 'reading', asked: s.asked, lastRead: s.lastRead });
    case 'rename':
      // Discard a read of the old path. A write already sent still gets its answer,
      // and the rest of the queue goes to the new path before the next read.
      if (!s.path) return [s, []];
      if (s.path === e.path) return [s, []];
      return send({ ...s, path: e.path, flight: s.flight?.read ? null : s.flight, owed: true });
    case 'close':
      return [{ ...CLOSED, asked: s.asked, lastRead: s.lastRead }, []];
    case 'reread':
      if (!s.path) return [s, []];
      // a read sent since the change was heard has it already (a file just opened is read once, not twice)
      if (e.after !== undefined && s.lastRead > e.after) return [s, []];
      return send({ ...s, owed: true });
    case 'read':
    case 'unread': {
      if (!s.flight?.read || e.n !== s.flight.n) return [s, []];
      const answered = { ...s, flight: null };
      return send(
        e.type === 'read'
          ? took({ ...answered, origin: s.origin ?? e.origin }, e.tree, e.text, e.places)
          : {
              ...answered,
              phase: 'failed',
              why: e.why,
              // edits still to send cannot be: refused, with why
              queue: [],
              refused: s.queue.length ? e.why : s.refused,
            },
      );
    }
    case 'edit':
      if (s.phase !== 'ready') return [{ ...s, refused: s.phase === 'failed' ? (s.why ?? 'the file could not be read') : 'the file is not read yet' }, []];
      return send({ ...s, refused: null, queue: [...s.queue, e.edit] });
    case 'placed':
      return [e.path === s.path && s.phase !== 'closed' ? { ...s, places: e.places } : s, []];
    case 'written':
    case 'refused': {
      if (!s.flight || s.flight.read || e.n !== s.flight.n) return [s, []];
      const answered = { ...s, flight: null };
      return send(e.type === 'written' ? took(answered, e.tree, e.text, e.places) : { ...answered, refused: e.why });
    }
  }
}
