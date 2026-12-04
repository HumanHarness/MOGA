// The palette (Ctrl/⌘+K, or the rail's search): one field that finds anything to open, grouped by what it is: assets
// (the project's assets, its videos, pictures, sounds and subtitles), compositions, panels and Settings' pages, as
// ClipCombo's and Tobs' palettes do. Assets and compositions come from the search operation (an inverted index on the
// server, Chinese names found by pinyin too); panels and Settings' pages are matched here the same way. The arrows move
// the highlight; Enter opens it (an asset or a composition in a preview tab, a panel where it is, a Settings page);
// Shift+Enter puts an asset or a composition into the message being written, as @ does.
import { LOOK, kindLabel } from '../ui/labels';
import { compositionIcon, compositionLabel } from './labels';
import { effect, keymap, Scroll, Text, untracked, View, type ViewRef } from 'nsh';
import { Button as Press, Dialog } from 'nsh/base';
import { pinyin } from 'pinyin-pro';
import { TextField } from '../ui/field';
import { dialogBox } from '../ui/dialog';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { op, type Ref } from '../api';
import { citing, openTab, paletteOpen, sessionsOpen, tell } from '../store';
import { settingsOpen } from './settings-open';
import { open as showPanel, panels, PREVIEW } from '../panels';
import { section, SECTIONS } from './settings';
import { windowSize } from '../ui/panel';
import { t as tr } from 'nsh/i18n';
import { here, scoped, scopedComputed } from '../scope';
import { GuideLayer } from './guide';

/** Where the palette sits: in the upper part of the window, as a search sheet does. */
const PALETTE_WIDTH = 640;
const PALETTE_TOP = 96;
/** How many rows one group shows at most. */
const PER_GROUP = 8;

// ---- matching panels and Settings' pages: as written, or a Chinese title by its pinyin (面板: "mianban" or "mb")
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

// ---- what can be found
type Group = 'assets' | 'compositions' | 'panels' | 'settings';
const GROUPS: Group[] = ['assets', 'compositions', 'panels', 'settings'];
type Kind = 'composition' | 'asset' | 'reference' | 'media';
/** A search result, as the search operation returns it. */
type Hit = { kind: Kind; id: string; title: string; detail?: string; score: number };
type Item = {
  key: string;
  group: Group;
  title: string;
  detail: string;
  icon: IconName;
  /** The icon's colour: a composition's label, or a video, picture or sound's kind (ui/labels.ts). */
  ink?: Tone;
  score: number;
  open: () => void;
  /** Into the message being written (Shift+Enter); only what a message can point at. */
  cite?: () => void;
};

const KINDS: Kind[] = ['asset', 'reference', 'media', 'composition'];
const mediaKind = (h: Hit) => (h.kind === 'media' ? (h.detail ?? 'image') : h.kind);
const ICON: Record<string, IconName> = {
  composition: 'clapperboard',
  asset: 'shapes',
  reference: 'video',
  image: 'image',
  audio: 'mic',
  subtitle: 'type',
};

const hitInk = (h: Hit): Tone | undefined => {
  const l = h.kind === 'composition' ? compositionLabel(h.id) : kindLabel(h.kind === 'reference' ? 'video' : h.kind === 'media' ? mediaKind(h) : undefined);
  return l ? LOOK[l].ink : undefined;
};

/** Opens a search result in a preview tab; subtitles have no tab, they go into the message instead. */
function openHit(h: Hit) {
  if (h.kind === 'media' && h.detail === 'subtitle') return citeHit(h);
  settingsOpen.set(false);
  openTab({ kind: h.kind, name: h.id });
  showPanel(PREVIEW);
}
function citeHit(h: Hit) {
  const ref: Ref = { kind: h.kind, id: h.id, label: h.title };
  settingsOpen.set(false);
  sessionsOpen.set(false);
  showPanel('chat');
  citing.set(ref);
  tell(tr('palette.cited', { title: h.title }));
}

const query = scoped('');
const hits = scoped<Hit[]>([]);
const hi = scoped(0);

