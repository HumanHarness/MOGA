// Missing files, as an editor's offline footage (ops/media-missing.ts): files the project's elements show that are no
// longer where they were. Opening a project with any says so once in the snack bar (处理 opens the list); the list
// (this dialog) shows each with where it is used, and relinks it to a file picked here (every element that shows it
// follows, by its id) or downloads it again from MOGA Hub. The library marks them where they were, the preview's
// element list marks the elements that show one, and the preview's note over a composition with one opens this list.
import { Picker as Files, Scroll, Text, untracked, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { MissingFile } from '../../core/library.ts';
import { base, rpc } from '../api';
import { Button } from '../ui/button';
import { dialogBox } from '../ui/dialog';
import { Icon, type IconName } from '../ui/icon';
import { info, notice, refresh, revision, reviseProject, tell } from '../store';
import { tellError } from '../error-notice';
import { here, scoped, scopedComputed, scopeEffect, type Win } from '../scope';
import { sendBytes } from './imports';
import { errorWords } from './error-words';
export type { MissingFile, MissingUse } from '../../core/library.ts';

/** What missing_media last said for this window's project. */
export const missingFiles = scoped<MissingFile[]>([]);
/** The list is open: with the file it was opened for first, or '' for all. */
const shown = scoped<string | null>(null);
/** The files being relinked or downloaded again, by src. */
const busy = scoped<string[]>([]);

export const openMissing = (src = '') => shown.set(src);

/** The ids of the elements of a composition that show a missing file. */
export const missingIn = scopedComputed(() => {
  const by = new Map<string, Set<string>>();
  for (const m of missingFiles())
    for (const u of m.uses)
      if ('composition' in u) {
        const s = by.get(u.composition) ?? new Set<string>();
        u.elements.forEach((e) => s.add(e));
        by.set(u.composition, s);
      }
  return by;
});
/** The missing file an element of a composition shows, if it shows one. */
export const missingOf = (composition: string, element: string): MissingFile | undefined =>
  missingIn().get(composition)?.has(element)
    ? missingFiles().find((m) => m.uses.some((u) => 'composition' in u && u.composition === composition && u.elements.includes(element)))
    : undefined;

// asked again whenever the project is read again (a file changed, an agent's edit, a relink); said once per project
// in each window, when it opens with some
const told = new Set<string>();
scopeEffect(() => {
  const i = info();
  revision();
  if (!i) return missingFiles.set([]);
  const w = here();
  let current = true;
  void rpc('missing_media', {}, w)
    .then((all) =>
      w.run(() => {
        if (!current || untracked(info)?.id !== i.id) return;
        missingFiles.set(all);
        const key = `${w.key}:${i.id}`;
        if (all.length && !told.has(key)) {
          told.add(key);
          void sayWhenFree(w, i.id);
        }
      }),
    )
    .catch(() => {});
  return () => {
    current = false;
  };
});

/** Says how many are missing once the snack bar is free; another note on opening (a newer version on the Hub, which
 * may come a moment later) is not written over, and one that writes over this one is waited out, then this says it
 * again. */
async function sayWhenFree(w: Win, project: string) {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (let tries = 0; tries < 3; tries++) {
    for (let k = 0; k < 40 && w.run(notice); k++) await wait(500);
    const n = w.run(() => info()?.id === project && missingFiles().length);
    if (!n || w.closed) return;
    const text = tr('missing.on_open', { n });
    w.run(() => tell(text, { label: tr('missing.handle'), run: () => w.run(() => openMissing()) }));
    await wait(3000);
    const now = w.run(notice);
    if (!now || now.text === text) return;
  }
}

const EXTENSIONS: Record<MissingFile['kind'], string[]> = {
  video: 'mp4 mov webm m4v mkv'.split(' '),
  image: 'png jpg jpeg gif webp svg avif'.split(' '),
  audio: 'mp3 wav m4a aac ogg flac'.split(' '),
  subtitle: 'srt vtt ass ssa'.split(' '),
  lut: ['cube'],
  // a kept file is relinked to one like it: the same extension
  file: [],
};
const ICON: Record<MissingFile['kind'], IconName> = { video: 'film', image: 'image', audio: 'music', subtitle: 'captions', lut: 'palette', file: 'file' };

/** Done with one: the project is read again (the library, the stage and this list follow). */
async function working(m: MissingFile, work: (w: Win, current: () => boolean) => Promise<string | null>) {
  const w = here();
  const project = base.of(w)();
  const current = () => !w.closed && base.of(w)() === project;
  busy.set([...busy(), m.src]);
  try {
    const said = await work(w, current);
    if (!said || !current()) return;
    await w.run(refresh);
    if (current())
      w.run(() => {
        reviseProject();
        tell(said);
      });
  } catch (e) {
    if (current()) w.run(() => tellError(errorWords(e), e));
  } finally {
    w.run(() => busy.set(busy().filter((x) => x !== m.src)));
  }
}

/** Picks a file of the same kind and points the missing one at it. */
export function relink(m: MissingFile) {
  return working(m, async (w, current) => {
    const [got] = await Files.pickFiles({
      multiple: false,
      filters: [{ name: tr('missing.relink_one', { name: m.name }), extensions: m.kind === 'file' ? [m.name.split('.').pop()!] : EXTENSIONS[m.kind] }],
    });
    const file = got?.file;
    if (!file || !current()) return null;
    const name = got.name || file.name;
    const sent = await sendBytes(file, w);
    if (!current()) return null;
    const r = await rpc('relink_media', { media: m.src, name, ...sent }, w);
    return r.also.length ? tr('missing.relinked_also', { name: m.name, n: r.also.length }) : tr('missing.relinked', { name: m.name });
  });
}
/** Downloads it again from the MOGA Hub package it came in. */
export function refetch(m: MissingFile) {
  return working(m, async (w) => {
    await rpc('refetch_media', { media: m.src }, w);
    return tr('missing.refetched', { name: m.name });
  });
}

const whereOf = (m: MissingFile) => m.uses.map((u) => ('composition' in u ? u.composition : u.asset)).join('、');

function MissingRow(props: { m: MissingFile; first: boolean }) {
  const m = props.m;
  const on = () => busy().includes(m.src);
  return (
    <View
      class={`flex-row items-center gap-(--space-3) rounded-(--radius-lg) p-(--space-3) ${props.first ? 'bg-surface-container-highest' : 'bg-surface-container'}`}
      testID={`missing-${m.name}`}
    >
      <View class="h-10 w-10 items-center justify-center rounded-(--radius-full) bg-bad">
        <Icon name={ICON[m.kind]} size={20} tone="bad-foreground" />
      </View>
      <View class="flex-1 gap-(--space-1)">
        <Text class="truncate text-(length:--type-body-large) leading-(--type-body-large-line) font-medium text-foreground">{m.name}</Text>
        <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {tr('missing.used_in', { where: whereOf(m) })}
        </Text>
        <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {tr('missing.was_at', { path: m.path })}
        </Text>
      </View>
      <View class="flex-row flex-wrap items-center justify-end gap-(--space-2)">
        {m.from ? (
          <Button
            label={tr('missing.refetch')}
            icon="download"
            variant="text"
            size="sm"
            disabled={on()}
            onPress={() => void refetch(m)}
            testID={`missing-refetch-${m.name}`}
          />
        ) : null}
        <Button
          label={on() ? tr('missing.working') : tr('missing.relink')}
          accessibilityLabel={tr('missing.relink_one', { name: m.name })}
          icon="link"
          variant="tonal"
          size="sm"
          disabled={on()}
          onPress={() => void relink(m)}
          testID={`missing-relink-${m.name}`}
        />
      </View>
    </View>
  );
}

/** The list of missing files, the one it was opened for first. */
export function MissingDialog() {
  const list = () => {
    const at = shown();
    const all = missingFiles();
    return at ? [...all.filter((m) => m.src === at || m.path === at), ...all.filter((m) => m.src !== at && m.path !== at)] : all;
  };
  const intro = () => (missingFiles().length > 0 ? tr('missing.intro') : tr('missing.none'));
  return (
    <Dialog
      open={shown() !== null}
      onOpenChange={({ open }) => !open && shown.set(null)}
      accessibilityLabel={tr('missing.title')}
      style={dialogBox(600)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="missing-dialog"
    >
      <View class="flex-row items-center gap-(--space-3)">
        <View class="h-10 w-10 items-center justify-center rounded-(--radius-full) bg-bad">
          <Icon name="unlink" size={20} tone="bad-foreground" />
        </View>
        <Text class="flex-1 text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('missing.title')}</Text>
      </View>
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{intro()}</Text>
      <Scroll class="shrink" contentClass="gap-(--space-2) pb-(--space-2)" testID="missing-list">
        {list().map((m, k) => (
          <MissingRow m={m} first={k === 0 && !!shown() && (m.src === shown() || m.path === shown())} />
        ))}
      </Scroll>
      <View class="flex-row justify-end">
        <Button label={tr('missing.done')} onPress={() => shown.set(null)} testID="missing-close" />
      </View>
    </Dialog>
  );
}
