import { t as tr } from 'nsh/i18n';
import { CONFIG_SPACE, configSpaceOf, INTERPRETATIONS, interpretation } from '../../core/colour-interpretations.ts';
import type { ProjectColour } from '../../core/project-colour.ts';
import { projectId, rpc, stillInProject } from '../api';
import { cleanup } from 'nsh';
import { here, perScope, scoped, scopedComputed, scopedLinked } from '../scope';
import { media, mediaFile, openTab, reference, references, refresh, tell, tellError } from '../store';
import { Button } from '../ui/button';
import { menuOpener, RightMenu, type MenuEntries } from '../ui/menu';
import { errorWords } from './error-words';
import type { Imported } from './imports';
import { openSide, PREVIEW } from '../panels';

type Source = { path: string; id?: string; colour?: string; detected?: string };
const sources = scopedComputed(() => {
  const byPath = new Map<string, Source>();
  for (const r of references()) byPath.set(r.path, r);
  for (const m of media()) if (m.kind === 'image') byPath.set(m.path, m);
  return byPath;
});

/** What a file is read as, by its id: a built-in interpretation (its curve and gamut's name), or a space of the
 * project's colour configuration (the space's name, `config`). */
export type ShownColour = { id: string; name: string; config: boolean };
const shown = (id: string | undefined): ShownColour | undefined => {
  const space = configSpaceOf(id);
  if (space !== undefined) return { id: id!, name: space, config: true };
  const i = interpretation(id ?? '');
  return i && { id: i.id, name: i.name, config: false };
};
export const mediaColour = (path: string) => shown(sources().get(path)?.colour);
const title = (colour: string | null) => shown(colour ?? undefined)?.name ?? tr('library.log_original');

type ConfigSpaces = { names: readonly string[]; targets: readonly string[] };
const NONE: ConfigSpaces = { names: [], targets: [] };
/** The spaces of the project's colour configuration a file can be read in (project_colour inputs), and those of them a
 * colour space transform can also end in (usable both ways), for the project they were read for; none on the built-in
 * path. */
const configInputs = scoped<({ project: string } & ConfigSpaces) | null>(null);
/** Keeps what project_colour answered (the project settings' 色彩管理 reads it, and every change of config answers it). */
export function heardProjectColour(c: ProjectColour) {
  const inputs = c.mode === 'config' && !c.problem ? (c.inputs ?? []) : [];
  configInputs.set({ project: projectId(), names: inputs.map((i) => i.name), targets: inputs.filter((i) => i.usable).map((i) => i.name) });
}
/** The config's input spaces: what a file, a layer's logPreset or its cstSource can name. */
export const inputSpaces = (): readonly string[] => configSpaces().names;
/** The config's spaces a layer's cstTarget can name. */
export const targetSpaces = (): readonly string[] => configSpaces().targets;
/** Asked for once per project the first time a menu lists them. */
function configSpaces(): ConfigSpaces {
  const had = configInputs();
  if (had?.project === projectId()) return had;
  const w = here(),
    current = stillInProject(w);
  // asked once: a project that cannot answer lists the built-in interpretations alone
  configInputs.set({ project: projectId(), ...NONE });
  void rpc('project_colour', {}, w).then(
    (c) => current() && w.run(() => heardProjectColour(c)),
    () => {},
  );
  return NONE;
}

async function change(file: Source, colour: string | null) {
  const w = here(),
    current = stillInProject(w);
  const before = file.colour ?? null;
  if (before === colour) return;
  try {
    await rpc('interpret_media', { media: file.id ? `media:${file.id}` : file.path, colour }, w);
    if (!current()) return;
    await w.run(refresh);
    if (current())
      w.run(() =>
        tell(title(colour), {
          label: before ? tr('library.log_restore') : tr('library.log_original'),
          run: () => {
            if (!current()) return;
            const now = sources().get(file.path);
            if (now && now.id === file.id && (now.colour ?? null) === colour) void change(now, before);
          },
        }),
      );
  } catch (e) {
    if (current()) w.run(() => tellError(errorWords(e), e));
  }
}

export function colourChoices(path: string): MenuEntries {
  const file = sources().get(path) ?? { path };
  const item = (id: string | null, label: string) => ({
    label,
    icon: 'palette' as const,
    checked: (file.colour ?? null) === id,
    testID: `log-${id ?? 'original'}`,
    onSelect: () => void change(file, id),
  });
  // a clip that looked like Log (hintLog) lists its camera maker's curves first; the one its metadata named says so
  const maker = hinted().get(path);
  const ordered = maker ? [...INTERPRETATIONS].sort((a, b) => Number(b.maker === maker) - Number(a.maker === maker)) : INTERPRETATIONS;
  const detected = (id: string) => (file.detected === id ? ` · ${tr('library.log_detected')}` : '');
  // the project's colour configuration's spaces first: what the project reads its other files in
  const config = inputSpaces().map((n) => item(CONFIG_SPACE + n, `${n} · ${tr('library.log_config')}`));
  // a file read in a space the config no longer lists still shows what it is read as
  const gone = file.colour && configSpaceOf(file.colour) !== undefined && !inputSpaces().includes(configSpaceOf(file.colour)!);
  return [
    item(null, title(null)),
    { type: 'separator' },
    ...config,
    gone && item(file.colour!, `${title(file.colour!)} · ${tr('library.log_config')}`),
    { type: 'separator' },
    ...ordered.map((i) => item(i.id, `${i.maker} · ${i.name}${detected(i.id)}`)),
  ];
}

