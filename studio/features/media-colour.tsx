import { t as tr } from 'nsh/i18n';
import { INTERPRETATIONS, interpretation } from '../../core/colour-interpretations.ts';
import { rpc, stillInProject } from '../api';
import { here, scopedComputed, scopedLinked } from '../scope';
import { media, mediaFile, reference, references, refresh, tell, tellError } from '../store';
import { Button } from '../ui/button';
import { menuOpener, RightMenu, type MenuEntries } from '../ui/menu';
import { errorWords } from './error-words';
import type { Imported } from './imports';

type Source = { path: string; id?: string; colour?: string };
const sources = scopedComputed(() => {
  const byPath = new Map<string, Source>();
  for (const r of references()) byPath.set(r.path, r);
  for (const m of media()) if (m.kind === 'image') byPath.set(m.path, m);
  return byPath;
});

export const mediaColour = (path: string) => interpretation(sources().get(path)?.colour ?? '');
const title = (colour: string | null) => interpretation(colour ?? '')?.name ?? tr('library.log_original');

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
  return [item(null, title(null)), { type: 'separator' }, ...INTERPRETATIONS.map((i) => item(i.id, `${i.maker} · ${i.name}`))];
}

export function notifyColour(got: Imported[]) {
  const applied = got.filter((f) => f.autoColour && f.colour);
  if (!applied.length) return;
  const first = applied[0]!;
  const presets = [...new Set(applied.map((f) => title(f.colour!)))].join(' · ');
  if (applied.length > 1) return tell(tr('library.log_batch', { n: applied.length, presets }));
  const current = stillInProject();
  tell(tr('library.log_auto', { name: first.name, preset: presets }), {
    label: tr('library.log_original'),
    run: () => {
      if (!current()) return;
      const file = sources().get(first.path);
      if (file && file.id === first.id && file.colour === first.colour) void change(file, null);
    },
  });
}

export const activeSource = () => sources().get(reference() || mediaFile());
export const showingOriginal = scopedLinked<boolean>(() => (reference(), mediaFile(), false));

export function ColourPicker() {
  const opener = menuOpener();
  const preset = () => mediaColour(reference() || mediaFile());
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
