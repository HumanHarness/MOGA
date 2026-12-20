// A reply's tool calls, each one row: its own icon, its name in the Studio's language, and what it looked at or
// changed, read from the arguments that say it (the frames of a composition, the element and the props it set). A call
// that changed an element says where that change stands (waiting for a look, accepted, rolled back), as the change
// list under the reply does. Settings picks every call on its own row ('list') or runs of looking and changing folded
// into a group each ('groups'). Under a call, the elements it read, added, changed or removed, as chips that show
// each in the preview (call-chips.tsx).
import { DEFAULT_ICON, LOOK } from '../ui/labels';
import { compositionIcon, compositionLabel } from './labels';
import { info } from '../store';
import { computed, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { attrWord } from './attr-labels';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { Dot } from '../ui/surface';
import type { Message, ToolCall, Unit } from '../api';
import { CallChips } from './call-chips';
import { openCompare, pending, unitName, unitState, unitsOf, lastOf } from './review';

/** A key built from a name: it may have no words, which tr answers with the key itself. */
type Key = Parameters<typeof tr>[0];
/** An agent's own file and shell tools under the names the Studio's words use (DeepSeek's are lower case). */
const FILE_TOOL: Record<string, string> = { read: 'Read', write: 'Write', edit: 'Edit', ls: 'LS', find: 'Glob', grep: 'Grep', bash: 'Bash' };
/** A tool's name as MOGA's registry or the agent's tools know it: no MCP prefix, file tools by one name. */
export const baseName = (name: string) => {
  const n = name.replace(/^mcp__moga__/, '');
  return FILE_TOOL[n] ?? n;
};
/** Operations renamed since a chat was had (ops/registry.ts OLD_NAMES): an old reply still names its tools. */
const RENAMED: Record<string, string> = { layers_at: 'elements_at', AskUserQuestion: 'ask_person' };
/** A tool by its name in the Studio's language (studio/locales/tool.yml); one with no name there (another MCP
 * server's) shows as it is called. */
export const toolName = (name: string) => {
  const key = `tool.${RENAMED[baseName(name)] ?? baseName(name)}`;
  const said = tr(key as Key);
  return said.endsWith(key) ? name : said;
};

/** The composition a call works on (its input's composition, or the name of one it makes, reads or labels). */
const NAMED = new Set(['get_composition', 'new_composition', 'put_composition', 'delete_composition']);
const callComposition = (c: ToolCall): string | undefined => {
  const i = (c.input ?? {}) as { composition?: unknown; name?: unknown };
  const n = typeof i.composition === 'string' ? i.composition : NAMED.has(c.name) && typeof i.name === 'string' ? i.name : undefined;
  return n && info()?.compositions.some((x) => x.name === n) ? n : undefined;
};
/** A call on a composition is in its colour label; one that makes, reads or labels it shows its icon too. */
const callInk = (c: ToolCall): Tone | undefined => {
  const n = callComposition(c);
  return n ? LOOK[compositionLabel(n)].ink : undefined;
};
const callIcon = (c: ToolCall): IconName => {
  if (c.name === 'new_composition') return iconOf(c.name);
  const n = callComposition(c);
  return n && (NAMED.has(c.name) || c.name === 'set_label') ? compositionIcon(n) : iconOf(c.name);
};

const ICON: Record<string, IconName> = {
  // looking
  look: 'scan-eye',
  still: 'scan-eye',
  sheet: 'layout-grid',
  preview: 'film',
  elements_at: 'layers',
  layers_at: 'layers',
  get_composition: DEFAULT_ICON,
  set_label: 'palette',
  list_compositions: DEFAULT_ICON,
  get_asset: 'shapes',
  list_assets: 'shapes',
  list_motion: 'list',
  motion: 'list',
  list_tokens: 'palette',
  taste: 'palette',
  list_styles: 'palette',
  find_media: 'image',
  list_media: 'image',
  search: 'search',
  browse: 'search',
  lookup: 'search',
  load_tools: 'search',
  read_item: 'file-code',
  lint: 'ruler',
  check_lint_rule: 'ruler',
  compare: 'git-compare',
  reference_frame: 'video',
  render: 'video',
  info: 'info',
  // changing
  set_props: 'sliders-horizontal',
  set_motion: 'wand-sparkles',
  set_keyframe: 'pencil-line',
  stagger_layers: 'chart-no-axes-gantt',
  move_element: 'move',
  patch_composition: 'file-pen',
  put_composition: 'file-pen',
  put_asset: 'file-pen',
  new_composition: 'layers-plus',
  set_format: 'rectangle-horizontal',
  nest_composition: 'combine',
  nest_elements: 'combine',
  add_code: 'file-code',
  add_adjustment: 'sliders-horizontal',
  add_sound: 'audio-lines',
  add_captions: 'captions',
  import_file: 'folder-input',
  import_package: 'box',
  hub_import: 'box',
  remove: 'trash',
  delete_composition: 'trash',
  delete_asset: 'trash',
  add_note: 'feedback-pin',
  reply_note: 'feedback-pin',
  mark_example: 'thumbs-up',
  pick_variant: 'git-compare',
  snapshot: 'bookmark',
  undo: 'undo-2',
  redo: 'undo-2',
  restore: 'undo-2',
  // the agent's own tools
  Read: 'file-text',
  Write: 'file-pen',
  Edit: 'file-pen',
  MultiEdit: 'file-pen',
  LS: 'folder-open',
  Glob: 'search',
  Grep: 'search',
  Bash: 'terminal',
  ask_person: 'message-circle-question-mark',
  AskUserQuestion: 'message-circle-question-mark',
  WebFetch: 'globe',
  WebSearch: 'globe',
  Task: 'bot',
  Agent: 'bot',
  TodoWrite: 'list-checks',
  Skill: 'sparkles',
  ToolSearch: 'search',
};
export const iconOf = (name: string): IconName => ICON[baseName(name)] ?? 'wrench';

/** The calls that change the project (a commit in its history), as against those that only look. */
const CHANGES = new Set(
  (
    'set_props set_motion set_keyframe stagger_layers move_element patch_composition put_composition put_asset new_composition ' +
    'set_format nest_composition add_code add_sound add_captions import_file import_package hub_import remove ' +
    'delete_composition delete_asset pick_variant undo redo restore Write Edit MultiEdit'
  ).split(' '),
);
export const changes = (c: ToolCall) => CHANGES.has(baseName(c.name));

// ---- what a call was about, from the arguments that say it
type In = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v ? v : '');
const sep = () => tr('common.list_sep');
/** A word of the Studio's for a key, or the key itself when it has none. */
const word = (key: string, fallback: string) => {
  const said = tr(key as Key);
  return said.endsWith(key) ? fallback : said;
};
/** A property a call sets, in words: an element attribute's (attr-labels.ts, as the properties panel names it), else a
 * word of the call's own (call.prop: an ease, a delay, a component's state), else as it is written. */
