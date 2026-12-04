// The palette (Ctrl/⌘+K, or the rail's search): one field that finds what is in the library, with the library's kinds as
// chips under it to narrow the list (several at once, and a kind of 素材 once 素材 is on, as the library's filter does).
// Its rows are the library's own (the browse operation), matched here as written or a Chinese title by its pinyin, and
// grouped by kind, compositions first. With nothing typed it starts with what is open in the preview's tabs and what
// was opened lately in this project (kept on this computer); typed, those come first among rows that match as well.
// The arrows move the highlight; Enter opens it as a double click in the library does; Shift+Enter puts it into the
// message being written, as @ does (a skill as its /skill).
import { effect, keymap, Scroll, Storage, Text, untracked, View, type ViewRef } from 'nsh';
import { Button as Press, Dialog } from 'nsh/base';
import { pinyin } from 'pinyin-pro';
import { TextField } from '../ui/field';
import { Chip } from '../ui/chip';
import { dialogBox } from '../ui/dialog';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { LOOK, kindLabel, labelOf } from '../ui/labels';
import { op, projectId, type Ref } from '../api';
import { active, citing, composition, draftSkill, info, openTab, paletteOpen, sessionsOpen, tabs, tell, timeline, type Tab } from '../store';
import { settingsOpen } from './settings-open';
import { open as showPanel, openSide, PREVIEW } from '../panels';
import { windowSize } from '../ui/panel';
import { t as tr } from 'nsh/i18n';
import { here, scoped, scopedComputed } from '../scope';
import { GuideLayer } from './guide';
import { KIND_ICON, KIND_TITLE, MEDIA_FILTERS, SHOWN, iconOf, inkOf, keyOf, type Kind, type Listing, type Media, type Row } from './assets-library';
import { open as openRow, opens, refOf } from './assets-actions';
import { countOf } from './assets-filters';
import { pickLayer, seek } from './feedback';
import { iconOfTrack } from './labels';
import { REF_ICON } from './draft';

/** Where the palette sits: in the upper part of the window, as a search sheet does. */
const PALETTE_WIDTH = 640;
const PALETTE_TOP = 96;
/** How many rows one kind shows at most, and with chips on (the list is what was asked for). */
const PER_GROUP = 8;
const PER_GROUP_FILTERED = 50;
/** How far into an element's stretch the playhead lands: at its very start it is often still coming in (behind a
 * transition, or not drawn yet), so the outline would sit on what was there before. */
