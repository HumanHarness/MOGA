// Design lint, held/write: a value is written when the hand lets go, never while it moves. While a slider is held, a
// colour dragged, a keyframe moved or a number typed, the value lives in memory: its row and the stage show it at once
// (the stage through `tune`, studio/features/preview-stage.ts), and nothing reaches the project. One write follows,
// as the drag ends or the field is left: one commit in the history, one change to the room for live sync, one
// reload. A write on every move made one commit and one room message per pointer event, and the stage waited for
// each round trip, so it lagged behind the hand ([decision](../docs/decisions/studio.md#held-values)).
//
// The check: an `onChange` of a control that reports while it is held (CONTINUOUS), and any move handler (MOVES), may
// not reach an operation that changes the project (`mutates`), through its own code, the file's functions or the
// Studio's exported functions it calls. Write in the control's end handler instead (`onEnd`, `onChangeEnd`, `onBlur`,
// `onSubmit`, a press), and show the value meanwhile with a draft and `tune`.
import path from 'node:path';
import { parseSync } from 'vite';

/** Controls whose `onChange` fires many times while they are held or typed in. */
export const CONTINUOUS = new Set(['Slider', 'NumberField', 'ColorPicker', 'ColorArea', 'ColorSlider', 'ScrollBar', 'TextField']);
/** Handlers that run on every move of a drag, on any element. */
export const MOVES = new Set(['onMove', 'onResponderMove', 'onPointerMove', 'onDragMove', 'onScrub']);

export type HeldFinding = {
  rule: string;
  file: string;
  line: number;
  message: string;
  fix: string;
};
// an ESTree node as oxc (through vite) parses it
type Node = { type: string; start: number; end: number; [k: string]: unknown };
type Fn = { body: Node; file: string };
type FileInfo = {
  rel: string;
  text: string;
  root: Node;
  /** Functions declared anywhere in the file, by name (a name used twice keeps both). */
  local: Map<string, Node[]>;
  /** An imported name → the file and the name it has there. */
  imports: Map<string, { file: string; name: string }>;
  exported: Set<string>;
  parent: Map<Node, Node>;
};

const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).type === 'string';
/** Calls `f` on every node under `n`, with its parent. */
function walk(n: Node, f: (n: Node, parent: Node | null) => void, parent: Node | null = null) {
  f(n, parent);
  for (const [k, v] of Object.entries(n)) {
    if (k === 'parent') continue;
    for (const x of Array.isArray(v) ? v : [v]) if (isNode(x)) walk(x, f, n);
  }
}
const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);
const bodyOf = (n: unknown): Node | null => (isNode(n) && FUNCTIONS.has(n.type) && isNode(n.body) ? n.body : null);
const nameOf = (n: unknown): string | null => (isNode(n) && (n.type === 'Identifier' || n.type === 'JSXIdentifier') ? String(n.name) : null);

function resolveImport(from: string, spec: string, known: Set<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec)).replace(/\.(tsx?)$/, '');
  for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx']) if (known.has(base + ext)) return base + ext;
  return null;
}

function info(rel: string, text: string, known: Set<string>): FileInfo {
  const root = parseSync(rel, text, { lang: rel.endsWith('x') ? 'tsx' : 'ts' }).program as unknown as Node;
  const local = new Map<string, Node[]>();
  const imports = new Map<string, { file: string; name: string }>();
  const exported = new Set<string>();
  const parent = new Map<Node, Node>();
  const add = (name: string | null, body: Node | null) => {
    if (name && body) local.set(name, [...(local.get(name) ?? []), body]);
  };
  walk(root, (n, up) => {
    if (up) parent.set(n, up);
    const out = up?.type === 'ExportNamedDeclaration';
    if (n.type === 'FunctionDeclaration') {
      add(nameOf(n.id), bodyOf(n));
      if (out && nameOf(n.id)) exported.add(nameOf(n.id)!);
    } else if (n.type === 'VariableDeclaration') {
      for (const d of n.declarations as Node[]) {
        add(nameOf(d.id), bodyOf(d.init));
        if (out && nameOf(d.id)) exported.add(nameOf(d.id)!);
      }
    } else if (n.type === 'ImportDeclaration') {
      const file = resolveImport(rel, String((n.source as Node).value), known);
      if (file)
        for (const s of n.specifiers as Node[])
          if (s.type === 'ImportSpecifier')
            imports.set(nameOf(s.local)!, {
              file,
              name: nameOf(s.imported) ?? String((s.imported as Node).value),
            });
    }
  });
  return { rel, text, root, local, imports, exported, parent };
}

