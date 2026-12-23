// The palette (Ctrl/⌘+K, or the rail's search): one field that finds what is in the library, with the library's kinds as
// chips under it to narrow the list (several at once, and a kind of 素材 once 素材 is on, as the library's filter does).
// Its rows are the library's own (the browse operation), matched here as written or a Chinese title by its pinyin, and
// grouped by kind, compositions first. With nothing typed it starts with what is open in the preview's tabs and what
// was opened lately in this project (kept on this computer); typed, those come first among rows that match as well.
// What it found shows as the library does, a grid of cards with pictures or a list (palette-results.tsx), switched in
// its header and kept on this computer. The arrows move the highlight (in two directions in the grid); Enter opens it
// as a double click in the library does; Shift+Enter puts it into the message being written, as @ does (a skill as its
// /skill). Without keys (a touch screen) a tap previews, each card's quote button puts it into the message, and a held
// finger (or a right click) opens its menu.
import { effect, keymap, Overlay, Storage, Text, untracked, View, type InputRef, type ViewRef } from 'nsh';
import { pinyin } from 'pinyin-pro';
import { TextField } from '../ui/field';
import { Chip } from '../ui/chip';
import { kindInk } from './package-kinds';
import { dialogBox } from '../ui/dialog';
import { LOOK, kindLabel } from '../ui/labels';
import { rpc, projectId, type Ref } from '../api';
import { active, citing, composition, draftSkill, info, paletteOpen, playhead, sessionsOpen, tabs, tell, timeline, type Tab } from '../store';
import { settingsOpen } from './settings-open';
import { showChat } from './hub-view';
import { windowSize } from '../ui/panel';
import { t as tr } from 'nsh/i18n';
import { here, onScope, scoped, scopedComputed } from '../scope';
import { Segmented } from '../ui/tabs';
import { GuideLayer } from './guide';
import { KIND_ICON, KIND_TITLE, MEDIA_FILTERS, SHOWN, keyOf, localDetail, refOf, type Kind, type Listing, type Media, type Row } from './assets-library';
import { menuOf, open as openRow, opens } from './assets-actions';
import type { MenuEntries, MenuEntry } from '../ui/menu';
import { TOUCH } from '../ui/touch';
import { countOf } from './assets-filters';
import { openElement } from './open-element';
import { feedbackOptions } from './chat-mentions';
import { EffectTargets } from './palette-effect-targets';
import { reveal } from './tsx-nodes';
import {
  applyEffect,
  effectCatchAll,
  effectDrag,
  effectPressed,
  effectDragging,
  effectEntries,
  effectFor,
  effectSort,
  onEffectDropped,
  onEffectShown,
  onEffectsOpen,
} from './palette-effects';
import { DragChip } from './effect-drop-cue';
import { iconOfEntry, inkOfEntry, Results, saidInk, step, type ChipKind, type El, type Entry, type Group, type Item, type Layout } from './palette-results';
import { Icon } from '../ui/icon';
import { Button } from '../ui/button';
import { KeyCap } from '../ui/keycap';
import { Button as Press } from 'nsh/base';
import { drill, drillItems, DrillPath, frontLayers, goIn, goOut, opens as opensIn } from './palette-drill';
import { ofSaid, openSaid, opensSaid, SaidAround } from './palette-said';
import type { SaidHit } from '../../core/element-search.ts';

// ---- picking: @ in a note opens the palette to name several things at once. The arrows take the keys from the search
// field to the cards (the highlighted one is the focused one), Space or Tab checks it, / goes back to the field to type
// again; a press checks a card too. The tray under the results lists what is checked, and Enter or its button gives
// them all back (the highlighted one when none is checked); Escape gives nothing back. Each key is drawn on what it
// works (the button, the field, the card), not said in a line of words. What is on screen at the playhead comes first,
// and only what the asker can name is listed.
/** `chips`: the kinds its chips offer, when it names something else than a note's @ does (a note's / names a skill). */
export type PickRequest = { can: (e: Entry) => boolean; chips?: ChipKind[]; done: (picked: Entry[]) => void; cancel: () => void };
export const picking = scoped<PickRequest | null>(null);
const checked = scoped<Entry[]>([]);
/** Picking: the keys are the cards' (the arrows took them from the field), so Space checks and / goes back. */
const onCards = scoped(false);
/** The search field, to give the keys back to it (/) or take them from it (the arrows). */
let field: InputRef | undefined;
const isChecked = (key: string) => checked().some((e) => e.key === key);
function toggleChecked(e: Entry) {
  checked.set(isChecked(e.key) ? checked().filter((x) => x.key !== e.key) : [...checked(), e]);
}
/** Opens the palette to pick, its field holding `q` (what was typed after the @). */
export function pick(request: PickRequest, q = '') {
  checked.set([]);
  onCards.set(false);
  query.set(q);
  picking.set(request);
  paletteOpen.set(true);
}
function endPick(got: Entry[] | null) {
  const req = picking();
  picking.set(null);
  drill.set(null);
  checked.set([]);
  onCards.set(false);
  paletteOpen.set(false);
  query.set('');
  kinds.set([]);
  media.set([]);
  if (got?.length) req?.done(got);
  else req?.cancel();
}
const confirmPick = (fallback?: Entry) => endPick(checked().length ? checked() : fallback ? [fallback] : []);
/** What is drawn at the playhead in the composition in front, as elements: a pick's first group. */
function onScreen(): El[] {
  const tl = timeline();
  const c = composition();
  // a composition in TSX open in front: its layers, which @ can open (palette-drill.tsx)
  if (!tl || !c) return frontLayers();
  const t = playhead();
  return tl.tracks.flatMap((k) =>
    k.parts
      .filter((p) => t >= p.start && t < p.end)
      .map((p) => ({
        composition: c,
        id: p.layer,
        ...(p.name ? { name: p.name } : {}),
        type: k.type,
        ...(k.composition ? { shows: k.composition } : {}),
        in: p.scene,
        time: `${p.start.toFixed(1)}–${p.end.toFixed(1)} s`,
        at: t,
      })),
  );
}