const items = scopedComputed<Item[]>(() => {
  const q = query();
  const found: Item[] = hits().map((h) => ({
    key: `${h.kind}:${h.id}`,
    group: h.kind === 'composition' ? 'compositions' : 'assets',
    title: h.title,
    detail: h.kind === 'composition' && h.title !== h.id ? `${tr('palette.kind.composition')} · ${h.id}` : tr(`palette.kind.${mediaKind(h)}`),
    icon: h.kind === 'composition' ? compositionIcon(h.id) : (ICON[mediaKind(h)] ?? 'shapes'),
    ...(hitInk(h) ? { ink: hitInk(h) } : {}),
    score: h.score,
    open: () => openHit(h),
    cite: () => citeHit(h),
  }));
  const shown: Item[] = panels()
    .map((p) => ({
      key: `panel:${p.id}`,
      group: 'panels' as const,
      title: p.title,
      detail: tr('palette.show_panel'),
      icon: p.icon,
      score: matchScore([p.title, p.id], q),
      open: () => {
        settingsOpen.set(false);
        showPanel(p.id);
      },
    }))
    .filter((x) => x.score > 0);
  const pages: Item[] = SECTIONS.map((s) => ({
    key: `settings:${s.id}`,
    group: 'settings' as const,
    title: s.title,
    detail: tr('palette.open_settings', { title: s.title }),
    icon: s.icon,
    score: matchScore([s.title, s.id, ...tr(`palette.kw.${s.id}`).split(' ')], q),
    open: () => {
      section.set(s.id);
      settingsOpen.set(true);
    },
  })).filter((x) => x.score > 0);
  const all = [...found, ...shown, ...pages];
  // grouped by what they are, best first inside a group
  return GROUPS.flatMap((g) =>
    all
      .filter((x) => x.group === g)
      .sort((a, b) => b.score - a.score)
      .slice(0, PER_GROUP),
  );
});

function close() {
  paletteOpen.set(false);
  query.set('');
}
/** Takes the highlighted row: opens it, or with Shift puts it into the message (what cannot go there opens). */
function choose(cite: boolean, i = hi()) {
  const it = items()[i];
  if (!it) return;
  close();
  (cite && it.cite ? it.cite : it.open)();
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

export function Palette() {
  // the search follows the typing a moment later; the last answer asked for wins
  let asked = '';
  effect(() => {
    if (!paletteOpen()) return;
    const q = query().trim();
    const w = here();
    const set = hits.set;
    const wait = setTimeout(
      () => {
        asked = q;
        op<Hit[]>('search', { q, kind: KINDS, limit: 40 }, w).then(
          (r) => asked === q && set(r),
          () => asked === q && set([]),
        );
      },
      q ? 80 : 0,
    );
    return () => clearTimeout(wait);
  });
  // a new list starts with its best row highlighted
  effect(() => {
    items();
    untracked(() => hi.set(0));
  });
  const rows: ViewRef[] = [];
  const move = (by: number) => {
    const n = items().length;
    if (!n) return;
    hi.set((hi() + by + n) % n);
    rows[hi()]?.reveal({ vertical: 'nearest' });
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
  const cur = () => items()[hi()];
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
              <Text class="px-(--space-4) pb-(--space-1) pt-(--space-3) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
                {tr(`palette.g.${it.group}`)}
              </Text>
            ) : null}
            <Press
              ref={(r: ViewRef) => (rows[i] = r)}
              onPress={() => choose(false, i)}
              selected={i === hi()}
              class="h-12 flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-4) hover:bg-accent selected:bg-secondary-container"
              accessibilityLabel={`${it.title} · ${it.detail}`}
              testID={`palette-row-${it.key}`}
            >
              <View class="w-8 items-center">
                <Icon name={it.icon} size={20} tone={i === hi() ? 'on-secondary-container' : (it.ink ?? 'muted-foreground')} />
              </View>
              <View class="flex-1">
                <Text
                  class={`truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium ${i === hi() ? 'text-on-secondary-container' : 'text-foreground'}`}
                >
                  {it.title}
                </Text>
                <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{it.detail}</Text>
              </View>
            </Press>
          </>
        ))}
      </Scroll>
      {/* what the keys do on the highlighted row */}
      <View class="flex-row items-center gap-(--space-4) px-(--space-4) pt-(--space-1)" testID="palette-keys">
        <Keys keys={['up', 'down']} label={tr('palette.move')} />
        <Keys keys={['enter']} label={cur()?.cite ? tr('palette.preview') : tr('palette.open')} />
        {cur()?.cite ? <Keys keys={['shift+enter']} label={tr('palette.cite')} /> : null}
        <View class="flex-1" />
        <Keys keys={['escape']} label={tr('palette.close')} />
      </View>
      {/* the onboarding draws over the dialog while it is open */}
      <GuideLayer />
    </Dialog>
  );
}