const LAND_S = 0.5;
/** How many opened things a project keeps on this computer. */
const RECENT_MAX = 50;
/** Every kind the library lists: 素材 covers the components, videos, media, codebases, websites and documents. */
const ASSET_KINDS: Kind[] = ['asset', 'component', 'reference', 'media', 'codebase', 'site', 'document'];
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
/** An element as the search operation finds it (search kind element). */
type El = { composition: string; id: string; name?: string; type?: string; in?: string; time?: string; text?: string };
/** What the chips narrow by: the library's kinds, and elements after compositions. */
type ChipKind = Kind | 'element';
const CHIPS: ChipKind[] = [SHOWN[0]!, 'element', ...SHOWN.slice(1)];
type Entry = { key: string; chip: ChipKind; title: string; detail: string; fields: string[]; row?: Row; el?: El };
const elementKey = (e: El) => `element:${e.composition}#${e.id}`;
const titleOf = (composition: string) => info()?.compositions.find((c) => c.name === composition)?.title ?? composition;
const ofRow = (r: Row): Entry => ({
  key: keyOf(r),
  chip: ASSET_KINDS.includes(r.kind) ? 'asset' : r.kind,
  title: r.title,
  detail: r.detail,
  fields: [r.title, r.name, r.detail, ...r.tags],
  row: r,
});
const ofElement = (e: El): Entry => ({
  key: elementKey(e),
  chip: 'element',
  title: e.name ?? e.id,
  detail: [tr('palette.element_in', { composition: titleOf(e.composition) }), e.time, e.text].filter(Boolean).join(' · '),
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
/** The library row a preview tab shows (a compare or a layer's tab shows none). */
export const tabKey = (t: Tab): string | null =>
  t.kind === 'doc' ? (t.name.startsWith('layer:') ? null : t.name) : t.kind === 'compare' ? null : `${t.kind}:${t.name}`;
/** What an element opened lately keeps: enough to draw its row while nothing is typed. */
const keptOf = (e: El): El => ({
  composition: e.composition,
  id: e.id,
  ...(e.name ? { name: e.name } : {}),
  ...(e.type ? { type: e.type } : {}),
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
const counts = scoped<Listing['counts'] | undefined>(undefined);
const kinds = scoped<ChipKind[]>([]);
const media = scoped<Media[]>([]);
const hi = scoped(0);
/** An element chosen in a composition whose timeline is still on its way: picked once it is in. */
const pending = scoped<El | null>(null);

type Group = ChipKind | 'open' | 'recent';
type Item = { entry: Entry; group: Group };

const items = scopedComputed<Item[]>(() => {
  const q = query().trim();
  const on = kinds();
  const assetKinds = (e: Entry) => !media().length || !on.includes('asset') || e.chip !== 'asset' || (!!e.row?.media && media().includes(e.row.media));
  const all = [...rows().map(ofRow), ...(q ? elements().map(ofElement) : Object.values(recentElements()).map(ofElement))];
  const shown = all.filter((e) => (!on.length || on.includes(e.chip)) && assetKinds(e));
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
    const scores = new Map(shown.map((e) => [e.key, matchScore(e.fields, q)]));
    const score = (e: Entry) => scores.get(e.key) ?? 0;
    return byKind(
      shown.filter((e) => score(e) > 0),
      score,
    );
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
    ...opened,
    ...lately,
    ...byKind(
      shown.filter((e) => !seen.has(e.key) && !e.el),
      () => 0,
    ),
  ];
});

const groupTitle = (g: Group) =>
  g === 'open' ? tr('palette.g.open') : g === 'recent' ? tr('palette.g.recent') : g === 'element' ? tr('palette.element') : KIND_TITLE(g);
const toggleKind = (k: ChipKind) => kinds.set(kinds().includes(k) ? kinds().filter((x) => x !== k) : [...kinds(), k]);
const toggleMedia = (m: Media) => media.set(media().includes(m) ? media().filter((x) => x !== m) : [...media(), m]);
/** An entry's icon and its colour: a library row's as the library draws it, an element's as the timeline draws its track. */
const iconOfEntry = (e: Entry): IconName => (e.row ? iconOf(e.row) : iconOfTrack({ type: e.el?.type ?? '' }));
const inkOfEntry = (e: Entry): Tone => (e.row ? inkOf(e.row) : LOOK[(e.el?.type && kindLabel(e.el.type)) || labelOf(undefined)].ink);

function close() {
  paletteOpen.set(false);
  query.set('');
  kinds.set([]);
  media.set([]);
}
/** What a message can point at: an element, a skill as its /skill, any row a reference names. */
const refOfEntry = (e: Entry): Ref | null =>
  e.el ? { kind: 'layer', id: e.el.id, composition: e.el.composition, ...(e.el.in ? { scene: e.el.in } : {}), label: e.title } : e.row ? refOf(e.row) : null;
const citable = (e: Entry) => e.row?.kind === 'skill' || !!refOfEntry(e);
/** Whether Enter shows it in a preview tab (else, for what has no tab, it goes into the message). */
const tabbed = (e: Entry) => !!e.el || (!!e.row && opens(e.row));
function cite(e: Entry) {
  settingsOpen.set(false);
  sessionsOpen.set(false);
  showPanel('chat');
  if (e.row?.kind === 'skill') draftSkill.set(e.row.name);
  else citing.set(refOfEntry(e));
  tell(tr('palette.cited', { title: e.title }));
}
/** An element: its composition in a preview tab (added when it is not one), then the playhead where it comes in and the
 * element picked, as a click on it in the preview does. */
function openElement(el: El) {
  pending.set(el);
  openTab({ kind: 'composition', name: el.composition });
  openSide(PREVIEW);
}
/** Takes the highlighted row: opens it as the library does, or with Shift puts it into the message (what cannot go
 * there opens; what has no tab, a subtitle or a template, goes into the message). */
function choose(withShift: boolean, i = hi()) {
  const it = items()[i];
  if (!it) return;
  close();
  const e = it.entry;
  // an element opened is kept once it is picked, after its composition's tab
  if (!e.el || withShift) remember(e.key, e.el);
  if (citable(e) && (withShift || !tabbed(e))) return cite(e);
  settingsOpen.set(false);
  if (e.el) openElement(e.el);
  else if (e.row) openRow(e.row);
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

/** A chip's icon colour: its kind's colour label where it has one (ui/labels.ts), as the library's rows draw it. */
const chipInk = (k: string) => {
  const l = kindLabel(k);
  return l ? LOOK[l].ink : undefined;
};

export function Palette() {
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
    op<Listing>('browse', { deep: true, kind: LISTED }, here()).then(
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
      op<(El & { path: string })[]>('search', { kind: 'element', q, limit: 50 }, w).then(
        (r) => asked === q && set(r.filter((e) => e.id !== 'meta')),
        () => asked === q && set([]),
      );
    }, 80);
    return () => clearTimeout(wait);
  });
  // an element chosen: once its composition's timeline is in, the playhead goes where it comes in and it is picked
  effect(() => {
    const el = pending();
    const tl = timeline();
    if (!el || !tl || composition() !== el.composition || tl.composition !== el.composition) return;
    untracked(() => {
      pending.set(null);
      const parts = tl.tracks.flatMap((t) => t.parts).filter((x) => x.layer === el.id);
      const part = parts.find((x) => !el.in || x.scene === el.in) ?? parts[0];
      if (!part) return;
      seek(part.start + Math.min(LAND_S, (part.end - part.start) / 2));
      pickLayer(part.scene, part.layer);
      remember(elementKey(el), el);
    });
  });
  // a new list starts with its best row highlighted
  effect(() => {
    items();
    untracked(() => hi.set(0));
  });
  const refs: ViewRef[] = [];
  const move = (by: number) => {
    const n = items().length;
    if (!n) return;
    hi.set((hi() + by + n) % n);
    refs[hi()]?.reveal({ vertical: 'nearest' });
  };
  // while it is open the arrows, Enter and Shift+Enter are the palette's, over the field that has the focus
  effect(() => {
    if (!paletteOpen()) return;
    return keymap.bind(
      {
        up: () => move(-1),
        down: () => move(1),
        enter: () => choose(false),
        'shift+enter': () => choose(true),
        escape: close,
      },
      { when: 'always', overFocused: true },
    );
  });
  const cur = () => items()[hi()]?.entry;
  return (
    <Dialog
      open={paletteOpen()}
      // Ctrl/⌘+K is pressed all the time: the palette and its backdrop come and go at once, with no slide or fade
      animation="none"
      onOpenChange={({ open }) => !open && close()}
      // concentric corners: the sheet's (--radius-xl, 28) is the field's and the rows' (--radius-lg, 16) plus its padding (--space-4, 12)
      accessibilityLabel={tr('palette.label')}
      style={{ ...dialogBox(PALETTE_WIDTH), marginTop: PALETTE_TOP, maxHeight: windowSize().height - 2 * PALETTE_TOP }}
      class="mx-auto gap-(--space-3) overflow-hidden rounded-(--radius-xl) bg-surface-container-high p-(--space-4) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      backdropTestID="palette-backdrop"
      testID="palette"
    >
      <TextField
        value={query()}
        onChange={query.set}
        onSubmit={() => paletteOpen() && choose(false)}
        autoFocus
        large
        icon="search"
        label={tr('palette.label')}
        placeholder={tr('palette.placeholder')}
        testID="palette-input"
      />
      {/* the library's kinds, several at once; with 素材 on, what kind of 素材 too */}
      <View class="flex-row flex-wrap gap-(--space-2)" accessibilityLabel={tr('palette.filter')} testID="palette-kinds">
        {CHIPS.map((k) => (
          <Chip
            label={k === 'element' ? tr('palette.element') : KIND_TITLE(k)}
            icon={k === 'element' ? REF_ICON.layer : KIND_ICON[k]}
            ink={k === 'element' ? LOOK[labelOf(undefined)].ink : chipInk(k)}
            count={k !== 'element' && countOf(counts(), k) ? String(countOf(counts(), k)) : undefined}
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
      <Scroll class="shrink" contentClass="gap-(--space-1)" testID="palette-results">
        {items().length === 0 && query().trim() ? (
          <Text
            class="px-(--space-4) py-(--space-6) text-center text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground"
            testID="palette-empty"
          >
            {tr('palette.empty', { q: query().trim() })}
          </Text>
        ) : null}
        {items().map((it, i) => (
          <>
            {it.group !== items()[i - 1]?.group ? (
              <Text
                class="px-(--space-4) pb-(--space-1) pt-(--space-3) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground"
                testID={`palette-group-${it.group}`}
              >
                {groupTitle(it.group)}
              </Text>
            ) : null}
            <Press
              ref={(r: ViewRef) => (refs[i] = r)}
              onPress={() => choose(false, i)}
              selected={i === hi()}
              class="h-12 flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-4) hover:bg-accent selected:bg-secondary-container"
              accessibilityLabel={`${it.entry.title} · ${it.entry.detail}`}
              testID={`palette-row-${it.entry.key}`}
            >
              <View class="w-8 items-center">
                <Icon name={iconOfEntry(it.entry)} size={20} tone={i === hi() ? 'on-secondary-container' : inkOfEntry(it.entry)} />
              </View>
              <View class="flex-1">
                <Text
                  class={`truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium ${i === hi() ? 'text-on-secondary-container' : 'text-foreground'}`}
                >
                  {it.entry.title}
                </Text>
                <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{it.entry.detail}</Text>
              </View>
            </Press>
          </>
        ))}
      </Scroll>
      {/* what the keys do on the highlighted row */}
      <View class="flex-row items-center gap-(--space-4) px-(--space-4) pt-(--space-1)" testID="palette-keys">
        <Keys keys={['up', 'down']} label={tr('palette.move')} />
        <Keys keys={['enter']} label={cur() && citable(cur()!) && tabbed(cur()!) ? tr('palette.preview') : tr('palette.open')} />
        {cur() && citable(cur()!) ? <Keys keys={['shift+enter']} label={tr('palette.cite')} /> : null}
        <View class="flex-1" />
        <Keys keys={['escape']} label={tr('palette.close')} />
      </View>
      {/* the onboarding draws over the dialog while it is open */}
      <GuideLayer />
    </Dialog>
  );
}