/** Where the palette sits: in the upper part of the window, as a search sheet does. */
const PALETTE_WIDTH = 640;
/** Wider for the grid: room for three or four cards across (less in a narrow window). */
const PALETTE_GRID_WIDTH = 880;
const PALETTE_TOP = 96;
/** How many rows one kind shows at most, and with chips on (the list is what was asked for). */
const PER_GROUP = 8;
const PER_GROUP_FILTERED = 50;
/** How many opened things a project keeps on this computer. */
const RECENT_MAX = 50;
/** Every kind the library lists: 素材 covers the components, videos, media, codebases and documents. */
const ASSET_KINDS: Kind[] = ['asset', 'component', 'reference', 'media', 'codebase', 'document'];
const LISTED = SHOWN.flatMap((k) => (k === 'asset' ? ASSET_KINDS : [k]));

// ---- matching: as written, or a Chinese title by its pinyin (面板: "mianban" or "mb")
const HAN = /\p{Script=Han}/u;
const norm = (s: string) => s.normalize('NFKC').toLowerCase().trim();
const forms = new Map<string, string[]>();
function pinyinOf(text: string): string[] {
  if (!HAN.test(text)) return [];
  let f = forms.get(text);
  if (!f) {
    const join = (p: string[]) => norm(p.join('')).replace(/[\s\p{P}\p{S}_-]+/gu, '');
    f = [
      join(pinyin(text, { toneType: 'none', type: 'array', nonZh: 'consecutive', v: true })),
      join(pinyin(text, { toneType: 'none', type: 'array', pattern: 'first', nonZh: 'removed', v: true })),
    ].filter(Boolean);
    forms.set(text, f);
  }
  return f;
}
function wordScore(field: string, word: string): number {
  const f = norm(field);
  if (f === word) return 4;
  if (f.startsWith(word)) return 3;
  if (f.includes(word)) return 2;
  if (!/^[a-z0-9]+$/.test(word)) return 0;
  return Math.max(0, ...pinyinOf(field).map((p) => (p === word ? 3 : p.startsWith(word) ? 2 : p.includes(word) ? 1 : 0)));
}
/** Every word must match one of the fields; the sum of the best matches, or 0. */
export function matchScore(fields: string[], query: string): number {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  let s = 0;
  for (const w of words) {
    const best = Math.max(0, ...fields.map((f) => wordScore(f, w)));
    if (!best) return 0;
    s += best;
  }
  return s;
}

// ---- what can be found: the library's rows, and the elements of every composition (found by name and words)
/** The chips: the library's kinds, and elements and moments said after compositions. */
const CHIPS: ChipKind[] = [SHOWN[0]!, 'element', 'said', 'effect', ...SHOWN.slice(1), 'feedback'];
/** The chips while picking: only kinds a note can name. */
const PICK_CHIPS: ChipKind[] = CHIPS.filter((k) => k !== 'skill' && k !== 'effect' && k !== 'said');
/** Feedback already given (open comments on the composition in front, good and bad examples), as @ in the chat offers
 * it (chat-mentions.ts feedbackOptions), so the palette finds everything @ can name. */
