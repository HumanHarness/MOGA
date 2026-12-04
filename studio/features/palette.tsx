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
import { Icon } from '../ui/icon';
import { LOOK, kindLabel } from '../ui/labels';
import { op, projectId } from '../api';
import { active, citing, draftSkill, info, paletteOpen, sessionsOpen, tabs, tell, type Tab } from '../store';
import { settingsOpen } from './settings-open';
import { open as showPanel } from '../panels';
import { windowSize } from '../ui/panel';
import { t as tr } from 'nsh/i18n';
import { here, scoped, scopedComputed } from '../scope';
import { GuideLayer } from './guide';
import { KIND_ICON, KIND_TITLE, MEDIA_FILTERS, SHOWN, iconOf, inkOf, keyOf, type Kind, type Listing, type Media, type Row } from './assets-library';
import { open as openRow, opens, refOf } from './assets-actions';
import { countOf } from './assets-filters';

/** Where the palette sits: in the upper part of the window, as a search sheet does. */
const PALETTE_WIDTH = 640;
const PALETTE_TOP = 96;
/** How many rows one kind shows at most, and with chips on (the list is what was asked for). */
const PER_GROUP = 8;
const PER_GROUP_FILTERED = 50;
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

// ---- what was opened lately, per project, newest first: the preview's tab on screen, or a row opened from here
const recent = scoped<string[]>([]);
const recentKey = (project: string) => `moga.palette-recent.${project}`;
/** The project open here (a served project in the browser has only its info's). */
const project = () => projectId() || info()?.id || '';
/** The library row a preview tab shows (a compare or a layer's tab shows none). */
export const tabKey = (t: Tab): string | null =>
  t.kind === 'doc' ? (t.name.startsWith('layer:') ? null : t.name) : t.kind === 'compare' ? null : `${t.kind}:${t.name}`;
function remember(key: string) {
  const id = project();
  if (!id || recent()[0] === key) return;
  const next = [key, ...recent().filter((k) => k !== key)].slice(0, RECENT_MAX);
  recent.set(next);
  void Storage.setItem(recentKey(id), JSON.stringify(next));
}

// ---- the list
/** The chip a row comes under: its own kind, or 素材 for what the library files there. */
const chipOf = (r: Row): Kind => (ASSET_KINDS.includes(r.kind) ? 'asset' : r.kind);
const query = scoped('');
const rows = scoped<Row[]>([]);
const counts = scoped<Listing['counts'] | undefined>(undefined);
const kinds = scoped<Kind[]>([]);
const media = scoped<Media[]>([]);
const hi = scoped(0);

type Group = Kind | 'open' | 'recent';
type Item = { row: Row; group: Group };

const items = scopedComputed<Item[]>(() => {
  const q = query().trim();
  const on = kinds();
  const shown = rows().filter(
    (r) =>
      (!on.length || on.includes(chipOf(r))) && (!media().length || !on.includes('asset') || chipOf(r) !== 'asset' || (!!r.media && media().includes(r.media))),
  );
  const openKeys = tabs()
    .map(tabKey)
    .filter((k): k is string => !!k);
  // open tabs first, then the newest opened: a lower rank comes first, the rest after them
  const rank = new Map<string, number>();
  [...openKeys, ...recent()].forEach((k, i) => !rank.has(k) && rank.set(k, i));
  const rankOf = (r: Row) => rank.get(keyOf(r)) ?? Infinity;
  const per = on.length ? PER_GROUP_FILTERED : PER_GROUP;
  const byKind = (list: Row[], score: (r: Row) => number): Item[] =>
    SHOWN.flatMap((g) =>
      list
        .filter((r) => chipOf(r) === g)
        .sort((a, b) => score(b) - score(a) || rankOf(a) - rankOf(b))
        .slice(0, per)
        .map((row) => ({ row, group: g })),
    );
  if (q) {
    const scores = new Map(shown.map((r) => [keyOf(r), matchScore([r.title, r.name, r.detail, ...r.tags], q)]));
    const score = (r: Row) => scores.get(keyOf(r)) ?? 0;
    return byKind(
      shown.filter((r) => score(r) > 0),
      score,
    );
  }
  // nothing typed: what is open, then what was opened lately (each once), then the library, compositions first
  const byKey = new Map(shown.map((r) => [keyOf(r), r]));
  const seen = new Set<string>();
  const take = (keys: string[], group: Group): Item[] =>
    keys.flatMap((k) => {
      const row = byKey.get(k);
      if (!row || seen.has(k)) return [];
      seen.add(k);
      return [{ row, group }];
    });
  const opened = take(openKeys, 'open');
  const lately = take(recent(), 'recent').slice(0, PER_GROUP);
  lately.forEach((x) => seen.add(keyOf(x.row)));
  return [
    ...opened,
    ...lately,
    ...byKind(
      shown.filter((r) => !seen.has(keyOf(r))),
      () => 0,
    ),
  ];
});