const propWord = (k: string) => attrWord(k) ?? word(`call.prop.${k}`, k);
/** Times as the call gave them: seconds (2 → 2s), frames and beats as written ("80f", "4b"); a list (or a list sent
 * as text, as some models do) joined. */
function times(t: unknown): string {
  let v = t;
  if (typeof v === 'string' && v.trim().startsWith('['))
    try {
      v = JSON.parse(v);
    } catch {
      /* shown as written */
    }
  const one = (x: unknown) => (typeof x === 'number' ? `${+x.toFixed(2)}s` : String(x));
  return Array.isArray(v) ? v.map(one).join(sep()) : v === undefined || v === null || v === '' ? '' : one(v);
}
/** A value as a person reads it: a colour token by its role's name ({md.sys.color.primary} → 主色), else as it is. */
function value(v: unknown): string {
  const token = typeof v === 'string' ? /^\{md\.sys\.color\.([a-z-]+)\}$/.exec(v) : null;
  if (token) return word(`call.color.${token[1]}`, token[1]!);
  if (typeof v === 'string') return v.length > 24 ? `${v.slice(0, 24)}…` : v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '…';
}
const propsOf = (p: unknown) =>
  Object.entries(p && typeof p === 'object' ? (p as In) : {})
    .map(([k, v]) => `${propWord(k)} ${value(v)}`)
    .join(sep());