function feedbackEntries(): Entry[] {
  return feedbackOptions().map((o) => ({
    key: o.key,
    chip: 'feedback' as const,
    title: o.detail || o.label,
    detail: [o.label, o.file?.name, o.file?.time].filter(Boolean).join(' · '),
    fields: [o.label, o.detail, o.search ?? ''],
    ref: o.ref,
    icon: o.icon,
    ...(o.verdict ? { ink: o.verdict === 'good' ? ('good' as const) : ('bad' as const) } : {}),
    ...(o.thumb ? { thumb: o.thumb } : {}),
  }));
}
const elementKey = (e: El) => `element:${e.composition}#${e.id}`;
const titleOf = (composition: string) => info()?.compositions.find((c) => c.name === composition)?.title ?? composition;
const ofRow = (r: Row): Entry => ({
  key: keyOf(r),
  chip: ASSET_KINDS.includes(r.kind) ? 'asset' : r.kind,
  title: r.title,
  detail: localDetail(r.detail),
  fields: [r.title, r.name, r.detail, ...r.tags],
  row: r,
});
const ofElement = (e: El): Entry => ({
  key: elementKey(e),
  chip: 'element',
  title: e.name ?? e.id,
  detail: [tr(e.clip ? 'palette.clip_in' : 'palette.layer_in', { composition: titleOf(e.composition) }), e.time, e.text].filter(Boolean).join(' · '),
  fields: [e.name ?? '', e.id, e.text ?? ''],
  el: e,
});

// ---- what was opened lately, per project, newest first: the preview's tab on screen, a row opened from here, or an
// element picked from here (kept with what it needs to be drawn while nothing is typed)
const recent = scoped<string[]>([]);
const recentElements = scoped<Record<string, El>>({});
const recentKey = (project: string) => `moga.palette-recent.${project}`;
/** The project open here (a served project in the browser has only its info's). */
const project = () => projectId() || info()?.id || '';
/** The library row a preview tab shows (a layer's tab shows none). */
export const tabKey = (t: Tab): string | null =>
  t.kind === 'doc' ? (t.name.startsWith('layer:') ? null : t.name) : t.kind === 'market' ? null : `${t.kind}:${t.name}`;
/** What an element opened lately keeps: enough to draw its row while nothing is typed. */
const keptOf = (e: El): El => ({
  composition: e.composition,
  id: e.id,
  ...(e.name ? { name: e.name } : {}),
  ...(e.type ? { type: e.type } : {}),
  ...(e.shows ? { shows: e.shows } : {}),
  ...(e.group ? { group: e.group } : {}),
  ...(e.in ? { in: e.in } : {}),
  ...(e.time ? { time: e.time } : {}),
  ...(e.text ? { text: e.text } : {}),
});
function remember(key: string, el?: El) {
  const id = project();
  if (!id || (recent()[0] === key && !el)) return;
  const keys = [key, ...recent().filter((k) => k !== key)].slice(0, RECENT_MAX);
  const elements = Object.fromEntries(Object.entries({ ...recentElements(), ...(el ? { [key]: keptOf(el) } : {}) }).filter(([k]) => keys.includes(k)));
  recent.set(keys);
  recentElements.set(elements);
  void Storage.setItem(recentKey(id), JSON.stringify({ keys, elements }));
}
/** What was kept: { keys, elements }, or a list of keys alone. */
function readRecent(v: string | null): { keys: string[]; elements: Record<string, El> } {
  try {
    const got = JSON.parse(v ?? '[]') as unknown;
    const keys = (Array.isArray(got) ? got : ((got as { keys?: unknown })?.keys ?? [])) as unknown[];
    const elements = (!Array.isArray(got) && (got as { elements?: Record<string, El> })?.elements) || {};
    return { keys: keys.filter((k): k is string => typeof k === 'string').slice(0, RECENT_MAX), elements };
  } catch {
    return { keys: [], elements: {} };
  }
}

// ---- the list
const query = scoped('');
const rows = scoped<Row[]>([]);
const elements = scoped<El[]>([]);
/** Moments found by what is said in them (palette-said.tsx), in the order the search ranked them. */
const said = scoped<SaidHit[]>([]);
const counts = scoped<Listing['counts'] | undefined>(undefined);
const kinds = scoped<ChipKind[]>([]);
const media = scoped<Media[]>([]);
/** The highlighted row, in the list it was moved in: a new list starts with its best row highlighted. */
const moved = scoped<{ list: Item[]; i: number }>({ list: [], i: 0 });
const hi = () => (moved().list === items() ? moved().i : 0);

/** Grid or list, kept on this computer; the grid at first. */
const layout = scoped<Layout>('grid');
onScope((w) => void Storage.getItem('moga.palette-view').then((v) => (v === 'grid' || v === 'list') && layout.of(w).set(v)));
function setLayout(v: Layout) {
  layout.set(v);
  void Storage.setItem('moga.palette-view', v);
}
/** How many cards a line of the grid holds now (1 in the list). */
const columns = scoped(1);

