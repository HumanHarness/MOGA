// The conversation: messages with what they quote and the tools the agent used, and a composer that takes quotes,
// @-mentions and /skills the way Tobs' composer does (the query after @ or / opens a list; picking one makes a chip).
import { computed, effect, Image, keymap, Scroll, signal, Text, untracked, View, type ViewRef } from 'nsh';
import { Button as Press, TextView } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { spot } from '../ui/spot';
import { Chip } from '../ui/chip';
import { Picker } from '../ui/select';
import { TextField } from '../ui/field';
import { Dot, Empty } from '../ui/surface';
import { Icon, type IconName } from '../ui/icon';
import { base, op, type Engine, type Example, type Message, type Quote, type Ref } from '../api';
import {
  chat,
  chats,
  composition,
  deleteChat,
  focusRef,
  info,
  renameChat,
  sessionsOpen,
  tabs,
  watchSessions,
  withTab,
  openComposition,
  playhead,
  playing,
  selection,
  draftQuotes,
  defaultEngine,
  draftRefs,
  draftSkill,
  engines,
  examples,
  references,
  mention,
  dragging,
  newChat,
  openChat,
  quote,
  send,
  sendingTo,
  tell,
  nextEngine,
  skills,
  stop,
  timeline,
  restoreTo,
  versions,
  listedAsNote,
} from '../store';

// replies taken back with 回到这条之前: the version to return to if that is undone
const undo = signal<Record<string, string>>({});
import { quoteLabel } from './describe';
import { quoteSelection } from './feedback';

const ENGINE_NAME: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', deepseek: 'DeepSeek' };
const TOOL_NAME: Record<string, string> = {
  mark_example: '记录例子',
  guard_example: '守护反例',
  promote_example: '复用正例',
  use_template: '插入模板',
  set_props: '改属性',
  new_composition: '新建合成',
  set_format: '改画幅帧率',
  undo: '撤回',
  redo: '重做',
  set_motion: '改动效',
  patch_composition: '改文档',
  lint: '检查',
  check_examples: '查反例',
  still: '看画面',
  preview: '预览',
  judge: '模型评审',
};

const fallbackEngine = () => defaultEngine() ?? chat()?.engine ?? engines().find((e) => e.ok)?.id ?? 'deepseek';

// Like Cursor's chat: one conversation at a time with a way back to all of them, and a new one a click away.
function Header() {
  const open = () => {
    sessionsOpen.set(true);
    watchSessions();
  };
  return (
    <View class="h-12 flex-row items-center gap-(--space-2) px-(--space-3)">
      <If when={sessionsOpen()} else={<IconButton icon="chevron-left" label="所有对话" onPress={open} testID="sessions" />}>
        <Text class="pl-(--space-3) text-(length:--type-body-medium) leading-(--type-body-medium-line) font-semibold text-foreground">所有对话</Text>
      </If>
      <View class="flex-1">
        <If when={!sessionsOpen()}>
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground" testID="chat-title">
            {chat()?.title ?? '新对话'}
          </Text>
        </If>
      </View>
      <IconButton icon="square-pen" label="新对话" onPress={() => newChat(fallbackEngine())} testID="new-chat" />
    </View>
  );
}

const ago = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
};