/** "teaser › headline": a composition and the element in it, either may be missing. */
const where = (...parts: unknown[]) => parts.map(str).filter(Boolean).join(' › ');
const ids = (xs: unknown, key: string) => (Array.isArray(xs) ? xs.map((x) => (typeof x === 'string' ? x : str((x as In)?.[key]))).filter(Boolean) : []);
const span = (i: In) => (i.from !== undefined || i.to !== undefined ? `${times(i.from ?? 0)}–${times(i.to ?? '')}` : '');
const join = (...parts: string[]) => parts.filter(Boolean).join(' · ');
/** The element a call names (element; layer in a call made before it was renamed). */
const one = (i: In) => str(i.element) || str(i.layer);
/** The elements a call names: elements as ids or as { element } items (layers, { layer }, before the rename). */
const many = (i: In) => [...ids(i.elements, 'element'), ...ids(i.layers, 'layer')];
const several = (i: In) => Array.isArray(i.elements) || Array.isArray(i.layers);

/** What a call looked at or changed, in a few words: "teaser · 2s、6s", "headline · 字号 136、颜色 主色". */
export function aboutOf(c: ToolCall): string {
  const i: In = c.input && typeof c.input === 'object' ? (c.input as In) : {};
  const comp = str(i.composition) || str(i.asset);
  switch (baseName(c.name)) {
    case 'ask_person':
    case 'AskUserQuestion':
      // the tags of what it asked (时长 · 画幅), else the first question
      return Array.isArray(i.questions)
        ? (i.questions as In[])
            .map((q) => str(q.header) || str(q.question))
            .filter(Boolean)
            .join(sep())
        : '';
    case 'look':
      return join(where(comp || str(i.reference) || str(i.component) || str(i.example), i.element), i.t !== undefined ? times(i.t) : span(i));
    case 'still':
    case 'elements_at':
    case 'layers_at':
      return join(comp, times(i.t), i.to !== undefined ? `– ${times(i.to)}` : '');
    case 'preview':
    case 'render':
      return join(where(comp, i.element), span(i));
    case 'get_composition':
    case 'patch_composition':
      if (baseName(c.name) === 'get_composition') return where(i.name ?? i.composition, i.element);
      return join(str(i.name) || str(i.composition), patchAbout(i.patch));
    case 'set_props':
      return several(i) ? many(i).join(sep()) : join(one(i), propsOf(i.props));
    case 'set_motion':
      return several(i)
        ? many(i).join(sep())
        : join(
            one(i),
            (Array.isArray(i.motion) ? (i.motion as In[]) : [])
              .map((m) => [str(m.use), m.at !== undefined ? times(m.at) : ''].filter(Boolean).join(' '))
              .join(sep()),
          );
    case 'set_keyframe':
      return join(
        one(i),
        [propWord(str(i.prop)), i.at !== undefined ? times(i.at) : '', i.to !== undefined ? `→ ${value(i.to)}` : ''].filter(Boolean).join(' '),
      );
    case 'stagger_layers':
      return join(many(i).join(sep()), i.each !== undefined ? times(i.each) : '');
    case 'move_element':
      return join(
        [...ids(i.elements, 'id'), str(i.element)].filter(Boolean).join(sep()),
        str(i.into) ? `→ ${str(i.into)}` : '',
        i.to !== undefined ? times(i.to) : '',
      );
    case 'new_composition':
      return join(
        str(i.name),
        word(`call.format.${str(i.format)}`, str(i.format)),
        i.duration !== undefined ? times(i.duration) : '',
        i.fps ? `${i.fps}fps` : '',
      );
    case 'nest_composition':
      return join(`${str(i.nested)} → ${comp}`, i.start !== undefined ? times(i.start) : '');
    case 'add_sound':
      return join(`${str(i.src).replace(/^.*\//, '')} → ${comp}`, i.at !== undefined ? times(i.at) : '');
    case 'add_code':
      return where(comp, i.id ?? 'code');
    case 'list_motion':
      return str(i.role) ? word(`call.role.${str(i.role)}`, str(i.role)) : tr('call.all');
    case 'find_media':
      return join(str(i.query), str(i.kind) ? word(`call.kind.${str(i.kind)}`, str(i.kind)) : '', str(i.dir) || tr('call.computer'));
    case 'search':
    case 'browse':
      return join(
        str(i.q),
        [i.kind ?? []]
          .flat()
          .map((k) => word(`call.kind.${str(k)}`, str(k)))
          .join(sep()),
        str(i.composition),
        str(i.folder),
        str(i.tag) ? `#${str(i.tag)}` : '',
      );
    case 'load_tools':
      return ids(i.names, 'name').join(sep());
    case 'lookup':
      return typeof i.ref === 'string' ? i.ref : where((i.ref as In)?.kind, (i.ref as In)?.id);
    case 'Bash':
      return str(i.command);
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
      return str(i.file_path) || str(i.path);
    case 'LS':
      return str(i.path);
    case 'Glob':
    case 'Grep':
      return join(str(i.pattern), str(i.path));
    default: {
      // another tool: the first of these its input names
      const k = ['composition', 'asset', 'name', 'layer', 'element', 'id', 'reference', 'path', 'query', 'q', 'url'].find((x) => str(i[x]));
      return k ? str(i[k]) : '';
    }
  }
}
/** What a JSON Patch did, by the part of the document it touched: 背景 主色、新增 logo、btn. */
function patchAbout(patch: unknown): string {
  const ops = Array.isArray(patch) ? (patch as In[]) : [];
  return ops
    .map((p) => {
      const path = str(p.path);
      if (path === '/elements' && Array.isArray(p.value)) return tr('call.added', { names: ids(p.value, 'id').join(sep()) });
      if (/^\/elements\/-$/.test(path)) return tr('call.added', { names: str((p.value as In)?.id) || '…' });
      if (p.op === 'remove') return tr('call.removed', { names: path.split('/').pop() ?? path });
      const last = path.split('/').filter(Boolean).pop() ?? path;
      return p.value !== undefined && typeof p.value !== 'object' ? `${propWord(last)} ${value(p.value)}` : propWord(last);
    })
    .join(sep());
}