const listed = scopedComputed<Item[]>(() => {
  const q = query().trim();
  // @ gone down into a layer: its nodes, or a node's values (palette-drill.tsx)
  if (picking() && drill()) return drillItems((f) => !q || matchScore(f, q) > 0);
  const on = kinds();
  const assetKinds = (e: Entry) => !media().length || !on.includes('asset') || e.chip !== 'asset' || (!!e.row?.media && media().includes(e.row.media));
  // effects to add (palette-effects.ts): found by words, or listed once their chip is on; never while picking
  const fx = !picking() && (q || on.includes('effect')) ? effectEntries() : [];
  // moments said: found by words, never while picking (a note names things, not moments)
  const moments = q && !picking() ? said().map(ofSaid) : [];
  const all = [
    ...rows().map(ofRow),
    ...feedbackEntries(),
    ...fx,
    ...(q ? elements().map(ofElement) : Object.values(recentElements()).map(ofElement)),
    ...moments,
  ];
  // a pick starts with what is on screen now, matched like the rest
  const now: Item[] =
    picking() && (!on.length || on.includes('element'))
      ? onScreen()
          .map((el) => ({ ...ofElement(el), key: `now:${elementKey(el)}` }))
          .filter((e) => (!q || matchScore(e.fields, q) > 0) && picking()!.can(e))
          .map((entry) => ({ entry, group: 'now' as Group }))
      : [];
  const can = picking()?.can;
  // an element on screen shows once, in the first group
  const nowKeys = new Set(now.map((x) => x.entry.key.slice('now:'.length)));
  const shown = all.filter((e) => (!on.length || on.includes(e.chip)) && assetKinds(e) && (!can || can(e)) && !nowKeys.has(e.key));
  const openKeys = tabs()
    .map(tabKey)
    .filter((k): k is string => !!k);
  // open tabs first, then the newest opened: a lower rank comes first, the rest after them
  const rank = new Map<string, number>();
  [...openKeys, ...recent()].forEach((k, i) => !rank.has(k) && rank.set(k, i));
  const rankOf = (e: Entry) => rank.get(e.key) ?? Infinity;
  const per = on.length ? PER_GROUP_FILTERED : PER_GROUP;
  const byKind = (list: Entry[], score: (e: Entry) => number): Item[] =>
    CHIPS.flatMap((g) =>
      list
        .filter((e) => e.chip === g)
        .sort((a, b) => score(b) - score(a) || rankOf(a) - rankOf(b))
        .slice(0, per)
        .map((entry) => ({ entry, group: g })),
    );
  if (q) {
    // a moment is kept as the search ranked it: it matched there by synonyms and pinyin too (a stable sort keeps its order)
    const scores = new Map(shown.map((e) => [e.key, e.said ? 1 : matchScore(e.fields, q)]));
    const score = (e: Entry) => scores.get(e.key) ?? 0;
    return [
      ...now,
      ...byKind(
        shown.filter((e) => score(e) > 0),
        score,
      ),
    ];
  }
  // nothing typed: what is open, then what was opened lately (each once), then the library, compositions first
  const byKey = new Map(shown.map((e) => [e.key, e]));
  const seen = new Set<string>();
  const take = (keys: string[], group: Group): Item[] =>
    keys.flatMap((k) => {
      const entry = byKey.get(k);
      if (!entry || seen.has(k)) return [];
      seen.add(k);
      return [{ entry, group }];
    });
  const opened = take(openKeys, 'open');
  const lately = take(recent(), 'recent').slice(0, PER_GROUP);
  lately.forEach((x) => seen.add(x.entry.key));
  return [
    ...now,
    ...opened,
    ...lately,
    ...byKind(
      shown.filter((e) => !seen.has(e.key) && !e.el),
      () => 0,
    ),
  ];
});
/** What is listed; picking, a layer that → opens says so on its card. */
const items = scopedComputed<Item[]>(() =>
  picking() && !drill()
    ? listed().map((x) => (opensIn(x.entry) ? { ...x, entry: { ...x.entry, detail: `${x.entry.detail} · ${tr('palette.drill_open')}` } } : x))
    : listed(),
);

const groupTitle = (g: Group) =>
  g === 'now'
    ? tr('palette.g.now')
    : g === 'open'
      ? tr('palette.g.open')
      : g === 'recent'
        ? tr('palette.g.recent')
        : g === 'element'
          ? tr('palette.element')
          : g === 'said'
            ? tr('palette.said')
            : g === 'effect'
              ? tr('effects.chip')
              : g === 'feedback'
                ? tr('chat.g.feedback')
                : KIND_TITLE(g);
const toggleKind = (k: ChipKind) => kinds.set(kinds().includes(k) ? kinds().filter((x) => x !== k) : [...kinds(), k]);
const toggleMedia = (m: Media) => media.set(media().includes(m) ? media().filter((x) => x !== m) : [...media(), m]);