/** Every conversation, newest first, searchable; the ones an agent is still answering say so. */
function Sessions() {
  const query = signal('');
  const renaming = signal<string | null>(null);
  const title = signal('');
  const shown = computed(() => {
    const q = query().trim().toLowerCase();
    return chats().filter((c) => !q || c.title.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q));
  });
  return (
    <View class="flex-1 gap-(--space-3) px-(--space-4) pb-(--space-4)">
      <TextField value={query()} onChange={query.set} label="搜索对话" placeholder="搜索对话" icon="search" testID="session-search" />
      <Scroll class="flex-1" contentClass="gap-(--space-2)" testID="session-list">
        <If when={shown().length} else={<Empty icon="message-square" title="还没有对话" body="点右上角开一个新对话。" />}>
          {shown().map((c) => (
            <View
              class={`flex-row items-center gap-(--space-2) rounded-(--radius-lg) pr-(--space-2) ${c.id === chat()?.id ? 'bg-secondary-container' : 'hover:bg-surface-container'}`}
              testID={`session-${c.id}`}
            >
              <Press
                onPress={() => openChat(c.id)}
                class="flex-1 flex-row items-start gap-(--space-4) py-(--space-3) pl-(--space-4)"
                accessibilityLabel={`打开对话 ${c.title}`}
              >
                <View class="pt-(--space-2)">
                  <Dot tone={c.status === 'running' ? 'primary' : c.status === 'error' ? 'bad' : 'muted'} />
                </View>
                <View class="flex-1 gap-(--space-1)">
                  <If
                    when={renaming() === c.id}
                    else={
                      <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{c.title}</Text>
                    }
                  >
                    <TextField
                      value={title()}
                      onChange={title.set}
                      autoFocus
                      onSubmit={async () => {
                        await renameChat(c.id, title());
                        renaming.set(null);
                      }}
                      label="对话名字"
                      testID="session-title"
                    />
                  </If>
                  <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                    {c.status === 'running' ? '正在回答…' : c.preview || '还没有消息'}
                  </Text>
                  <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{`${ENGINE_NAME[c.engine] ?? c.engine} · ${c.count} 条 · ${ago(c.last)}`}</Text>
                </View>
              </Press>
              <IconButton
                icon="type"
                label={`重命名 ${c.title}`}
                size="sm"
                onPress={() => {
                  title.set(c.title);
                  renaming.set(c.id);
                }}
              />
              <IconButton icon="trash" label={`删除 ${c.title}`} size="sm" onPress={() => deleteChat(c.id)} />
            </View>
          ))}
        </If>
      </Scroll>
    </View>
  );
}

/** Shows a quoted moment again: its composition at its time, with the region that was circled. */
function revisit(q: Quote) {
  if (q.kind !== 'moment') return;
  if (q.composition !== composition()) openComposition(q.composition);
  playing.set(false);
  playhead.set(q.t);
  selection.set({ scope: 'frame', t: q.t, region: q.region, layers: q.layers, label: quoteLabel(q, examples(), timeline()?.notes) });
}

function QuoteCard(props: { q: Quote; mine: boolean }) {
  const all = chat()?.messages ?? [];
  const q = props.q;
  const text = q.kind === 'message' ? (q.excerpt ?? all.find((m) => m.id === q.message)?.text ?? '') : quoteLabel(q, examples(), timeline()?.notes);
  const e = q.kind === 'example' ? examples().find((x) => x.id === q.id) : undefined;
  const card = (
    <View
      class={`flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-3) py-(--space-2) ${props.mine ? 'bg-surface-container-lowest/50' : 'bg-surface-container-high'}`}
    >
      <Icon
        name={q.kind === 'moment' ? 'scan' : q.kind === 'example' ? (e?.verdict === 'good' ? 'thumbs-up' : 'thumbs-down') : 'quote'}
        size={16}
        tone="muted-foreground"
      />
      <Text class="line-clamp-2 flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{text}</Text>
    </View>
  );
  return q.kind === 'moment' ? (
    <Press onPress={() => revisit(q)} accessibilityLabel={`回到 ${text}`} class="rounded-(--radius-sm) active:opacity-80" testID="quote-moment">
      {card}
    </Press>
  ) : (
    card
  );
}

// a reply's Markdown at the conversation's size: body text, small headings, compact lists and code
const MD = {
  paragraph: 'text-(length:--type-body-medium) leading-(--type-body-medium-line)',
  heading: 'mt-(--space-3) text-(length:--type-body-medium) leading-(--type-body-medium-line) font-semibold',
  list: 'gap-(--space-1)',
  code: 'rounded-(--radius-sm) bg-surface-container-high px-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line)',
  codeBlock: 'rounded-(--radius) text-(length:--type-body-small) leading-(--type-body-small-line)',
};

/** The tools a turn used, once each, with how many times; a failed one in the error tone. */
function Tools(props: { tools: NonNullable<Message['tools']> }) {
  const used = new Map<string, { n: number; failed: boolean }>();
  for (const t of props.tools) {
    const u = used.get(t.name) ?? { n: 0, failed: false };
    used.set(t.name, { n: u.n + 1, failed: u.failed || t.ok === false });
  }
  return (
    <View class="flex-row flex-wrap items-center gap-x-(--space-3) gap-y-(--space-2) pt-(--space-2)">
      <Icon name="wrench" size={16} tone="muted-foreground" />
      {[...used].map(([name, u]) => (
        <Text
          class={`text-(length:--type-label-small) leading-(--type-label-small-line) ${u.failed ? 'text-destructive' : 'text-muted-foreground'}`}
        >{`${TOOL_NAME[name] ?? name}${u.n > 1 ? ' ×' + u.n : ''}`}</Text>
      ))}
    </View>
  );
}