// ---- where a change stands, from the change list under the reply
/** The elements a call changed: the ones its arguments name, in the composition it worked on. */
function unitsOfCall(c: ToolCall, units: Unit[]): Unit[] {
  if (!changes(c) || !units.length) return [];
  const i: In = c.input && typeof c.input === 'object' ? (c.input as In) : {};
  const comp = str(i.composition) || str(i.name);
  const named = new Set([one(i), str(i.id), ...many(i), ...ids(i.elements, 'id')].filter(Boolean));
  if (Array.isArray(i.patch))
    for (const p of i.patch as In[]) {
      if (Array.isArray(p.value)) for (const id of ids(p.value, 'id')) named.add(id);
      else if (str((p.value as In)?.id)) named.add(str((p.value as In).id));
      const m = /^\/elements\/([^/]+)/.exec(str(p.path));
      if (m && !/^\d+$|^-$/.test(m[1]!)) named.add(m[1]!);
    }
  return units.filter((u) =>
    u.kind === 'layer'
      ? named.has(u.layer!) && (!comp || !u.composition || u.composition === comp)
      : u.kind === 'composition' && !named.size && !!comp && u.composition === comp,
  );
}
/** Where a call's change stands: any element still waiting says so first, then any taken back, then kept. */
function standing(us: Unit[]): { label: string; tone: 'primary' | 'good-strong' | 'destructive' | 'muted-foreground'; waiting: boolean } | null {
  if (!us.length) return null;
  if (us.some(pending)) return { label: tr('call.waiting'), tone: 'primary', waiting: true };
  const states = us.map(unitState).filter(Boolean);
  const back = states.find((s) => s!.tone === 'bad');
  if (back) return { label: back.label, tone: 'destructive', waiting: false };
  const kept = states.find((s) => s!.tone === 'good');
  return kept ? { label: kept.label, tone: 'muted-foreground', waiting: false } : null;
}