function close() {
  if (picking()) return endPick(null);
  // a wand's layer and the kind of cards it opened on are its own: the next search finds every effect
  effectFor.set(null);
  effectSort.set(null);
  paletteOpen.set(false);
  query.set('');
  kinds.set([]);
  media.set([]);
}
/** What a message can point at: an element, a skill as its /skill, any row a reference names. */
export const refOfEntry = (e: Entry): Ref | null =>
  e.ref
    ? e.ref
    : e.el
      ? { kind: 'layer', id: e.el.id, composition: e.el.composition, ...(e.el.in ? { scene: e.el.in } : {}), label: e.title }
      : e.row
        ? refOf(e.row)
        : null;
const citable = (e: Entry) => e.row?.kind === 'skill' || !!refOfEntry(e);
/** Whether Enter shows it in a preview tab (else, for what has no tab, it goes into the message). */
const tabbed = (e: Entry) => !!e.el || (!!e.row && opens(e.row));
function cite(e: Entry) {
  settingsOpen.set(false);
  sessionsOpen.set(false);
  showChat();
  if (e.row?.kind === 'skill') draftSkill.set(e.row.name);
  else citing.set(refOfEntry(e));
  tell(tr('palette.cited', { title: e.title }));
}
/** Takes the highlighted row: opens it as the library does, or with Shift puts it into the message (what cannot go
 * there opens; what has no tab, a subtitle or a template, goes into the message). */
function choose(withShift: boolean, i = hi()) {
  const it = items()[i];
  if (!it) return;
  if (picking()) return withShift ? toggleChecked(it.entry) : confirmPick(it.entry);
  const e = it.entry;
  // an effect goes on the layers picked (or the wand's, which close() forgets: applyEffect reads them before it waits)
  if (e.effect) return void (applyEffect(e.effect, undefined, reveal), close());
  // a moment opens where it is seen; a subtitle file's line has nowhere to open (the palette stays, showing its lines)
  if (e.said) return void (opensSaid(e.said.moment) && (close(), settingsOpen.set(false), openSaid(e.said.moment)));
  close();
  // an element opened is kept once it is picked, after its composition's tab
  if (!e.el || withShift) remember(e.key, e.el);
  if (citable(e) && (withShift || !tabbed(e))) return cite(e);
  settingsOpen.set(false);
  // the playhead where it comes in and the element picked, as a click on it in the preview does; kept once picked
  if (e.el) openElement({ ...e.el, done: () => remember(elementKey(e.el!), e.el) });
  else if (e.row) openRow(e.row);
}

/** What Enter does to it, in words: an effect added, shown in a preview tab, or opened. */
const enterWord = (e: Entry) => (e.effect ? tr('effects.add') : citable(e) && tabbed(e) ? tr('palette.preview') : tr('palette.open'));
/** Whether Enter does anything to it: a subtitle file's line has nowhere to open. */
const enters = (e: Entry | undefined) => !e?.said || opensSaid(e.said.moment);
/** Each item closes the palette first, as Enter and Shift+Enter do. */
const closing = (m: MenuEntries): MenuEntries =>
  m.map((x) =>
    x && !('type' in x)
      ? { ...x, ...(x.onSelect ? { onSelect: () => (close(), x.onSelect!()) } : {}), ...(x.submenu ? { submenu: closing(x.submenu) } : {}) }
      : x,
  );
/** A card's menu: what Enter and Shift+Enter do, then what the library's menu offers on that row. */
function menuAt(i: number): MenuEntries {
  const e = items()[i]?.entry;
  if (!e) return [];
  const first: MenuEntry | false = (tabbed(e) || !citable(e)) && {
    label: enterWord(e),
    icon: 'app-window',
    shortcut: 'enter',
    onSelect: () => choose(false, i),
    testID: 'palette-menu-open',
  };
  const quote: MenuEntry | false = citable(e) && {
    label: tr('palette.cite'),
    icon: 'quote',
    shortcut: 'shift+enter',
    onSelect: () => choose(true, i),
    testID: 'palette-menu-cite',
  };
  // the library's own: everything but its open and quote, which are the two above
  const library = e.row
    ? menuOf(e.row)().filter((m) => !(m && !('type' in m) && (m.label === tr('library.menu_open') || m.label === tr('library.menu_cite'))))
    : [];
  return [first, quote, { type: 'separator' }, ...closing(library)];
}

function Keys(props: { keys: string[]; label: string }) {
  const label = (k: string) => {
    try {
      return keymap.label(k);
    } catch {
      return k;
    }
  };
  return (
    <View class="flex-row items-center gap-(--space-1)">
      {props.keys.map((k) => (
        <View class="rounded-(--radius-sm) bg-surface-container-highest px-(--space-2)">
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground">{label(k)}</Text>
        </View>
      ))}
      <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{props.label}</Text>
    </View>
  );
}

/** The Marketplace's kind each chip is drawn as (package-kinds.ts), so a kind has one colour in both: 合成 and 元素 a
 * project's green, 素材 a bundle's blue, Tokens amber, 技能 purple, 规则 pink; 素材's own kinds as its media chips. */