/** What the agent asked before going on (a command, an edit your settings do not allow by themselves): 允许 or 不行
 * while it waits, then what was answered. */
function Asked(props: { a: NonNullable<Message['asks']>[number]; running: boolean }) {
  const a = props.a;
  const answer = async (allow: boolean) => {
    const c = chat();
    if (!c) return;
    await op('answer_agent', { chat: c.id, ask: a.id, allow }).catch((e: Error) => tell(e.message));
  };
  const open = a.allow === undefined && props.running;
  return (
    <View class={`gap-(--space-2) rounded-(--radius) ${open ? 'bg-secondary-container p-(--space-3)' : ''}`} testID={`ask-${a.id}`}>
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-on-secondary-container">
        {open ? 'Agent 想做这件事，要你点头' : a.allow ? '你允许了' : '你没有允许'}
      </Text>
      <Text class="font-mono text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground" testID="ask-title">
        {a.title ?? a.tool}
      </Text>
      <If when={open}>
        <View class="flex-row gap-(--space-2)">
          <Button label="允许" icon="check" size="sm" onPress={() => void answer(true)} testID="ask-allow" />
          <Button label="不行" icon="x" variant="text" size="sm" onPress={() => void answer(false)} testID="ask-deny" />
        </View>
      </If>
    </View>
  );
}

function Bubble(props: { m: Message }) {
  const m = props.m;
  const mine = m.role === 'user';
  return (
    <View class={`gap-(--space-2) ${mine ? 'items-end pl-(--space-9)' : 'items-start pr-(--space-7)'}`} testID={`message-${m.role}`}>
      <View class={`max-w-full gap-(--space-3) rounded-(--radius-lg) px-(--space-4) py-(--space-3) ${mine ? 'bg-primary-container' : 'bg-surface-container'}`}>
        {(m.quotes ?? []).map((q) => (
          <QuoteCard q={q} mine={mine} />
        ))}
        <If when={m.skill || m.refs?.length}>
          <View class="flex-row flex-wrap gap-(--space-2)">
            {m.skill ? <Chip label={`/${m.skill}`} icon="slash" tone="primary" /> : null}
            {(m.refs ?? []).map((r) => (
              <Chip label={r.focus ? `正在看 ${tabTitle(r.kind, r.id)}` : (r.label ?? r.id)} icon={r.focus ? 'app-window' : REF_ICON[r.kind]} />
            ))}
          </View>
        </If>
        <If when={m.text}>
          {mine ? (
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-on-primary-container">{m.text}</Text>
          ) : (
            <TextView
              markdown={m.text}
              options={{ streaming: m.status === 'running' }}
              class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground"
              classes={MD}
            />
          )}
        </If>
        <If when={m.status === 'running' && !m.text}>
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">正在看画面和文档…</Text>
        </If>
        <If when={m.error}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{m.error}</Text>
        </If>
        <If when={m.tools?.length}>
          <Tools tools={m.tools ?? []} />
        </If>
        {(m.asks ?? []).map((a) => (
          <Asked a={a} running={m.status === 'running'} />
        ))}
      </View>
      <View class="flex-row items-center gap-(--space-2) px-(--space-2)">
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
          {mine ? '我' : `${ENGINE_NAME[m.engine ?? ''] ?? 'Agent'}${m.model ? ' · ' + m.model : ''}`}
        </Text>
        <Press
          onPress={() => quote({ kind: 'message', message: m.id, excerpt: m.text.slice(0, 120) })}
          accessibilityLabel="引用这条消息"
          class="rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
        >
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary">引用</Text>
        </Press>
        <If when={!mine && m.checkpoint && m.status !== 'running' && (undo()[m.id] || versions().some((c) => c.author.by?.message === m.id))}>
          <Press
            onPress={async () => {
              const back = undo()[m.id];
              if (back) {
                await restoreTo(back, false, '撤销回退');
                const { [m.id]: _, ...rest } = undo();
                undo.set(rest);
              } else {
                const now = versions()[0]?.id;
                await restoreTo(m.checkpoint!, false, `回到 Agent 这条回复之前：${m.text.slice(0, 24)}${m.text.length > 24 ? '…' : ''}`);
                if (now) undo.set({ ...undo(), [m.id]: now });
              }
            }}
            accessibilityLabel={undo()[m.id] ? '撤销回退，回到回退之前' : '回到这条回复之前：撤销它改的东西'}
            class="flex-row items-center gap-(--space-1) rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
            testID={`before-${m.id}`}
          >
            <Icon name="undo-2" size={16} tone="primary" />
            <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary">
              {undo()[m.id] ? '撤销回退' : '回到这条之前'}
            </Text>
          </Press>
        </If>
      </View>
    </View>
  );
}