// ---- rows
const INK = { primary: 'text-primary', 'good-strong': 'text-good-strong', destructive: 'text-destructive', 'muted-foreground': 'text-muted-foreground' };
export type Call = ToolCall & { running?: boolean };
const BODY = 'text-(length:--type-body-medium) leading-(--type-body-medium-line) tracking-(--type-body-medium-tracking)';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line) tracking-(--type-body-small-tracking)';

/** What a call was given, as JSON, under its row. */
function Input(props: { c: Call; inset: string }) {
  return (
    <View class={`${props.inset} rounded-(--radius-sm) bg-surface-container px-(--space-4) py-(--space-3)`} testID="tool-call-input">
      <Text class="font-mono text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
        {JSON.stringify(props.c.input ?? {}, null, 1)}
      </Text>
    </View>
  );
}

/** One call: its icon (a dot while it runs, a cross when it failed), its name, what it was about, and where its
 * change stands; pressed, what it was given. `small` is the size inside a group. */
export function CallRow(props: { c: Call; m: Message; small?: boolean }) {
  const open = signal(false);
  const c = props.c;
  const failed = c.ok === false;
  const type = props.small ? SMALL : BODY;
  const about = aboutOf(c);
  const units = () => unitsOfCall(c, unitsOf(props.m));
  const stand = () => standing(units());
  return (
    <View class="gap-(--space-1)" testID="tool-call">
      <View class="flex-row items-center gap-(--space-2)">
        <Press
          onPress={() => open.set(!open())}
          accessibilityLabel={tr('call.show_input', { name: toolName(c.name) })}
          testID="tool-call-press"
          class={`min-w-0 flex-1 flex-row items-center gap-(--space-3) rounded-(--radius-sm) ${props.small ? 'px-(--space-2)' : '-mx-(--space-2) px-(--space-2)'} ${props.small ? 'py-(--space-1)' : 'py-(--space-2)'} hover:bg-surface-container`}
        >
          <View class="w-(--space-5) items-center justify-center">
            {c.running ? (
              <Dot tone="primary" />
            ) : (
              <Icon name={failed ? 'x' : callIcon(c)} size={props.small ? 14 : 16} tone={failed ? 'destructive' : (callInk(c) ?? 'muted-foreground')} />
            )}
          </View>
          <Text class={`${type} shrink-0 font-medium ${failed ? 'text-destructive' : 'text-foreground'}`}>{toolName(c.name)}</Text>
          <If when={about}>
            <Text class={`${type} min-w-0 flex-1 truncate text-muted-foreground`} testID="tool-call-about">
              {about}
            </Text>
          </If>
        </Press>
        <If when={stand()}>
          <Press
            onPress={() => {
              const u = units()[0]!;
              openCompare({ from: props.m.checkpoint!, to: lastOf(props.m)!, title: unitName(u), unit: u });
            }}
            accessibilityLabel={tr('review.compare_unit', { name: unitName(units()[0]!) })}
            class="shrink-0 flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-surface-container"
            testID="tool-call-change"
          >
            {stand()!.waiting ? <Dot tone="primary" /> : null}
            <Text class={`text-(length:--type-label-medium) leading-(--type-label-medium-line) tracking-(--type-label-medium-tracking) ${INK[stand()!.tone]}`}>
              {stand()!.label}
            </Text>
          </Press>
        </If>
      </View>
      <CallChips c={c} m={props.m} inset={props.small ? 'ml-(--space-7) pl-(--space-2) pb-(--space-1)' : 'ml-(--space-7) pb-(--space-1)'} />
      <If when={open()}>
        <Input c={c} inset="ml-(--space-8)" />
      </If>
    </View>
  );
}