const MARKET_KIND: Record<string, string> = {
  composition: 'composition',
  element: 'composition',
  asset: 'bundle',
  token: 'token',
  skill: 'skill',
  rule: 'rule',
  motion: 'component',
  video: 'video',
  image: 'image',
  audio: 'music',
};
/** A chip's icon colour: its Marketplace kind's (as the 素材市场 panel's chips draw it), else its kind's colour label. */
const chipInk = (k: string) => {
  const m = MARKET_KIND[k] ? kindInk(MARKET_KIND[k]) : undefined;
  if (m) return m;
  const l = kindLabel(k);
  return l ? LOOK[l].ink : undefined;
};

export function Palette() {
  // an effect dropped on a layer closes the palette first; a layer's wand opens it on the effects (palette-effects.ts)
  onEffectDropped(close);
  onEffectShown(reveal);
  onEffectsOpen(() => {
    query.set('');
    kinds.set(['effect']);
    media.set([]);
    paletteOpen.set(true);
  });
  // the project's opened things, read once per project; nothing is written until they are in
  const loadedFor = scoped('');
  effect(() => {
    const id = project();
    const setKeys = recent.set;
    const setElements = recentElements.set;
    const done = loadedFor.set;
    if (!id) return;
    void Storage.getItem(recentKey(id)).then((v) => {
      const got = readRecent(v);
      setKeys(got.keys);
      setElements(got.elements);
      done(id);
    });
  });
  // whatever comes on screen in the preview's tabs counts as opened, wherever it was opened from
  effect(() => {
    if (!loadedFor() || loadedFor() !== project()) return;
    const t = tabs()[active()];
    const key = t ? tabKey(t) : null;
    if (key) untracked(() => remember(key));
  });
  // the library as it is now, each time the palette opens
  effect(() => {
    if (!paletteOpen()) return;
    const setRows = rows.set;
    const setCounts = counts.set;
    rpc('browse', { deep: true, kind: LISTED }, here()).then(
      (l) => {
        setRows(l.items);
        setCounts(l.counts);
      },
      () => setRows([]),
    );
  });
  // elements: the search operation finds them by any field; the list keeps those whose name or words match. The last
  // answer asked for wins
  let asked = '';
  effect(() => {
    const q = query().trim();
    const on = kinds();
    const set = elements.set;
    if (!paletteOpen() || !q || (on.length && !on.includes('element'))) return set([]);
    const w = here();
    const wait = setTimeout(() => {
      asked = q;
      rpc('search', { kind: 'element', q, limit: 50 }, w).then(
        (r) => asked === q && set(r.filter((e) => e.id !== 'meta')),
        () => asked === q && set([]),
      );
    }, 80);
    return () => clearTimeout(wait);
  });
  // moments said: the search finds them by the words, in transcripts, subtitle files and captions (palette-said.tsx).
  // The last answer asked for wins
  let saidAsked = '';
  effect(() => {
    const q = query().trim();
    const on = kinds();
    const set = said.set;
    if (!paletteOpen() || !q || picking() || (on.length && !on.includes('said'))) return set([]);
    const w = here();
    const wait = setTimeout(() => {
      saidAsked = q;
      rpc('search', { kind: 'said', q, limit: 30 }, w).then(
        (r) => saidAsked === q && set(r),
        () => saidAsked === q && set([]),
      );
    }, 80);
    return () => clearTimeout(wait);
  });
  const refs: ViewRef[] = [];
  const move = (key: 'up' | 'down' | 'left' | 'right') => {
    if (!items().length) return;
    // picking, the first arrow takes the keys to the cards: the highlighted one has the focus, nothing moves yet
    if (picking() && !onCards()) {
      onCards.set(true);
      field?.blur();
      return refs[hi()]?.reveal({ vertical: 'nearest' });
    }
    moved.set({ list: items(), i: step(items(), columns(), hi(), key) });
    refs[hi()]?.reveal({ vertical: 'nearest' });
  };
  /** Back to the search field, its words selected to type over (/). */
  const toField = () => {
    onCards.set(false);
    field?.focus();
  };
  const toggleHi = () => items()[hi()] && toggleChecked(items()[hi()]!.entry);
  // while it is open the arrows, Enter and Shift+Enter are the palette's, over the field that has the focus
  effect(() => {
    if (!paletteOpen()) return;
    const all = keymap.bind(
      {
        up: () => move('up'),
        down: () => move('down'),
        // across a line of cards (in the list they are the field's, to move the caret)
        // picking, → opens a layer with nodes (and a node with values) and ← goes back up (palette-drill.tsx)
        ...(picking()
          ? { left: () => goOut() || move('left'), right: () => (opensIn(cur()) ? (goIn(cur()!), query.set('')) : move('right')) }
          : layout() === 'grid' || onCards()
            ? { left: () => move('left'), right: () => move('right') }
            : {}),
        enter: () => choose(false),
        'shift+enter': () => choose(true),
        // picking: Tab checks the highlighted card
        ...(picking() ? { tab: toggleHi } : {}),
        escape: close,
      },
      { when: 'always', overFocused: true },
    );
    // picking, with the keys on the cards: Space checks the highlighted one, / goes back to the field. Never while the
    // field has the focus, where they type
    const cards = picking() && onCards() ? keymap.bind({ space: toggleHi, '/': toField }, { overFocused: true }) : undefined;
    return () => {
      all();
      cards?.();
    };
  });
  const cur = () => items()[hi()]?.entry;
  return (
    // a layer of the window, not a dialog of its own: a card dragged out of it reaches the layers, the timeline and the
    // preview under it (a drag stays in the root view it starts in, and a dialog is one). While a card is carried it is
    // drawn but not seen, the card kept in hand (palette-effects.ts)
    <If when={paletteOpen()}>
      <Overlay class="absolute inset-0" style={{ opacity: effectDragging() ? 0 : 1, pointerEvents: effectDragging() ? 'none' : 'auto' }}>
        {/* the backdrop: a press closes, and a card let go over nothing ends its drag here */}
        <View class="absolute inset-0 bg-scrim/40" onPress={close} focusable={false} {...effectCatchAll()} testID="palette-backdrop" />
        <View
          role="dialog"
          // concentric corners: the sheet's (--radius-xl, 28) is the field's and the rows' (--radius-lg, 16) plus its padding (--space-4, 12)
          accessibilityLabel={tr('palette.label')}
          style={{
            ...dialogBox(layout() === 'grid' ? PALETTE_GRID_WIDTH : PALETTE_WIDTH),
            marginTop: PALETTE_TOP,
            maxHeight: windowSize().height - 2 * PALETTE_TOP,
          }}
          class="mx-auto gap-(--space-3) overflow-hidden rounded-(--radius-xl) bg-surface-container-high p-(--space-4) shadow-lg"
          testID="palette"
        >
          {/* picking: what the sheet is for, and how several are taken */}
          {picking() ? (
            <View class="flex-row items-center gap-(--space-2) px-(--space-2)" testID="pick-head">
              <Icon name="at-sign" size={18} tone="primary" />
              <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('palette.pick_title')}</Text>
              {/* the keys are on what they work; a finger has none, so it is told what a tap does */}
              {TOUCH ? (
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('palette.pick_hint_touch')}</Text>
              ) : null}
            </View>
          ) : null}
          {/* the field, and grid or list as the library's header switches them */}
          <View class="flex-row items-center gap-(--space-3)">
            <View class="flex-1">
              <TextField
                value={query()}
                onChange={query.set}
                onSubmit={() => paletteOpen() && choose(false)}
                // it opens typing, as a dialog gave its first field the focus
                inputRef={(r) => ((field = r), setTimeout(() => r.focus(), 0))}
                onFocus={() => onCards.set(false)}
                // picking with the keys on the cards: / brings them back here
                trailing={picking() && onCards() ? <KeyCap k="/" testID="palette-input-key" /> : null}
                autoFocus
                large
                icon="search"
                label={tr('palette.label')}
                placeholder={tr('palette.placeholder')}
                testID="palette-input"
              />
            </View>
            <Segmented
              value={layout()}
              onChange={setLayout}
              // as tall as the field beside it
              size="lg"
              testID="palette-view"
              items={[
                { value: 'grid', label: tr('library.grid'), icon: 'layout-grid' },
                { value: 'list', label: tr('library.list'), icon: 'list' },
              ]}
            />
          </View>
          {/* the library's kinds, several at once; with 素材 on, what kind of 素材 too */}
          <View class="flex-row flex-wrap gap-(--space-2)" accessibilityLabel={tr('palette.filter')} testID="palette-kinds">
            {(picking() ? (picking()!.chips ?? PICK_CHIPS) : CHIPS).map((k) => (
              <Chip
                label={
                  k === 'element'
                    ? tr('palette.element')
                    : k === 'said'
                      ? tr('palette.said')
                      : k === 'effect'
                        ? tr('effects.chip')
                        : k === 'feedback'
                          ? tr('chat.g.feedback')
                          : KIND_TITLE(k)
                }
                icon={k === 'element' ? 'box' : k === 'said' ? 'captions' : k === 'effect' ? 'wand-sparkles' : k === 'feedback' ? 'feedback-pin' : KIND_ICON[k]}
                ink={k === 'feedback' ? undefined : k === 'effect' ? 'label-green' : k === 'said' ? saidInk() : chipInk(k)}
                count={k !== 'element' && k !== 'said' && k !== 'effect' && k !== 'feedback' && countOf(counts(), k) ? String(countOf(counts(), k)) : undefined}
                selected={kinds().includes(k)}
                onPress={() => toggleKind(k)}
                testID={`palette-kind-${k}`}
              />
            ))}
            {kinds().includes('asset')
              ? MEDIA_FILTERS.map((m) => (
                  <Chip
                    label={m.label}
                    icon={m.icon}
                    ink={chipInk(m.id)}
                    selected={media().includes(m.id)}
                    onPress={() => toggleMedia(m.id)}
                    testID={`palette-media-${m.id}`}
                  />
                ))
              : null}
          </View>
          {/* effects listed: the layers to press to add the highlighted one to (palette-effect-targets.tsx) */}
          <If when={!picking() && items().some((x) => x.entry.effect)}>
            <EffectTargets effect={() => (cur()?.effect ? cur()!.effect : items().find((x) => x.entry.effect)?.entry.effect)} done={close} />
          </If>
          <If when={picking() && drill()}>
            <DrillPath />
          </If>
          <Results
            items={items()}
            hi={hi()}
            layout={layout()}
            groupTitle={groupTitle}
            onChoose={(i) => (picking() ? items()[i] && toggleChecked(items()[i]!.entry) : choose(false, i))}
            onCite={(i) => choose(true, i)}
            citable={(e) => !picking() && citable(e)}
            checked={picking() ? isChecked : undefined}
            // the key that checks the highlighted card, on it, while the keys are the cards'
            checkKey={picking() && onCards() ? 'space' : undefined}
            menu={menuAt}
            // an effect's card is dragged onto a layer's row in the tab column to add it there
            hold={(e) =>
              e.effect && !picking()
                ? { dragValue: effectDrag(e.effect), dragPreview: <DragChip title={e.title} preview={e.preview} />, onTouchStart: effectPressed }
                : undefined
            }
            onColumns={columns.set}
            refs={refs}
            empty={items().length === 0 && query().trim() ? tr('palette.empty', { q: query().trim() }) : undefined}
          />
          {/* a moment said, highlighted: the lines around it and where it is heard (palette-said.tsx) */}
          <If when={!picking() && !!cur()?.said}>
            <SaidAround said={() => cur()?.said} title={() => cur()?.title ?? ''} />
          </If>
          {/* picking: what is checked (a press takes one out), and the one button that puts them all in */}
          {picking() ? (
            <View
              class="flex-row items-center gap-(--space-2) rounded-(--radius-lg) bg-surface-container-highest p-(--space-2) pl-(--space-4)"
              testID="pick-tray"
            >
              <View class="min-w-0 flex-1 flex-row flex-wrap items-center gap-(--space-2)">
                {checked().length ? (
                  checked().map((e) => (
                    <Press
                      onPress={() => toggleChecked(e)}
                      class="h-8 flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-secondary-container px-(--space-3)"
                      accessibilityLabel={tr('palette.pick_remove', { title: e.title })}
                      testID={`pick-tray-${e.key}`}
                    >
                      {/* as it goes into the words: its kind's icon and its name */}
                      <Icon name={iconOfEntry(e)} size={16} tone={inkOfEntry(e)} />
                      <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) text-on-secondary-container">{e.title}</Text>
                      <Icon name="x" size={14} tone="on-secondary-container" />
                    </Press>
                  ))
                ) : (
                  <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('palette.pick_none')}</Text>
                )}
              </View>
              <Button
                variant="filled"
                icon="at-sign"
                label={checked().length ? tr('palette.pick_insert_n', { n: checked().length }) : tr('palette.pick_insert')}
                shortcut="enter"
                onPress={() => confirmPick(items()[hi()]?.entry)}
                testID="pick-confirm"
              />
            </View>
          ) : null}
          {/* what the keys do on the highlighted row; on a touch screen, what a finger does instead */}
          {picking() ? null : TOUCH ? (
            <Text
              class="px-(--space-4) pt-(--space-1) text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground"
              testID="palette-touch-hint"
            >
              {tr('palette.touch_hint')}
            </Text>
          ) : (
            <View class="flex-row items-center gap-(--space-4) px-(--space-4) pt-(--space-1)" testID="palette-keys">
              <Keys keys={layout() === 'grid' ? ['left', 'up', 'down', 'right'] : ['up', 'down']} label={tr('palette.move')} />
              {enters(cur()) ? <Keys keys={['enter']} label={cur() ? enterWord(cur()!) : tr('palette.open')} /> : null}
              {cur() && citable(cur()!) ? <Keys keys={['shift+enter']} label={tr('palette.cite')} /> : null}
              <View class="flex-1" />
              <Keys keys={['escape']} label={tr('palette.close')} />
            </View>
          )}
          {/* the onboarding draws over the sheet while it is open */}
          <GuideLayer />
        </View>
      </Overlay>
    </If>
  );
}
