// HTML is a presentation download, not a video job: it always carries one whole composition. The kind picker also offers
// 图片, one frame as a picture (export-frame.tsx).
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc, WEB } from '../api';
import { here, scoped } from '../scope';
import { exportPath } from '../file-url';
import { exportDestination } from './folder';
import { deliverExport } from './export-delivery';
import { Segmented } from '../ui/tabs';
import { Switch } from '../ui/switch';

export const exportKind = scoped<'video' | 'sound' | 'image' | 'deck'>('video');
export const deckBusy = scoped(false);
const trusted = scoped(false);

export function resetDeck() {
  exportKind.set('video');
  trusted.set(false);
}

export function ExportKind(props: { label: string }) {
  return (
    <View class="gap-(--space-2)">
      <Text class={props.label}>{tr('export.kind')}</Text>
      <Segmented
        value={exportKind()}
        onChange={(kind) => {
          exportKind.set(kind);
          trusted.set(false);
        }}
        items={[
          { value: 'video' as const, label: tr('export.kind_video') },
          { value: 'sound' as const, label: tr('export.kind_sound') },
          { value: 'image' as const, label: tr('export.kind_image') },
          // a presentation download is the web version's
          ...(WEB ? [{ value: 'deck' as const, label: tr('export.kind_deck') }] : []),
        ]}
        testID="export-kind"
      />
    </View>
  );
}

export function DeckOptions(props: { note: string }) {
  return (
    <View class="gap-(--space-2) rounded-(--radius) bg-surface-container p-(--space-4)">
      <Text class={props.note}>{tr('export.deck_note')}</Text>
      <View class="flex-row items-center gap-(--space-4)">
        <Text class={`flex-1 ${props.note}`}>{tr('export.deck_trusted')}</Text>
        <Switch checked={trusted()} onChange={trusted.set} label={tr('export.deck_trusted')} testID="export-deck-trusted" />
      </View>
    </View>
  );
}

export async function exportDeck(composition: string, file: string, theme: 'light' | 'dark', done: () => void, problem: (message: string) => void) {
  if (deckBusy()) return;
  deckBusy.set(true);
  problem('');
  const w = here();
  const name = file.toLowerCase().endsWith('.html') ? file : file + '.html';
  const allowComponents = trusted();
  try {
    const dest = await exportDestination();
    if (!dest) return;
    const out = dest.to ? exportPath(dest.to, name) : `out/${name}`;
    const r = await rpc('export_html', { composition, theme, out, allow_components: allowComponents }, w);
    await w.run(() => deliverExport(dest.to ? out : r.out));
    w.run(done);
  } catch (error) {
    w.run(() => problem(error instanceof Error ? error.message : String(error)));
  } finally {
    w.run(() => deckBusy.set(false));
  }
}