const groupTitle = (g: Group) => (g === 'open' ? tr('palette.g.open') : g === 'recent' ? tr('palette.g.recent') : KIND_TITLE(g));
const toggleKind = (k: Kind) => kinds.set(kinds().includes(k) ? kinds().filter((x) => x !== k) : [...kinds(), k]);
const toggleMedia = (m: Media) => media.set(media().includes(m) ? media().filter((x) => x !== m) : [...media(), m]);

function close() {
  paletteOpen.set(false);
  query.set('');
  kinds.set([]);
  media.set([]);
}
/** What Shift+Enter can put into the message: a skill as its /skill, anything a message can point at as a reference. */
const citable = (r: Row) => r.kind === 'skill' || !!refOf(r);
function cite(r: Row) {
  settingsOpen.set(false);
  sessionsOpen.set(false);
  showPanel('chat');
  if (r.kind === 'skill') draftSkill.set(r.name);
  else citing.set(refOf(r));
  tell(tr('palette.cited', { title: r.title }));
}
/** Takes the highlighted row: opens it as the library does, or with Shift puts it into the message (what cannot go
 * there opens; what has no tab, a subtitle or a template, goes into the message). */
function choose(withShift: boolean, i = hi()) {
  const it = items()[i];
  if (!it) return;
  close();
  const r = it.row;
  remember(keyOf(r));
  if (citable(r) && (withShift || !opens(r))) return cite(r);
  settingsOpen.set(false);
  openRow(r);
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
    const set = recent.set;
    const done = loadedFor.set;
    if (!id) return;
    void Storage.getItem(recentKey(id)).then((v) => {
      let got: unknown = [];
      try {
        got = JSON.parse(v ?? '[]');
      } catch {}
      set(Array.isArray(got) ? got.filter((k): k is string => typeof k === 'string').slice(0, RECENT_MAX) : []);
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
  const cur = () => items()[hi()]?.row;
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
        {SHOWN.map((k) => (
          <Chip
            label={KIND_TITLE(k)}
            icon={KIND_ICON[k]}
            ink={chipInk(k)}
            count={countOf(counts(), k) ? String(countOf(counts(), k)) : undefined}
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
              accessibilityLabel={`${it.row.title} · ${it.row.detail}`}
              testID={`palette-row-${keyOf(it.row)}`}
            >
              <View class="w-8 items-center">
                <Icon name={iconOf(it.row)} size={20} tone={i === hi() ? 'on-secondary-container' : inkOf(it.row)} />
              </View>
              <View class="flex-1">
                <Text
                  class={`truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium ${i === hi() ? 'text-on-secondary-container' : 'text-foreground'}`}
                >
                  {it.row.title}
                </Text>
                <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{it.row.detail}</Text>
              </View>
            </Press>
          </>
        ))}
      </Scroll>
      {/* what the keys do on the highlighted row */}
      <View class="flex-row items-center gap-(--space-4) px-(--space-4) pt-(--space-1)" testID="palette-keys">
        <Keys keys={['up', 'down']} label={tr('palette.move')} />
        <Keys keys={['enter']} label={cur() && citable(cur()!) && opens(cur()!) ? tr('palette.preview') : tr('palette.open')} />
        {cur() && citable(cur()!) ? <Keys keys={['shift+enter']} label={tr('palette.cite')} /> : null}
        <View class="flex-1" />
        <Keys keys={['escape']} label={tr('palette.close')} />
      </View>
      {/* the onboarding draws over the dialog while it is open */}
      <GuideLayer />
    </Dialog>
  );
}