/** Videos that looked like Log when they came in (colour_hint), by path: the maker their metadata names, or ''. */
const hinted = scoped<ReadonlyMap<string, string>>(new Map());
/** The preview header's curve picker shown in each window, for a hint's notice to open. */
const pickers = perScope(() => ({ open: null as (() => void) | null }));

/** After an import: names what metadata set (an automatic interpretation), then asks colour_hint about each video that
 * has none and offers to choose a curve for those that look like Log. A hint never sets one (colour.md section 5). */
export function notifyColour(got: Imported[]) {
  const applied = got.filter((f) => f.autoColour && f.colour);
  void hintLog(
    got.filter((f) => f.kind === 'video' && !f.colour),
    applied.length > 0,
  );
  if (!applied.length) return;
  const first = applied[0]!;
  const presets = [...new Set(applied.map((f) => title(f.colour!)))].join(' · ');
  if (applied.length > 1) return tell(tr('library.log_batch', { n: applied.length, presets }));
  const current = stillInProject();
  // read in the config's space that draws the camera its metadata named: say both
  const camera = first.detected && first.detected !== first.colour ? interpretation(first.detected) : undefined;
  const text = camera
    ? tr('library.log_auto_config', { name: first.name, camera: `${camera.maker} · ${camera.name}`, space: presets })
    : tr('library.log_auto', { name: first.name, preset: presets });
  tell(text, {
    label: tr('library.log_original'),
    run: () => {
      if (!current()) return;
      const file = sources().get(first.path);
      if (file && file.id === first.id && file.colour === first.colour) void change(file, null);
    },
  });
}

async function hintLog(videos: Imported[], told: boolean) {
  if (!videos.length) return;
  const w = here(),
    current = stillInProject(w);
  const suspects: { file: Imported; maker: string }[] = [];
  for (const file of videos)
    try {
      const h = await rpc('colour_hint', { media: file.id ? `media:${file.id}` : file.path }, w);
      if (h.looksLog && !h.colour) suspects.push({ file, maker: h.maker ?? '' });
    } catch {
      // a hint is optional: a file this side cannot read is simply not hinted about
    }
  if (!suspects.length || !current()) return;
  w.run(() => {
    const next = new Map(hinted());
    for (const s of suspects) next.set(s.file.path, s.maker);
    hinted.set(next);
  });
  // after the notice of what metadata set, not over it
  if (told) await new Promise((r) => setTimeout(r, 6000));
  if (!current()) return;
  const first = suspects[0]!;
  const text =
    suspects.length > 1
      ? tr('library.log_hint_batch', { n: suspects.length })
      : first.maker
        ? tr('library.log_hint_maker', { name: first.file.name, maker: first.maker })
        : tr('library.log_hint', { name: first.file.name });
  w.run(() =>
    tell(text, {
      label: tr('library.log_pick'),
      run: () => {
        if (!current()) return;
        // a video brought in is a reference (linked, or copied under media/), opened in the preview as one; the
        // header then shows its picker, which lists this file's curves
        openTab({ kind: 'reference', name: first.file.path });
        openSide(PREVIEW);
        pickers(w).open?.();
      },
    }),
  );
}

export const activeSource = () => sources().get(reference() || mediaFile());
export const showingOriginal = scopedLinked<boolean>(() => (reference(), mediaFile(), false));

export function ColourPicker() {
  const opener = menuOpener();
  const preset = () => mediaColour(reference() || mediaFile());
  // a Log hint's notice opens it (hintLog)
  const own = pickers();
  const open = () => opener.hold();
  own.open = open;
  cleanup(() => {
    if (own.open === open) own.open = null;
  });
  return (
    <RightMenu opener={opener} items={() => colourChoices(reference() || mediaFile())}>
      <Button
        size="sm"
        variant={preset() ? 'tonal' : 'outlined'}
        icon="palette"
        label={preset()?.name.split(' / ')[0] ?? tr('library.log_menu')}
        accessibilityLabel={tr('library.log_menu') + ' · ' + title(preset()?.id ?? null)}
        testID="colour-picker"
        onPress={() => opener.hold()}
      />
    </RightMenu>
  );
}