// What @ can point at, in the order a person reaches for it: the tabs they have open, the feedback already given
// (comments, good and bad examples), every asset in the project, then the parts of what is on screen and templates.
type Option = {
  key: string;
  label: string;
  detail: string;
  group: string;
  icon: IconName;
  ref?: Ref;
  skill?: string;
  search?: string;
  /** Feedback rows: the file it is about and when, as one chip (teaser · 0:06–0:10), and the frame saved with it. */
  file?: { name: string; icon: IconName; time?: string };
  verdict?: 'good' | 'bad';
  thumb?: string;
  /** Something to do instead of a reference: the whole frame at the playhead goes in as a moment. */
  run?: () => void;
};
// the product's source: its codebases, and the files in them that match what is typed after @ (asked of the server,
// which searches every file; the look comes first: tokens, components, styles)
const codebases = signal<Codebase[]>([]);
/** Websites kept for their look (list_sites). */
const sites = signal<{ name: string; url: string; title: string }[]>([]);
/** A file or folder of a codebase, as browse lists it for @. */
type CodeRow = { name: string; title: string; detail: string; isFolder?: boolean };
const codeHits = signal<CodeRow[]>([]);
function codeOptions(query: string): Option[] {
  const words = query
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);
  const out: Option[] = codebases()
    .filter((c) => words.every((w) => `${c.name} 代码库 codebase`.toLowerCase().includes(w)))
    .map((c) => ({
      key: 'codebase:' + c.name,
      label: c.name,
      detail: `代码库 · ${c.files} 个文件`,
      group: '代码',
      icon: 'folder-code' as const,
      search: c.path,
      ref: { kind: 'codebase' as const, id: c.name, label: c.name },
    }));
  for (const w of sites())
    if (words.every((x) => `${w.name} ${w.title} ${w.url} 网站 官网 site`.toLowerCase().includes(x)))
      out.push({
        key: 'site:' + w.name,
        label: w.name,
        detail: `网站 · ${w.title || w.url}`,
        group: '素材',
        icon: 'globe',
        search: w.url,
        ref: { kind: 'site', id: w.name, label: w.name },
      });
  for (const f of codeHits()) {
    const at = f.name.slice(0, f.name.lastIndexOf('/'));
    out.push({
      key: 'code:' + f.name,
      label: f.title,
      detail: `${f.detail} · ${at}`,
      group: '代码',
      icon: f.isFolder ? 'folder-code' : 'file-code',
      search: f.name,
      ref: { kind: 'code', id: f.name, label: f.title },
    });
  }
  return out;
}

