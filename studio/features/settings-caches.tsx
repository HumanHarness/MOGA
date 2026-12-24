// Settings › General › Disk caches: what MOGA's caches hold on this computer's disk (ops/cache-sweep.ts), and emptying
// them: every project's, or the open one's. Nothing in them is a person's, but making it again takes time, so it asks
// first.
import { signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { info } from '../store';
import { afterYes } from '../ui/ask';
import { Button } from '../ui/button';
import { errorWords } from './error-words';

export function DiskCaches() {
  type Caches = Awaited<ReturnType<typeof read>>;
  const held = signal<Caches | null>(null);
  const freed = signal<number | null>(null);
  const busy = signal(false);
  const failed = signal('');
  const read = () => rpc('caches', {});
  void read().then(held.set, (e) => failed.set(errorWords(e)));
  const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);
  const here = () => held()?.projects.find((p) => p.dir === info()?.dir);
  const line = () => {
    if (failed()) return failed();
    if (busy()) return tr('settings.caches_emptying');
    const h = held();
    if (!h) return tr('settings.caches_reading');
    const now = tr('settings.caches_held', { bytes: size(h.bytes), most: size(h.most), projects: String(h.projects.length) });
    const gone = freed();
    return gone === null ? now : `${tr('settings.caches_freed', { freed: size(gone) })}${now}`;
  };
  const empty = (project?: string) =>
    afterYes(
      {
        title: tr(project ? 'settings.caches_ask_project' : 'settings.caches_ask_all'),
        body: tr('settings.caches_ask_body'),
        action: tr('settings.caches_empty'),
      },
      async () => {
        busy.set(true);
        failed.set('');
        try {
          const r = await rpc('empty_caches', project ? { project } : {});
          freed.set(r.freed);
          held.set(r);
        } catch (e) {
          failed.set(errorWords(e));
        } finally {
          busy.set(false);
        }
      },
    );
  return (
    <View class="gap-(--space-3)">
      <View class="flex-row flex-wrap gap-(--space-2)">
        <If when={here()?.bytes}>
          <Button
            label={tr('settings.caches_empty_project', { bytes: size(here()?.bytes ?? 0) })}
            variant="tonal"
            size="sm"
            disabled={busy()}
            onPress={empty(info()?.dir)}
            testID="settings-caches-project"
          />
        </If>
        <Button
          label={tr('settings.caches_empty_all')}
          variant="tonal"
          size="sm"
          disabled={busy() || !held()?.bytes}
          onPress={empty()}
          testID="settings-caches-all"
        />
      </View>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="settings-caches-held">
        {line()}
      </Text>
    </View>
  );
}
