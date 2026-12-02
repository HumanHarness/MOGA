// The library's 在线 section: MOGA Hub's component packages, searched with the library's own field. A card shows the
// package in the theme on screen, and its 导入 copies it into this project (hub_import), where it is a component like
// any other. Offline, the section says so and nothing else changes: the project never reads the Hub to work.
import { computed, Image, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { Empty } from '../ui/surface';
import { Icon } from '../ui/icon';
import { concentric } from '../ui/shape';
import { op } from '../api';
import { mode, refresh, tell } from '../store';
import { bind, here, scoped, scopeEffect } from '../scope';

export type HubCard = {
  name: string;
  tag: string;
  title: string;
  description: string;
  version: string;
  imports: number;
  previews: Record<string, string>;
  imported?: { tag: string; version: string };
};

const found = scoped<HubCard[] | null>(null);
const failed = scoped('');
const importing = scoped('');

/** Asks the Hub for what matches the library's search words. */
export async function searchOnline(q: string) {
  const w = here();
  try {
    const r = await op<{ packages: HubCard[] }>('hub_search', { query: q.trim(), limit: 60 });
    w.run(() => {
      failed.set('');
      found.set(r.packages);
    });
  } catch (e) {
    w.run(() => {
      found.set([]);
      failed.set((e as Error).message);
    });
  }
}

async function importCard(c: HubCard, q: string) {
  const w = here();
  importing.set(c.name);
  try {
    await op('hub_import', { name: c.name });
    await w.run(refresh);
    w.run(() => tell(tr('library.online.imported_now', { title: c.title })));
    await searchOnline(q);
  } catch (e) {
    w.run(() => tell((e as Error).message));
  } finally {
    w.run(() => importing.set(''));
  }
}

const CARD_PAD = 'space-3';
const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);
const CARD_MIN = 168;

function OnlineCard(props: { c: HubCard; width: number; q: () => string }) {
  const c = props.c;
  const picture = computed(() => c.previews[mode()] ?? c.previews.light ?? '');
  const newer = () => !!c.imported && c.imported.version !== c.version;
  return (
    <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high p-(--space-3)" style={{ width: props.width }} testID={`online-${c.name}`}>
      <View class="items-center justify-center overflow-hidden bg-surface-container-lowest" style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}>
        {picture() ? (
          <Image src={picture()} class="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <Icon name="component" size={24} tone="muted-foreground" />
        )}
      </View>
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name="component" size={16} tone="primary" />
        <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{c.title}</Text>
      </View>
      <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{`${c.name} · ${c.version}`}</Text>
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        {c.imported && !newer() ? (
          <Chip label={tr('library.online.imported', { version: c.imported.version })} icon="check" testID={`online-imported-${c.name}`} />
        ) : (
          <Button
            label={importing() === c.name ? tr('library.importing') : newer() ? tr('library.online.update', { version: c.version }) : tr('library.import')}
            icon={newer() ? 'refresh-cw' : 'download'}
            variant="tonal"
            size="sm"
            disabled={!!importing()}
            onPress={() => void importCard(c, props.q())}
            testID={`online-import-${c.name}`}
          />
        )}
      </View>
    </View>
  );
}

/** The 在线 section, searching with the library's field (q). */
export function OnlinePane(props: { q: () => string }) {
  scopeEffect(() => {
    void searchOnline(props.q());
  });
  const width = signal(0);
  const GAP = 8;
  const cols = () => Math.max(1, Math.floor((width() + GAP) / (CARD_MIN + GAP)));
  const w = () => Math.floor((width() - GAP * (cols() - 1)) / cols()) - 1;
  return (
    <View class="gap-(--space-2)" testID="online">
      {failed() ? (
        <View class="items-center gap-(--space-2)">
          <Empty icon="globe" title={tr('library.online.offline_title')} body={tr('library.online.offline_body')} />
          <Button
            label={tr('library.online.retry')}
            icon="refresh-cw"
            variant="tonal"
            size="sm"
            onPress={() => void searchOnline(props.q())}
            testID="online-retry"
          />
        </View>
      ) : found() && !found()!.length ? (
        <Empty icon="globe" title={tr('library.online.empty_title')} body={tr('library.online.empty_body')} />
      ) : (
        <View class="flex-row flex-wrap gap-(--space-3)" onLayout={bind((e) => width.set(e.bounds.size.width))} testID="online-grid">
          {width() ? (found() ?? []).map((c) => <OnlineCard c={c} width={w()} q={props.q} />) : null}
        </View>
      )}
    </View>
  );
}