/** Calls one after another that all look, or all change, folded into one line: their icons, how many, and what they
 * were about; pressed, a row each. A group with a failed or running call opens by itself. */
export function CallGroup(props: { calls: Call[]; m: Message }) {
  // kept while the group grows (a reply calling the same kind of tool again), so it stays as the person left it
  const change = changes(props.calls[0]!);
  const failed = () => props.calls.filter((c) => c.ok === false).length;
  const busy = () => props.calls.some((c) => c.running);
  const open = signal(failed() > 0 || busy());
  const icons = () => [...new Set(props.calls.map((c) => iconOf(c.name)))].slice(0, 3);
  const about = () => [...new Set(props.calls.map((c) => aboutOf(c).split(' · ')[0]!).filter(Boolean))].join(tr('common.list_sep'));
  return (
    <View class="rounded-(--radius) bg-surface-container-low" testID="tool-call-group">
      <Press
        onPress={() => open.set(!open())}
        accessibilityLabel={open() ? tr('call.hide_group') : tr('call.show_group')}
        class="flex-row items-center gap-(--space-3) rounded-(--radius) px-(--space-3) py-(--space-3) hover:bg-surface-container"
        testID="tool-call-group-toggle"
      >
        <View class="flex-row items-center gap-(--space-1)">
          <Each of={icons()}>{(name) => <Icon name={name()} size={14} tone={change ? 'on-secondary-container' : 'muted-foreground'} />}</Each>
        </View>
        <If when={busy()}>
          <Dot tone="primary" />
        </If>
        <Text class="shrink-0 tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) tracking-(--type-label-large-tracking) font-medium text-foreground">
          {change ? tr('call.changed', { n: props.calls.length }) : tr('call.looked', { n: props.calls.length })}
        </Text>
        <Text class={`${SMALL} min-w-0 flex-1 truncate text-muted-foreground`}>{about()}</Text>
        <If when={failed()}>
          <Text class={`${SMALL} shrink-0 text-destructive`}>{tr('call.failed', { n: failed() })}</Text>
        </If>
        <Icon name={open() ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
      </Press>
      <If when={open()}>
        <View class="px-(--space-2) pb-(--space-2)">
          <Each of={props.calls} key={callKey}>
            {(c) => <CallRow c={c()} m={props.m} small />}
          </Each>
        </View>
      </If>
    </View>
  );
}

/** Calls that came together, as Settings shows them: a row each, or runs of looking and of changing as groups (a
 * run of one stays a row). */
/** A call's row key: the same while the call stands as it did (what the person opened in it stays as the reply goes
 * on), new once it finishes or fails. */
const callKey = (c: Call, i: number) => `${i}:${c.name}:${c.ok}:${!!c.running}`;

export function Calls(props: { calls: Call[]; m: Message; grouped: boolean }) {
  const runs = computed(() => {
    const out: Call[][] = [];
    for (const c of props.calls) {
      const last = out[out.length - 1];
      if (last && changes(last[0]!) === changes(c)) last.push(c);
      else out.push([c]);
    }
    return out;
  });
  return (
    <If
      when={props.grouped}
      else={
        <View testID="tool-calls">
          <Each of={props.calls} key={callKey}>
            {(c) => <CallRow c={c()} m={props.m} />}
          </Each>
        </View>
      }
    >
      <View class="gap-(--space-2)" testID="tool-calls">
        {/* a group keeps its row while it grows; a call alone keeps its own while it stands as it did */}
        <Each of={runs()} key={(run, i) => (run.length > 1 ? `group:${i}:${changes(run[0]!)}` : `call:${i}:${callKey(run[0]!, 0)}`)}>
          {(run) => (run().length > 1 ? <CallGroup calls={run()} m={props.m} /> : <CallRow c={run()[0]!} m={props.m} />)}
        </Each>
      </View>
    </If>
  );
}