/** The operation a call names, when it is `op('name', …)`, `op<T>('name', …)` or `rpc('name', …)`. */
function opName(n: Node): string | null {
  if (n.type !== 'CallExpression' || !['op', 'rpc'].includes(nameOf(n.callee) ?? '')) return null;
  const a = (n.arguments as Node[])[0];
  return a?.type === 'Literal' && typeof a.value === 'string' ? a.value : null;
}

/** The names a function's parameters bind (`(a, { b }, [c], ...d) =>`). */
function paramNames(fn: Node): string[] {
  const out: string[] = [];
  const bind = (p: unknown) => {
    if (!isNode(p)) return;
    if (p.type === 'Identifier') out.push(String(p.name));
    else if (p.type === 'AssignmentPattern') bind(p.left);
    else if (p.type === 'RestElement') bind(p.argument);
    else if (p.type === 'ArrayPattern') (p.elements as unknown[]).forEach(bind);
    else if (p.type === 'ObjectPattern') for (const q of p.properties as Node[]) bind(q.type === 'Property' ? q.value : q);
    else if (p.type === 'TSParameterProperty') bind(p.parameter);
  };
  (fn.params as unknown[]).forEach(bind);
  return out;
}

/** Whether `name`, used at `n`, is a parameter of a function around it: a value handed in, not a function of the file. */
function isParam(file: FileInfo, n: Node, name: string): boolean {
  for (let up = file.parent.get(n); up; up = file.parent.get(up)) if (FUNCTIONS.has(up.type) && paramNames(up).includes(name)) return true;
  return false;
}

/** The held-value module and its adapters (studio/features/held-value.ts, held-*.ts beside it): the way in. A call into
 * them while held draws only; they write once, as the hold ends (checked by formal/held/Held.tla and
 * test/held-value.test.ts), so the lint does not follow it. */
export const ENTRY = /^studio\/features\/held-[^/]+\.ts$/;

/** The stage's draw of a held value (studio/features/preview-stage.ts): only the held-value adapters call it. */
const STAGE = { file: 'studio/features/preview-stage.ts', names: new Set(['tune', 'tuneAll', 'untune']) };

/** Names called in a node (`f(…)`, and `f` handed on as an argument or a JSX value), and the operations it runs;
 * parameters left out. */
function reach(node: Node, file: FileInfo): { calls: Set<string>; ops: Set<string>; props: Set<string> } {
  const calls = new Set<string>();
  const ops = new Set<string>();
  const props = new Set<string>();
  walk(node, (n, parent) => {
    if (n.type === 'MemberExpression' && nameOf(n.object) === 'props' && nameOf(n.property)) props.add(nameOf(n.property)!);
    const o = opName(n);
    if (o) ops.add(o);
    else if (n.type === 'CallExpression' && nameOf(n.callee)) {
      if (!isParam(file, n, nameOf(n.callee)!)) calls.add(nameOf(n.callee)!);
    } else if (n.type === 'Identifier' && parent && ((parent.type === 'CallExpression' && parent.callee !== n) || parent.type === 'JSXExpressionContainer'))
      if (!isParam(file, n, String(n.name))) calls.add(String(n.name));
  });
  return { calls, ops, props };
}

