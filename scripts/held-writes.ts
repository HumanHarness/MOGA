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
// `onSubmit`, a press), and preview it through studio/features/held-stage.ts.
import path from 'node:path';
import { parseSync } from 'vite';

/** Controls whose `onChange` fires many times while they are held or typed in. */
export const CONTINUOUS = new Set(['Slider', 'NumberField', 'ColorPicker', 'ColorArea', 'ColorSlider', 'ScrollBar', 'TextField']);
/** Handlers that run on every move of a drag, on any element. */
export const MOVES = new Set(['onMove', 'onResponderMove', 'onPointerMove', 'onDragMove', 'onMouseMove', 'onTouchMove', 'onScrub']);

/** Input handlers whose hold must happen in the event itself. */
const INPUTS = [...MOVES, 'onWheel', 'onPinch'];
const TIMERS = new Set(['requestAnimationFrame', 'setTimeout', 'setInterval', 'requestIdleCallback']);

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
  hands: Set<string>;
};

const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).type === 'string';
/** Calls `f` on every node under `n`, with its parent. */
function walk(n: Node, f: (n: Node, parent: Node | null) => void | false, parent: Node | null = null) {
  if (f(n, parent) === false) return;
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
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec)).replace(/\.[jt]sx?$/, '');
  for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx']) if (known.has(base + ext)) return base + ext;
  return base + '.ts';
}

function info(rel: string, text: string, known: Set<string>): FileInfo {
  const root = parseSync(rel, text, { lang: rel.endsWith('x') ? 'tsx' : 'ts' }).program as unknown as Node;
  const local = new Map<string, Node[]>();
  const imports = new Map<string, { file: string; name: string }>();
  const exported = new Set<string>();
  const parent = new Map<Node, Node>();
  const hands = new Set<string>();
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
          if (s.type === 'ImportNamespaceSpecifier') imports.set(nameOf(s.local)!, { file, name: '*' });
          else if (s.type === 'ImportSpecifier')
            imports.set(nameOf(s.local)!, {
              file,
              name: nameOf(s.imported) ?? String((s.imported as Node).value),
            });
    }
  });
  const file = { rel, text, root, local, imports, exported, parent, hands };
  for (const n of parent.keys()) {
    if (n.type !== 'VariableDeclarator' || !isNode(n.init) || !nameOf(n.id)) continue;
    if (isHand(file, n.init)) hands.add(nameOf(n.id)!);
    if (n.init.type === 'MemberExpression' && isHand(file, n.init.object)) add(nameOf(n.id), n.init);
    const from = imported(file, n.init);
    if (from) imports.set(nameOf(n.id)!, from);
    else if (nameOf(n.init) && local.has(nameOf(n.init)!)) add(nameOf(n.id), n.init);
  }
  return file;
}