/** m:ss, with a tenth when either end of the stretch is not on a whole second. */
const clock = (t: number, tenth = !Number.isInteger(+t.toFixed(1))) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${tenth ? s.toFixed(1).padStart(4, '0') : String(Math.round(s)).padStart(2, '0')}`;
};
const span = (from?: number, to?: number) => {
  if (from === undefined) return undefined;
  if (to === undefined || to === from) return clock(from);
  const tenth = [from, to].some((t) => !Number.isInteger(+t.toFixed(1)));
  return `${clock(from, tenth)}–${clock(to, tenth)}`;
};
/** The file a mark is about: a reference's file name, an asset, or a composition. */
function fileOf(e: Example): { name: string; icon: IconName; time?: string } {
  const time = span(e.from ?? e.t, e.to);
  if (e.reference) return { name: e.reference.split('/').pop() ?? e.reference, icon: 'video', time };
  if (e.asset && !e.composition) return { name: e.asset, icon: 'shapes', time };
  return { name: e.composition ?? e.asset ?? e.id, icon: 'clapperboard', time };
}
/** Where a piece of feedback sits, as a path: project › scene › element (the file and its time are in the chip). */
const whereOf = (scene?: string, element?: string) => [info()?.name, scene, element].filter(Boolean).join(' › ');
const tabTitle = (kind: string, name: string) => (kind === 'composition' ? (info()?.compositions.find((c) => c.name === name)?.title ?? name) : name);
function mentionOptions(query: string): Option[] {
  const tl = timeline();
  const out: Option[] = [];
  // what is on screen at the playhead comes first: the whole frame, its scene, the elements in it
  if (tl && composition()) {
    const t = playhead();
    const sc = tl.scenes.find((s) => t >= s.start && t < s.end) ?? tl.scenes.at(-1);
    out.push({
      key: 'now:frame',
      label: '整个画面',
      detail: `${tl.composition} · ${t.toFixed(2)} s`,
      group: '此刻',
      icon: 'scan',
      search: '画面 frame 当前 现在',
      run: () => quoteSelection(null),
    });
    if (sc)
      out.push({
        key: 'now:scene:' + sc.id,
        label: sc.id,
        detail: `场景 · ${sc.start.toFixed(1)}–${sc.end.toFixed(1)} s`,
        group: '此刻',
        icon: 'film',
        search: '场景 scene',
        ref: { kind: 'scene', id: sc.id, label: sc.id },
      });
    for (const tr of tl.tracks)
      for (const p of tr.parts.filter((x) => t >= x.start && t < x.end))
        out.push({
          key: `now:layer:${p.scene}/${p.layer}`,
          label: p.layer,
          detail: `组件 · ${p.scene} · 画面里`,
          group: '此刻',
          icon: 'component',
          search: '组件 element layer',
          ref: { kind: 'layer', id: p.layer, scene: p.scene, label: p.layer },
        });
  }
  for (const t of tabs())
    out.push({
      key: `tab:${t.kind}:${t.name}`,
      label: tabTitle(t.kind, t.name),
      detail: t.kind === 'composition' ? '合成' : '素材',
      group: '打开的标签',
      icon: t.kind === 'composition' ? 'clapperboard' : 'shapes',
      ref: { kind: t.kind, id: t.name, label: tabTitle(t.kind, t.name) },
    });
  for (const n of (tl?.notes ?? []).filter((x) => x.status === 'open' && listedAsNote(x)))
    out.push({
      key: 'note:' + n.id,
      label: whereOf(n.scene, n.layer),
      detail: n.text,
      file: { name: tl?.composition ?? '', icon: 'clapperboard', time: span(n.t, n.to) },
      search: `${tl?.composition ?? ''}@${+n.t.toFixed(2)}s ${n.layer ?? ''} 批注`,
      group: '反馈',
      icon: 'message-square',
      ref: { kind: 'note', id: n.id, composition: tl?.composition ?? undefined, label: n.text.slice(0, 18) },
    });
  // feedback reads as where it sits (like a file path) then what was said, so a big library stays findable
  for (const e of examples().slice().reverse())
    out.push({
      key: 'example:' + e.id,
      label: whereOf(e.scene, e.layer ?? e.track ?? (e.layers?.length ? e.layers.join(' ') : undefined)),
      detail: e.note,
      file: fileOf(e),
      verdict: e.verdict,
      thumb: e.still ? `${base()}/${e.still}` : undefined,
      group: '反馈',
      icon: e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down',
      search: [
        e.verdict === 'good' ? 'good 好 正例' : 'bad 不好 反例',
        ...e.tags,
        ...(e.mentions ?? []).map((m) => '@' + m),
        e.address,
        e.reference,
        e.layer,
        e.track,
        e.asset,
        ...(e.layers ?? []),
      ]
        .filter(Boolean)
        .join(' '),
      ref: { kind: 'example', id: e.id, label: `${e.address ?? ''} ${e.note.slice(0, 12)}`.trim() },
    });
  for (const r of references())
    out.push({
      key: 'reference:' + r.path,
      label: r.name,
      detail: `视频 · ${clock(r.duration)}${r.good.length ? ` · 好 ${r.good.length}` : ''}${r.bad.length ? ` · 不好 ${r.bad.length}` : ''}`,
      search: r.path,
      group: '素材',
      icon: 'video',
      ref: { kind: 'reference', id: r.path, label: r.name },
    });
  for (const a of info()?.assets ?? [])
    if (!tabs().some((t) => t.kind === 'asset' && t.name === a))
      out.push({ key: 'asset:' + a, label: a, detail: '素材', group: '素材', icon: 'shapes', ref: { kind: 'asset', id: a, label: a } });
  for (const s of tl?.scenes ?? [])
    out.push({
      key: 'scene:' + s.id,
      label: s.id,
      detail: `场景 · ${s.start.toFixed(1)}–${s.end.toFixed(1)} s`,
      group: '画面里',
      icon: 'film',
      ref: { kind: 'scene', id: s.id, label: s.id },
    });
  for (const t of tl?.tracks ?? [])
    for (const p of t.parts)
      out.push({
        key: `layer:${p.scene}/${p.layer}`,
        label: p.layer,
        detail: `组件 · ${p.scene}`,
        group: '画面里',
        icon: 'component',
        ref: { kind: 'layer', id: p.layer, scene: p.scene, label: p.layer },
      });
  // every word must match the path, the description or the tags: "cta 不好", "teaser/endcard", "@agent"
  const words = query
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);
  const hits = out.filter((o) => words.every((w) => `${o.label} ${o.detail} ${o.search ?? ''}`.toLowerCase().includes(w)));
  // what is on screen now repeats in its own group further down: once is enough
  const seen = new Set(hits.filter((o) => o.key.startsWith('now:')).map((o) => o.key.replace(/^now:/, '')));
  // code files were matched by the server (fuzzy letters too), so they join after the words filter
  return rank([...hits.filter((o) => !seen.has(o.key)), ...codeOptions(query)], query).slice(0, 12);
}
/** How well an option matches what was typed: the label itself, its start, a word in it, then anywhere. */
function score(o: Option, query: string): number {
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  const l = o.label.toLowerCase().replace(/^\//, '');
  if (l === q) return 4;
  if (l.startsWith(q)) return 3;
  if (l.includes(q)) return 2;
  return 1;
}
/** Best first; options stay together under their group, groups in the order of their best option. */
function rank(options: Option[], query: string): Option[] {
  const s = new Map(options.map((o, i) => [o.key, score(o, query) - i / 1e4]));
  const best = new Map<string, number>();
  for (const o of options) best.set(o.group, Math.max(best.get(o.group) ?? -Infinity, s.get(o.key)!));
  return [...options].sort(
    (a, b) => best.get(b.group)! - best.get(a.group)! || (a.group === b.group ? s.get(b.key)! - s.get(a.key)! : a.group.localeCompare(b.group)),
  );
}

/** The chip a mention shows as, with an icon for its kind. */
const REF_ICON: Record<Ref['kind'], IconName> = {
  media: 'image',
  composition: 'clapperboard',
  asset: 'shapes',
  scene: 'film',
  track: 'layers',
  layer: 'component',
  example: 'quote',
  note: 'message-square',
  template: 'layout-template',
  reference: 'video',
  codebase: 'folder-code',
  code: 'file-code',
  site: 'globe',
};

function Composer() {
  const text = signal('');
  const caret = signal(0);
  const skill = draftSkill;
  const busy = computed(() => chat()?.messages.at(-1)?.status === 'running');
  // the @ or / being typed just before the caret (Tobs: activeMentionQuery, activeSkillQuery)
  const active = computed(() => {
    const before = text().slice(0, caret() || text().length);
    // a path is part of an @ query (@teaser/endcard); + joins words (@cta+不好)
    const m = /(^|\s)([@/])([^\s@]{0,48})$/.exec(before);
    return m ? { sign: m[2], query: m[3], start: before.length - m[3].length - 1 } : null;
  });
  // the list follows the typing a moment later (a small debounce), with the best match highlighted
  const query = signal<{ sign: string; query: string } | null>(null);
  let wait: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const a = active();
    clearTimeout(wait);
    if (!a) return query.set(null);
    const q = { sign: a.sign, query: a.query };
    const cur = untracked(query);
    // opening the list is at once; narrowing it waits for a pause
    if (!cur || cur.sign !== q.sign) query.set(q);
    else wait = setTimeout(() => query.set(q), 120);
  });
  // the codebases when the @ list opens, and the files matching each query as it narrows (the last answer asked wins)
  let open = false;
  let latest = '';
  effect(() => {
    const a = query();
    const at = !!a && a.sign === '@';
    if (at && !open) {
      void op<Codebase[]>('list_codebases').then(codebases.set, () => codebases.set([]));
      void op<{ name: string; url: string; title: string }[]>('list_sites').then(sites.set, () => sites.set([]));
    }
    open = at;
    latest = at ? a!.query.trim() : '';
    if (!latest) return codeHits.set([]);
    const q = latest;
    void op<{ items: CodeRow[] }>('browse', { kind: ['code'], q }).then(
      (r) => latest === q && codeHits.set(r.items.slice(0, 8)),
      () => codeHits.set([]),
    );
  });
  const dismissed = signal('');
  const options = computed<Option[]>(() => {
    const a = query();
    if (!a || dismissed() === `${a.sign}${a.query}`) return [];
    if (a.sign === '/')
      return rank(
        skills()
          .filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(a.query.toLowerCase()))
          .map((s) => ({ key: 'skill:' + s.name, label: '/' + s.name, detail: s.description, group: '技能', icon: 'slash' as const, skill: s.name })),
        a.query,
      );
    return mentionOptions(a.query);
  });
  const hi = signal(0);
  effect(() => {
    options();
    hi.set(0);
  });
  const pick = (o: Option) => {
    const a = active();
    if (!a) return;
    const end = a.start + 1 + a.query.length;
    const token = o.skill || o.run ? '' : '@' + (o.ref?.label ?? o.label) + ' ';
    text.set(text().slice(0, a.start) + token + text().slice(end));
    if (o.skill) skill.set(o.skill);
    if (o.ref) mention(o.ref);
    o.run?.();
  };
  // the highlighted row stays in sight: the list scrolls as little as it must to show it
  const rows: ViewRef[] = [];
  const move = (by: number) => {
    hi.set((hi() + by + options().length) % options().length);
    rows[hi()]?.reveal({ vertical: 'nearest' });
  };
  // while the list is open, the arrows move the highlight, Enter or Tab takes it, Escape closes the list
  effect(() => {
    if (!options().length) return;
    return keymap.bind(
      {
        up: () => move(-1),
        down: () => move(1),
        enter: () => pick(options()[hi()]),
        tab: () => pick(options()[hi()]),
        escape: () => {
          const a = query();
          if (a) dismissed.set(`${a.sign}${a.query}`);
        },
      },
      { when: 'always', overFocused: true },
    );
  });
  const submit = async () => {
    const t = text().trim();
    if ((!t && !skill()) || busy()) return;
    const s = skill();
    text.set('');
    skill.set('');
    await send(t || `/${s}`, s || undefined);
  };
  const hasChips = () => !!(focusRef() || skill() || draftQuotes().length || draftRefs().length);
  // @ or / from the buttons: the sign goes in at the end (after a space), which opens its list as typing it would
  const insert = (sign: string) => {
    const t = text();
    const next = t + (t && !/\s$/.test(t) ? ' ' : '') + sign;
    text.set(next);
    caret.set(next.length);
  };
  // a library row or mark dragged here and let go becomes a reference, the same one @ makes
  const drop = () => {
    const r = dragging();
    if (!r) return;
    mention(r);
    dragging.set(null);
  };
  return (
    <View class="gap-(--space-3) p-(--space-4)" onMouseUp={drop} testID="composer-area">
      <If when={dragging()}>
        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-on-primary-container">{`松开就引用 ${dragging()?.label ?? dragging()?.id ?? ''}`}</Text>
      </If>
      <If when={options().length}>
        <Scroll class="max-h-96 rounded-(--radius-lg) bg-surface-container-high" contentClass="gap-(--space-1) p-(--space-2)" testID="suggestions">
          {options().map((o, i) => (
            <>
              {o.group !== options()[i - 1]?.group ? (
                <Text class="px-(--space-4) pb-(--space-1) pt-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                  {o.group}
                </Text>
              ) : null}
              <Press
                ref={(r: ViewRef) => (rows[i] = r)}
                onPress={() => pick(o)}
                selected={i === hi()}
                class="flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-3) py-(--space-2) hover:bg-accent selected:bg-secondary-container"
                accessibilityLabel={`@${o.file ? `${o.file.name} ${o.file.time ?? ''} ${o.detail}` : o.label}`}
                testID={`option-${o.key}`}
              >
                {o.file ? (
                  <View class="w-16 items-center justify-center overflow-hidden rounded-(--radius-sm) bg-muted" style={{ aspectRatio: 16 / 9 }}>
                    {o.thumb ? <Image src={o.thumb} class="h-full w-full object-cover" /> : <Icon name={o.icon} size={16} tone="muted-foreground" />}
                  </View>
                ) : (
                  <View class="w-8 items-center">
                    <Icon name={o.icon} size={16} tone="muted-foreground" />
                  </View>
                )}
                <View class="flex-1 gap-(--space-1)">
                  {o.file ? (
                    <View class="flex-row items-center gap-(--space-2)">
                      <Chip label={o.file.time ? `${o.file.name} · ${o.file.time}` : o.file.name} icon={o.file.icon} tone={o.verdict ?? 'neutral'} />
                      {o.label ? (
                        <Text class="flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{o.label}</Text>
                      ) : null}
                    </View>
                  ) : (
                    <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{o.label}</Text>
                  )}
                  <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{o.detail}</Text>
                </View>
              </Press>
            </>
          ))}
        </Scroll>
      </If>
      {/* one rounded box is the field: what goes along, the words, then a row of @, /, the model and send */}
      <View
        ref={spot('composer-box')}
        class={`gap-(--space-1) rounded-(--radius-lg) p-(--space-2) ${dragging() ? 'bg-primary-container' : 'bg-muted'}`}
        testID="composer-box"
      >
        <View class={`flex-row flex-wrap gap-(--space-2) ${hasChips() ? 'px-(--space-2) pt-(--space-2)' : ''}`} testID="draft-chips">
          <If when={focusRef()}>
            <Chip
              label={withTab() ? `正在看 ${tabTitle(focusRef()!.kind, focusRef()!.id)}` : `不带上 ${tabTitle(focusRef()!.kind, focusRef()!.id)}`}
              icon="app-window"
              selected={withTab()}
              onPress={() => withTab.set(!withTab())}
              testID="tab-context"
            />
          </If>
          {skill() ? <Chip label={`/${skill()}`} icon="slash" tone="primary" onRemove={() => skill.set('')} /> : null}
          {draftQuotes().map((q) => (
            <Chip
              label={quoteLabel(q, examples(), timeline()?.notes)}
              icon={q.kind === 'moment' ? 'scan' : 'quote'}
              tone={q.kind === 'example' ? (examples().find((e) => e.id === (q as { id: string }).id)?.verdict ?? 'neutral') : 'neutral'}
              onRemove={() => draftQuotes.update((all) => all.filter((x) => x !== q))}
            />
          ))}
          {draftRefs().map((r) => (
            <Chip label={r.label ?? r.id} icon={REF_ICON[r.kind]} onRemove={() => draftRefs.update((all) => all.filter((x) => x !== r))} />
          ))}
        </View>
        <TextField
          value={text()}
          onChange={text.set}
          onSelectionChange={caret.set}
          multiline
          bare
          label="给 agent 发消息"
          placeholder="说说哪里好、哪里不好"
          testID="composer"
        />
        <View class="flex-row items-center gap-(--space-1)">
          <IconButton icon="at-sign" label="提到素材、组件、反馈" size="sm" onPress={() => insert('@')} testID="composer-at" />
          <IconButton icon="slash" label="用技能" size="sm" onPress={() => insert('/')} testID="composer-slash" />
          <View class="flex-1" />
          <Picker
            items={engines().map((e) => ({ value: e.id, title: ENGINE_NAME[e.id] ?? e.label, disabled: !e.ok }))}
            value={sendingTo()}
            placeholder="选模型"
            onChange={(v) => nextEngine.set(v as Engine['id'])}
            label="回答的模型"
            testID="engine-pick"
          />
          <If
            when={busy()}
            else={<IconButton icon="send" label="发送" variant="filled" onPress={submit} disabled={!text().trim() && !skill()} testID="send" />}
          >
            <IconButton icon="square" label="停止" variant="tonal" onPress={stop} />
          </If>
        </View>
      </View>
    </View>
  );
}

export function ChatPane() {
  return (
    <View class="flex-1">
      <Header />
      <If when={!sessionsOpen()} else={<Sessions />}>
        <If
          when={chat()?.messages.length}
          else={
            <View class="flex-1">
              <Empty
                icon="message-square"
                title="和 agent 一起改片子"
                body="在右边画面上圈出一块，或在素材里选中轨道、图层，再说哪里好、哪里不好。说好的会存成可复用的正例，说不好的会存成反例，之后每次检查都会对照。"
              />
              <View class="flex-row flex-wrap justify-center gap-(--space-3) px-(--space-7) pb-(--space-7)">
                {skills().map((s) => (
                  <Button label={`/${s.name}`} variant="outlined" size="sm" onPress={() => send(`/${s.name}`, s.name)} />
                ))}
              </View>
            </View>
          }
        >
          <Scroll class="flex-1" contentClass="gap-(--space-5) p-(--space-5)" testID="messages">
            {(chat()?.messages ?? []).map((m) => (
              <Bubble m={m} />
            ))}
          </Scroll>
        </If>
        <Composer />
      </If>
    </View>
  );
}