export function checkHeldWrites(files: { rel: string; text: string }[], mutating: Set<string>): HeldFinding[] {
  const studio = files.filter((f) => f.rel.startsWith('studio/') && /\.tsx?$/.test(f.rel) && !f.rel.startsWith('studio/test/'));
  const known = new Set(studio.map((f) => f.rel));
  const infos = new Map(studio.map((f) => [f.rel, info(f.rel, f.text, known)]));
  // what a function reaches, kept per node; a cycle reaches nothing more than it already has
  const memo = new Map<Node, string | null>();
  const fnsOf = (file: FileInfo, name: string): Fn[] => {
    const own = file.local.get(name);
    if (own) return own.map((body) => ({ body, file: file.rel }));
    const im = file.imports.get(name);
    const there = im && infos.get(im.file);
    if (!there || !there.exported.has(im.name) || ENTRY.test(there.rel)) return [];
    return (there.local.get(im.name) ?? []).map((body) => ({
      body,
      file: there.rel,
    }));
  };
  /** The first write a node reaches: the operation, with the function it goes through. */
  const writes = (node: Node, file: FileInfo): string | null => {
    if (memo.has(node)) return memo.get(node)!;
    memo.set(node, null);
    const { calls, ops } = reach(node, file);
    let hit: string | null = [...ops].find((o) => mutating.has(o)) ?? null;
    for (const c of hit ? [] : calls) {
      for (const f of fnsOf(file, c)) {
        if (f.body === node) continue;
        const w = writes(f.body, infos.get(f.file)!);
        if (w) {
          hit = w.includes(' via ') ? w : `${w} via ${c}()`;
          break;
        }
      }
      if (hit) break;
    }
    memo.set(node, hit);
    return hit;
  };
  // the props a component calls from a held handler of its own are held too (ColorValue's onMove, from its
  // ColorPicker's onChange), through any number of wrappers
  const heldProps = new Map<string, Set<string>>([...CONTINUOUS].map((t) => [t, new Set(['onChange'])]));
  const isHeld = (tag: string, prop: string) => MOVES.has(prop) || !!heldProps.get(tag)?.has(prop);
  /** The `props.X` a handler reaches, through the file's own functions. */
  const forwarded = (node: Node, file: FileInfo, seen = new Set<Node>()): Set<string> => {
    if (seen.has(node)) return new Set();
    seen.add(node);
    const { calls, props } = reach(node, file);
    for (const c of calls) for (const body of file.local.get(c) ?? []) for (const x of forwarded(body, file, seen)) props.add(x);
    return props;
  };
  /** The component a node is drawn in: the nearest function around it named with a capital. */
  const componentOf = (file: FileInfo, n: Node): string | null => {
    for (let up = file.parent.get(n); up; up = file.parent.get(up)) {
      const name = up.type === 'FunctionDeclaration' ? nameOf(up.id) : up.type === 'VariableDeclarator' && bodyOf(up.init) ? nameOf(up.id) : null;
      if (name && /^[A-Z]/.test(name)) return name;
    }
    return null;
  };
  const handlers = (f: (file: FileInfo, tag: string, prop: string, e: Node, at: Node) => void) => {
    for (const file of infos.values())
      walk(file.root, (n) => {
        if (n.type !== 'JSXOpeningElement') return;
        const tag = nameOf(n.name) ?? '';
        for (const a of n.attributes as Node[]) {
          const prop = a.type === 'JSXAttribute' ? nameOf(a.name) : null;
          const e = prop && isNode(a.value) && a.value.type === 'JSXExpressionContainer' ? (a.value.expression as Node) : null;
          if (prop && e && e.type !== 'JSXEmptyExpression') f(file, tag, prop, e, a);
        }
      });
  };
  for (let grew = true; grew;) {
    grew = false;
    handlers((file, tag, prop, e, a) => {
      if (!isHeld(tag, prop)) return;
      const component = componentOf(file, a);
      if (!component) return;
      const bodies = nameOf(e) ? (file.local.get(nameOf(e)!) ?? []) : [e];
      const set = heldProps.get(component) ?? new Set<string>();
      for (const b of bodies)
        for (const x of forwarded(b, file))
          if (!set.has(x)) {
            set.add(x);
            grew = true;
          }
      heldProps.set(component, set);
    });
  }
  const out: HeldFinding[] = [];
  // Every new continuous picture control must reach a held adapter. Other controls have
  // an explicit, bounded inventory so another slider in the same file is checked too.
  const other = new Map(
    Object.entries({
      // Playhead, zoom, work area, export and comparison controls.
      'compare:Slider': 1,
      'turn-compare:Slider': 1,
      'preview-time:Slider': 1,
      'market-player:Slider': 1,
      'timeline-foot:Slider': 1,
      'tab-range-header:NumberField': 1,
      'export-frame:Slider': 1,
      // Explicit Apply dialogs preview their own curve.
      'curve-presets-pop:Slider': 2,
      'key-smooth-pop:Slider': 1,
      // A bake's tolerance is an option for its next preview; nothing on the stage moves with it.
      'bake-panel:NumberField': 1,
      // Live hardware inputs and graph expressions have dedicated preview loops.
      'camera-pad:Slider': 1,
      'control-console:Slider': 1,
      'control-property:Slider': 1,
      'control-property:NumberField': 1,
      'graph-focus:Slider': 1,
      // An extension's panel: its code makes values of the input, and their answer is held (panel-events.ts).
      'extension-panel:Slider': 1,
      // The range a parameter of it may have; nothing on the stage moves with it.
      'extension-panel:NumberField': 1,
      'graph-focus:NumberField': 1,
      // Forwarded callbacks and scoped holders (member calls).
      'tokens:NumberField': 1,
      'tokens:ColorValue': 2,
      'element-timing:NumberField': 1,
      'units-header:NumberField': 1,
      'timeline-keys:NumberField': 2,
      'timeline-keys:ColorValue': 1,
    }),
  );
  // These callbacks cross a component boundary or invoke an adapter returned by a factory.
  // A local draft in place of that callback must still fail, even at an existing site.
  const routes = new Map<string, RegExp>([
    ['tokens:NumberField', /\bset\(\w+,\s*false\)/],
    ['tokens:ColorValue', /props\.onMove\(/],
    ['element-timing:NumberField', /props\.preview\(/],
    ['units-header:NumberField', /^field\.move$/],
    ['timeline-keys:NumberField', /keyHeld\(\)\.hold\(/],
    ['timeline-keys:ColorValue', /keyHeld\(\)\.hold\(/],
    ['extension-panel:Slider', /^move$/],
    ['control-property:NumberField', /^(?:props\.move|set)$/],
    ['control-property:Slider', /^(?:props\.move|set)$/],
    ['graph-focus:NumberField', /^change$/],
    ['graph-focus:Slider', /^change$/],
  ]);
  const reaches = (file: FileInfo, node: Node, stage: 'draw' | 'release' | false, seen = new Set<Node>()): boolean => {
    if (seen.has(node)) return false;
    seen.add(node);
    const calls = reach(node, file).calls;
    const id = nameOf(node);
    if (id) calls.add(id);
    for (const name of calls) {
      const imported = file.imports.get(name);
      if (
        imported &&
        (stage
          ? imported.file === STAGE.file && (stage === 'draw' ? ['tune', 'tuneAll'] : ['untune']).includes(imported.name)
          : ENTRY.test(imported.file) && imported.name.startsWith('hold'))
      )
        return true;
      for (const fn of fnsOf(file, name)) if (reaches(infos.get(fn.file)!, fn.body, stage, seen)) return true;
    }
    return false;
  };
  for (const file of infos.values()) {
    if (!file.rel.startsWith('studio/features/')) continue;
    walk(file.root, (n) => {
      const report = (message: string) =>
        out.push({
          rule: 'held/preview',
          file: file.rel,
          line: file.text.slice(0, n.start).split('\n').length,
          message,
          fix: 'Use a held adapter that tunes the stage during the gesture and releases it on cancellation and settlement.',
        });
      const properties = (n.properties ?? []) as Node[];
      // Handwritten responders can be JSX attributes or a spread object (crop and trim).
      if (n.type === 'JSXOpeningElement' || n.type === 'ObjectExpression') {
        const handler = (name: string) => {
          const p = (n.type === 'ObjectExpression' ? properties : (n.attributes as Node[])).find((a) => nameOf(a.key ?? a.name) === name);
          if (!isNode(p?.value)) return;
          return p.value.type === 'JSXExpressionContainer' ? p.value.expression : p.value;
        };
        const move = handler('onResponderMove'),
          end = handler('onResponderRelease');
        if (isNode(move) && isNode(end)) {
          const mutation = (e: Node) => (nameOf(e) ? fnsOf(file, nameOf(e)!).some((f) => writes(f.body, infos.get(f.file)!)) : writes(e, file));
          if (mutation(move) && n.type === 'ObjectExpression')
            out.push({
              rule: 'held/write',
              file: file.rel,
              line: file.text.slice(0, n.start).split('\n').length,
              message: 'onResponderMove writes the project while held',
              fix: 'Commit on release.',
            });
          // A connection target and a sweep over row switches are discrete choices made at drop.
          const body = file.text.slice(move.start, move.end);
          const discrete =
            (file.rel === 'studio/features/graph-rig.tsx' && body.includes('hover.set(')) ||
            (file.rel === 'studio/features/timeline-panel.tsx' && body.includes('sweptRows('));
          if (!discrete && mutation(end) && !reaches(file, move, false)) report('A drag that writes on release needs a live preview');
        }
      }
      if (n.type === 'ObjectExpression' && properties.some((p) => nameOf(p.key) === 'undraw') && properties.some((p) => nameOf(p.key) === 'frame')) {
        // an adapter whose frame says why the picture does not change while it is held (`{ not: … }`: a graph box, a
        // track's level) has nothing to tune; one that says `tuned` must tune the stage and let it go
        const frame = properties.find((p) => nameOf(p.key) === 'frame')?.value;
        if (isNode(frame) && frame.type === 'ObjectExpression') return;
        for (const method of ['draw', 'settle', 'undraw']) {
          const fn = properties.find((p) => nameOf(p.key) === method)?.value;
          if (isNode(fn) && reaches(file, fn, method === 'draw' ? 'draw' : 'release')) continue;
          report(method === 'draw' ? 'The adapter draw does not tune the stage' : 'The adapter ' + method + ' does not release the stage preview');
          break;
        }
      }
      if (n.type !== 'JSXOpeningElement') return;
      const tag = nameOf(n.name);
      if (!tag || !['NumberField', 'Slider', 'ColorValue'].includes(tag)) return;
      const attr = (name: string) => (n.attributes as Node[]).find((a) => nameOf(a.name) === name);
      const move = attr(tag === 'ColorValue' ? 'onMove' : 'onChange');
      const body = isNode(move?.value) ? move.value.expression : null;
      const key = file.rel.slice('studio/features/'.length, -4) + ':' + tag;
      if (isNode(body) && reaches(file, body, false)) return;
      const route = routes.get(key);
      if (isNode(body) && (other.get(key) ?? 0) > 0 && (!route || route.test(file.text.slice(body.start, body.end)))) {
        other.set(key, other.get(key)! - 1);
        return;
      }
      report('<' + tag + '> needs a live preview during the gesture');
    });
  }
  // held/stage: the stage draws a held value through its adapter alone, so what it draws and when it lets go stay with
  // the held-value table
  for (const file of infos.values()) {
    if (ENTRY.test(file.rel) || file.rel === STAGE.file) continue;
    walk(file.root, (n) => {
      if (n.type !== 'CallExpression') return;
      const im = file.imports.get(nameOf(n.callee) ?? '');
      if (!im || im.file !== STAGE.file || !STAGE.names.has(im.name)) return;
      out.push({
        rule: 'held/stage',
        file: file.rel,
        line: file.text.slice(0, n.start).split('\n').length,
        message: `${im.name}() draws a held value on the stage outside the held-value module`,
        fix: 'Hold the value through an adapter (studio/features/held-*.ts, held-value.ts): its draw tunes the stage and its settle untunes it once the write has loaded.',
      });
    });
  }
  handlers((file, tag, prop, e, a) => {
    if (!isHeld(tag, prop)) return;
    const w = nameOf(e)
      ? fnsOf(file, nameOf(e)!)
          .map((f) => writes(f.body, infos.get(f.file)!))
          .find(Boolean)
      : writes(e, file);
    if (w)
      out.push({
        rule: 'held/write',
        file: file.rel,
        line: file.text.slice(0, a.start).split('\n').length,
        message: `<${tag}> ${prop} writes the project while it is held (${w})`,
        fix: "Hold the value through the held-value module while it moves (an adapter in studio/features/held-*.ts: hold on each move, commit when it ends, in the control's onEnd / onChangeEnd / onBlur / onSubmit).",
      });
  });
  return out;
}