const ENTRY = 'studio/features/held-stage.ts';
const MAPPING = 'studio/features/held-mapping.ts';
const MACHINE = 'studio/features/held-value.ts';
const STAGE = 'studio/features/preview-stage.ts';
/** The values the stage draws in place of the document's, bound to the window by STAGE alone. */
const TUNING = 'studio/features/stage-tune.ts';
const factories = new Set(['picture', 'recording', 'offstage']);
const field = (n: unknown) => (isNode(n) && n.type === 'Literal' ? String(n.value) : nameOf(n));
function imported(file: FileInfo, expr: unknown) {
  if (!isNode(expr)) return;
  if (expr.type === 'MemberExpression') {
    const ns = file.imports.get(nameOf(expr.object) ?? '');
    if (ns?.name === '*') return { file: ns.file, name: field(expr.property) ?? '' };
  }
  return file.imports.get(nameOf(expr) ?? '');
}
function isHand(file: FileInfo, expr: unknown): boolean {
  if (!isNode(expr)) return false;
  if (expr.type === 'Identifier') {
    const ref = imported(file, expr);
    return (file.hands.has(String(expr.name)) || (ref?.file === ENTRY && ref.name === 'mapping')) && !isParam(file, expr, String(expr.name));
  }
  const ref = expr.type === 'CallExpression' && imported(file, expr.callee);
  return !!ref && ref.file === ENTRY && ['held', 'overlay', 'heldField'].includes(ref.name) && !isParam(file, expr, nameOf(expr.callee) ?? '');
}
function factory(file: FileInfo, n: Node | undefined) {
  const ref = n?.type === 'CallExpression' && imported(file, n.callee);
  return !!ref && ref.file === ENTRY && factories.has(ref.name);
}
/** What runs an operation named by its first argument (`writeOnRows`: rpc in order, studio/features/own-writes.ts). */
const RUNS = ['op', 'rpc', 'writeOnRows'];
function opName(n: Node, file: FileInfo): string | null {
  if (n.type !== 'CallExpression' || !RUNS.includes(imported(file, n.callee)?.name ?? nameOf(n.callee) ?? '')) return null;
  const a = (n.arguments as Node[])[0];
  // A computed operation name cannot be checked against the registry during a gesture.
  if (a?.type === 'TemplateLiteral' && !(a.expressions as Node[]).length) return file.text.slice(a.start + 1, a.end - 1);
  return a?.type === 'Literal' && typeof a.value === 'string' ? a.value : '<dynamic operation>';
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

function returnsChange(body: Node): boolean {
  if (body.type === 'ParenthesizedExpression') return returnsChange(body.expression as Node);
  if (body.type === 'ConditionalExpression') return returnsChange(body.consequent as Node) || returnsChange(body.alternate as Node);
  if (body.type === 'ObjectExpression') return (body.properties as Node[]).length > 0;
  if (
    body.type === 'CallExpression' &&
    isNode(body.callee) &&
    body.callee.type === 'MemberExpression' &&
    ['set', 'update'].includes(field(body.callee.property) ?? '')
  )
    return false;
  if (body.type !== 'BlockStatement') return body.type !== 'Literal' && body.type !== 'UnaryExpression' && nameOf(body) !== 'undefined';
  let returned = false;
  walk(body, (n) => {
    if (FUNCTIONS.has(n.type)) return false;
    if (n.type === 'ReturnStatement' && isNode(n.argument) && returnsChange(n.argument)) returned = true;
  });
  return returned;
}

function readsOnly(event: Node | undefined): boolean {
  if (event?.type === 'ConditionalExpression') return readsOnly(event.consequent as Node) && readsOnly(event.alternate as Node);
  const kind = (event?.properties as Node[] | undefined)?.find((p) => field(p.key) === 'type')?.value;
  return isNode(kind) && ['open', 'close', 'reread'].includes(String(kind.value));
}

/** Names called in a node (`f(…)`, and `f` handed on as an argument or a JSX value), and the operations it runs;
 * parameters left out. */
function reach(node: Node, file: FileInfo): { calls: Set<string>; ops: Set<string>; props: Set<string>; holds: boolean; commits: boolean } {
  const calls = new Set<string>();
  if (nameOf(node) && !isParam(file, node, nameOf(node)!)) calls.add(nameOf(node)!);
  const ops = new Set<string>();
  const props = new Set<string>();
  let holds = false,
    commits = false;
  walk(node, (n, parent) => {
    // The state machine invokes this callback only after release. Keep following draw and all other code.
    if (bodyOf(n) && parent) {
      let prop: Node | undefined = parent;
      while (prop && ['LogicalExpression', 'ParenthesizedExpression'].includes(prop.type)) prop = file.parent.get(prop);
      // heldField's last parameter is the write callback of the picture it constructs.
      if (parent.type === 'CallExpression' && (parent.arguments as Node[])[4] === n) {
        const ref = imported(file, parent.callee);
        if (ref?.file === ENTRY && ref.name === 'heldField') return false;
      }
      const obj = prop && file.parent.get(prop);
      if (prop?.type === 'Property' && obj) {
        const call = file.parent.get(obj);
        if (field(prop.key) === 'write' && factory(file, call)) return false;
      }
    }
    if (n.type === 'MemberExpression' && isHand(file, n.object)) {
      if (['hold', 'move'].includes(field(n.property) ?? '') && (n === node || parent?.type === 'CallExpression')) holds = true;
      if (['commit', 'end'].includes(field(n.property) ?? '')) commits = true;
    }
    if (n.type === 'MemberExpression' && file.imports.get(nameOf(n.object) ?? '')?.name === '*' && field(n.property))
      calls.add(nameOf(n.object) + '.' + field(n.property));
    if (n.type === 'MemberExpression' && nameOf(n.object) === 'props' && nameOf(n.property)) props.add(nameOf(n.property)!);
    const o = opName(n, file);
    if (o) ops.add(o);
    else if (n.type === 'CallExpression' && nameOf(n.callee)) {
      // The TSX dispatcher also handles opening, closing and rereading a document. Still visit its arguments.
      const ref = imported(file, n.callee);
      if (ref?.file === 'studio/features/tsx-open.ts' && ref.name === 'tsxEvent' && readsOnly((n.arguments as Node[])[0])) return;
      if (!isParam(file, n, nameOf(n.callee)!)) calls.add(nameOf(n.callee)!);
    } else if (n.type === 'Identifier' && parent && ((parent.type === 'CallExpression' && parent.callee !== n) || parent.type === 'JSXExpressionContainer'))
      if (!isParam(file, n, String(n.name))) calls.add(String(n.name));
  });
  return { calls, ops, props, holds, commits };
}

export function checkHeldWrites(files: { rel: string; text: string }[], mutating: Set<string>): HeldFinding[] {
  const studio = files.filter((f) => f.rel.startsWith('studio/') && /\.tsx?$/.test(f.rel) && !f.rel.startsWith('studio/test/'));
  const known = new Set(studio.map((f) => f.rel));
  const infos = new Map(studio.map((f) => [f.rel, info(f.rel, f.text, known)]));
  // what a function reaches, kept per node; a cycle reaches nothing more than it already has
  const memo = new Map<Node, string | null>();
  const moves = new Map<Node, string | null>();
  const cache = new Map<Node, ReturnType<typeof reach>>();
  const scan = (node: Node, file: FileInfo) => {
    let summary = cache.get(node);
    if (!summary) {
      summary = reach(node, file);
      cache.set(node, summary);
    }
    return summary;
  };
  const fnsOf = (file: FileInfo, name: string): Fn[] => {
    const own = file.local.get(name);
    if (own) return own.map((body) => ({ body, file: file.rel }));
    const [base, member] = name.split('.');
    const ref = file.imports.get(base!);
    const im = ref?.name === '*' && member ? { file: ref.file, name: member } : ref;
    const there = im && infos.get(im.file);
    if (!there || !there.exported.has(im.name) || there.rel === ENTRY) return [];
    return (there.local.get(im.name) ?? []).map((body) => ({
      body,
      file: there.rel,
    }));
  };
  /** The first write a node reaches: the operation, with the function it goes through. */
  const writes = (node: Node, file: FileInfo, memoFor = memo): string | null => {
    if (memoFor.has(node)) return memoFor.get(node)!;
    memoFor.set(node, null);
    const { calls, ops, commits } = scan(node, file);
    let hit: string | null = [...ops].find((o) => mutating.has(o) || o === '<dynamic operation>') ?? (memoFor === moves && commits ? 'held commit' : null);
    for (const c of hit ? [] : calls) {
      for (const f of fnsOf(file, c)) {
        if (f.body === node) continue;
        // A hover with the middle button already up finishes a pan whose release was lost.
        // The camera tool must still go through the holder for that write.
        const lostRelease = f.file === 'studio/features/camera-tool.tsx' && file.imports.get(c)?.name === 'cameraMiddle';
        const w = writes(f.body, infos.get(f.file)!, lostRelease ? memo : memoFor);
        if (w) {
          hit = w.includes(' via ') ? w : `${w} via ${c}()`;
          break;
        }
      }
      if (hit) break;
    }
    memoFor.set(node, hit);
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
    const { calls, props: direct } = scan(node, file);
    const props = new Set(direct);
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
        const tag = imported(file, n.name)?.name ?? nameOf(n.name) ?? '';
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
      // Live hardware inputs have dedicated preview loops.
      'camera-pad:Slider': 1,
      'control-console:Slider': 1,
      'control-property:Slider': 1,
      'control-property:NumberField': 1,
      // An extension's panel: its code makes values of the input, and their answer is held (panel-events.ts).
      'extension-panel:Slider': 1,
      // The range a parameter of it may have; nothing on the stage moves with it.
      'extension-panel:NumberField': 1,
      // Forwarded callbacks and scoped holders (member calls).
      'tokens:NumberField': 1,
      'tokens:ColorValue': 2,
      'element-timing:NumberField': 1,
      'units-header:NumberField': 1,
    }),
  );
  // These callbacks cross a component boundary or invoke an adapter returned by a factory.
  // A local draft in place of that callback must still fail, even at an existing site.
  const routes = new Map<string, RegExp>([
    ['tokens:NumberField', /\bset\(\w+,\s*false\)/],
    ['tokens:ColorValue', /props\.onMove\(/],
    ['element-timing:NumberField', /props\.preview\(/],
    ['units-header:NumberField', /^field\.move$/],
    ['extension-panel:Slider', /^move$/],
    ['control-property:NumberField', /^(?:props\.move|set)$/],
    ['control-property:Slider', /^(?:props\.move|set)$/],
  ]);
  const reaches = (file: FileInfo, node: Node, seen = new Set<Node>()): boolean => {
    if (seen.has(node)) return false;
    seen.add(node);
    const { calls, holds } = scan(node, file);
    if (holds) return true;
    for (const name of calls) for (const fn of fnsOf(file, name)) if (reaches(infos.get(fn.file)!, fn.body, seen)) return true;
    return false;
  };
  /** The timer a gesture waits for before it holds its value (or, in an adapter's draw, before it returns). */
  const waits = (file: FileInfo, node: Node, any = false, seen = new Set<Node>()): string | null => {
    if (seen.has(node)) return null;
    seen.add(node);
    let timer: string | null = null;
    walk(node, (n) => {
      if (timer) return false;
      if (n.type !== 'CallExpression') return;
      const callee = n.callee as Node;
      const name = callee.type === 'MemberExpression' ? field(callee.property) : nameOf(callee);
      const run = (n.arguments as Node[])[0];
      // A timer that also commits ends the gesture (a wheel at rest); its steps were drawn as they came.
      if (name && TIMERS.has(name) && run && (any || (reaches(file, run) && !writes(run, file, moves)))) timer = name;
    });
    for (const name of timer ? [] : scan(node, file).calls)
      for (const fn of fnsOf(file, name)) {
        timer ??= waits(infos.get(fn.file)!, fn.body, any, seen);
      }
    return timer;
  };
  const LATE = 'The overlay moves with the input, so the picture trails it. Hold in the event itself; preview-stage.ts limits it to one update a frame.';
  for (const file of infos.values()) {
    if (file.rel === MACHINE || file.rel === ENTRY) continue;
    walk(file.root, (n) => {
      const report = (message: string, rule = 'held/preview') =>
        out.push({
          rule,
          file: file.rel,
          line: file.text.slice(0, n.start).split('\n').length,
          message,
          fix: 'Use picture() and held() from studio/features/held-stage.ts. Hold on move, commit on release and cancel on Escape.',
        });
      const properties = (n.properties ?? []) as Node[];
      // Handwritten responders can be JSX attributes or a spread object (crop and trim).
      if (n.type === 'JSXOpeningElement' || n.type === 'ObjectExpression') {
        const handler = (name: string) => {
          const p = (n.type === 'ObjectExpression' ? properties : (n.attributes as Node[])).find((a) => field(a.key ?? a.name) === name);
          if (!isNode(p?.value)) return;
          return p.value.type === 'JSXExpressionContainer' ? p.value.expression : p.value;
        };

        if (n.type === 'ObjectExpression') {
          for (const prop of MOVES) {
            const e = handler(prop);
            if (!isNode(e)) continue;
            const hit = writes(e, file, moves);
            if (hit) report(prop + ' writes the project while held (' + hit + ')', 'held/write');
          }
        }
        for (const prop of INPUTS) {
          const e = handler(prop);
          const timer = isNode(e) && waits(file, e);
          if (timer)
            out.push({
              rule: 'held/late',
              file: file.rel,
              line: file.text.slice(0, n.start).split('\n').length,
              message: prop + ' holds its value from ' + timer,
              fix: LATE,
            });
        }
        for (const [moving, release] of [
          ['onResponderMove', 'onResponderRelease'],
          ['onPointerMove', 'onPointerUp'],
          ['onMouseMove', 'onMouseUp'],
          ['onDragMove', 'onDragEnd'],
          ['onTouchMove', 'onTouchEnd'],
          ['onMove', 'onEnd'],
          ['onScrub', 'onScrubEnd'],
          ['onChange', 'onEnd'],
          ['onChange', 'onChangeEnd'],
          ['onChange', 'onBlur'],
          ['onChange', 'onSubmit'],
        ] as const) {
          const move = handler(moving),
            end = handler(release);
          if (!isNode(move) || !isNode(end)) continue;
          // A connection target and a sweep over row switches are discrete choices made at drop.
          const body = file.text.slice(move.start, move.end);
          const discrete =
            (file.rel === 'studio/features/graph-rig.tsx' && body.includes('hover.set(')) ||
            (file.rel === 'studio/features/timeline-panel.tsx' && body.includes('sweptRows('));
          const hit = writes(end, file);
          // A form may submit a discrete action (search, rename, create). A held text edit already has a preview.
          if (hit && (release === 'onBlur' || release === 'onSubmit') && !reaches(file, move)) continue;
          // The blade tool is a press on the same clip, independent of the drag.
          const blade = file.rel === 'studio/features/timeline-panel.tsx' && hit === 'split_element via pressWithTool()';
          if (!discrete && !blade && hit) report('A control must commit its held value on release (' + hit + ')');
          if (!hit && writes(end, file, moves) && !reaches(file, move)) report('Hold the value during the drag before committing it');
        }
      }
      const made = n.type === 'CallExpression' && imported(file, n.callee);
      if (made && made.file === ENTRY && made.name === 'overlay') {
        const owner = file.parent.get(n);
        const name = owner?.type === 'VariableDeclarator' ? nameOf(owner.id) : null;
        let shown = false;
        walk(file.root, (m) => {
          if (m.type === 'MemberExpression' && name && nameOf(m.object) === name && field(m.property) === 'released') shown = true;
        });
        if (!shown)
          out.push({
            rule: 'held/handoff',
            file: file.rel,
            line: file.text.slice(0, n.start).split('\n').length,
            message: 'A finished drawing disappears until the stage loads its write',
            fix: 'Draw overlay().released() too. It keeps each finished drawing until the stage has drawn the saved revision.',
          });
      }
      if (n.type === 'CallExpression') {
        const first = (n.arguments as Node[])[0];
        if (
          first?.type === 'ObjectExpression' &&
          (first.properties as Node[]).some((p) => field(p.key) === 'write') &&
          isNode(n.callee) &&
          n.callee.type === 'MemberExpression' &&
          isHand(file, n.callee.object) &&
          field(n.callee.property) === 'hold'
        )
          report('Use an adapter created with picture()');
        const ref = imported(file, n.callee);
        if (ref?.file === ENTRY && ref.name === 'heldField') {
          const draw = bodyOf((n.arguments as Node[])[3]);
          if (!draw || !returnsChange(draw)) report('A held field must return a stage change from its preview');
          for (const f of (n.arguments as Node[]).slice(1, 4)) {
            const hit = writes(f, file, moves);
            if (hit) report('A field preview writes the project (' + hit + ')', 'held/write');
          }
        }
      }
      if (factory(file, n)) {
        const edit = (n.arguments as Node[])[0];
        if (edit?.type !== 'ObjectExpression' || (edit.properties as Node[]).some((p) => p.type === 'SpreadElement'))
          report('Declare the edit callbacks directly in the adapter so their writes can be checked');
      }
      if (n.type === 'ObjectExpression') {
        const get = (name: string) => properties.findLast((p) => field(p.key) === name)?.value;
        const type = get('type');
        if (file.rel !== STAGE && ((isNode(type) && type.value === 'tune') || (get('tune') && file.rel !== 'studio/features/native-stage.tsx')))
          report('Only preview-stage.ts may send stage tune messages', 'held/stage');
        if (get('frame') && (get('undraw') || get('draw')) && !factory(file, file.parent.get(n))) report('Build the adapter with picture() from held-stage.ts');
        if (factory(file, file.parent.get(n))) {
          const draw = bodyOf(get('draw'));
          const timer = draw && waits(file, draw, true);
          if (timer)
            out.push({
              rule: 'held/late',
              file: file.rel,
              line: file.text.slice(0, n.start).split('\n').length,
              message: 'An adapter draws from ' + timer,
              fix: LATE,
            });
          const kind = imported(file, file.parent.get(n)?.callee)?.name;
          if (kind !== 'offstage' && (!draw || !returnsChange(draw))) report('A picture adapter must return a stage change from draw');
          if (kind === 'offstage') {
            const frame = get('frame');
            const why = isNode(frame) && (frame.properties as Node[] | undefined)?.find((p) => field(p.key) === 'not')?.value;
            if (!isNode(why) || typeof why.value !== 'string' || !why.value.trim()) report('Explain why this adapter does not affect the picture');
          }
          for (const prop of ['draw', 'doc', 'undraw', 'drop', 'refresh', 'settle']) {
            const value = get(prop);
            if (!isNode(value)) continue;
            const hit = writes(value, file, moves);
            if (hit) report('A held adapter may write only in write(), found ' + hit + ' in ' + prop, 'held/write');
          }
        }
      }
      if (n.type !== 'JSXOpeningElement') return;
      const tag = imported(file, n.name)?.name ?? nameOf(n.name);
      if (!tag || !['NumberField', 'Slider', 'ColorValue'].includes(tag)) return;
      const attr = (name: string) => (n.attributes as Node[]).find((a) => nameOf(a.name) === name);
      const move = attr(tag === 'ColorValue' ? 'onMove' : 'onChange');
      const body = isNode(move?.value) ? move.value.expression : null;
      const key = file.rel.slice('studio/features/'.length, -4) + ':' + tag;
      if (isNode(body) && reaches(file, body)) {
        const end = tag === 'ColorValue' && attr('onChange');
        if (end && isNode(end.value) && isNode(end.value.expression) && writes(end.value.expression, file))
          report('A picture control must commit its held value on release');
        return;
      }
      const route = routes.get(key);
      if (isNode(body) && (other.get(key) ?? 0) > 0 && (!route || route.test(file.text.slice(body.start, body.end)))) {
        other.set(key, other.get(key)! - 1);
        return;
      }
      report('<' + tag + '> needs a live preview during the gesture');
    });
  }
  // Guard the import itself. Passing a function on, renaming it or re-exporting it cannot bypass the boundary.
  for (const file of infos.values()) {
    if (file.rel === ENTRY) continue;
    walk(file.root, (n) => {
      if (!['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression'].includes(n.type) || !isNode(n.source)) return;
      const from = resolveImport(file.rel, String(n.source.value), known);
      if (from !== MACHINE && from !== STAGE && from !== ENTRY && from !== MAPPING && from !== TUNING) return;
      const specs = (n.specifiers ?? []) as Node[];
      for (const s of specs.length ? specs : [n]) {
        const name = s.type === 'ImportNamespaceSpecifier' ? '*' : (field(s.imported ?? s.local) ?? '*');
        const privateApi =
          from === MACHINE ||
          (from === TUNING && file.rel !== STAGE) ||
          (from === MAPPING && ['*', 'mappingDraft', 'saveMapping'].includes(name)) ||
          (from === STAGE && ['*', 'tune', 'tuneAll', 'untune'].includes(name));
        const reserved =
          from === ENTRY &&
          (name === '*' ||
            (name === 'overlay' && !['studio/features/shape-tool.tsx', 'studio/features/pen-tool.tsx'].includes(file.rel)) ||
            (name === 'offstage' && !['studio/features/held-graph.ts', 'studio/features/held-track-volume.ts'].includes(file.rel)) ||
            (name === 'recording' && file.rel !== 'studio/features/held-take.ts') ||
            (name === 'removeHeld' && file.rel !== 'studio/features/held-keys.ts'));
        if (!privateApi && !reserved) continue;
        out.push({
          rule: 'held/stage',
          file: file.rel,
          line: file.text.slice(0, s.start).split('\n').length,
          message: name + ' from ' + from + ' bypasses the shared picture edit lifecycle',
          fix: 'Import held and picture from studio/features/held-stage.ts.',
        });
      }
    });
  }
  handlers((file, tag, prop, e, a) => {
    if (!isHeld(tag, prop)) return;
    // Moves are checked with the spread handlers above.
    const timer = !MOVES.has(prop) && waits(file, e);
    if (timer)
      out.push({
        rule: 'held/late',
        file: file.rel,
        line: file.text.slice(0, a.start).split('\n').length,
        message: `<${tag}> ${prop} holds its value from ${timer}`,
        fix: LATE,
      });
    const w = writes(e, file, moves);
    if (w)
      out.push({
        rule: 'held/write',
        file: file.rel,
        line: file.text.slice(0, a.start).split('\n').length,
        message: `<${tag}> ${prop} writes the project while it is held (${w})`,
        fix: "Hold the value through the held-value module while it moves (studio/features/held-stage.ts, hold on each move, commit when it ends, in the control's onEnd / onChangeEnd / onBlur / onSubmit).",
      });
  });
  return out;
}
