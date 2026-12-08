// Cloud renders (docs/decisions/hub.md#cloud-renders): videos a render wrote, kept in one's cloud space to download from
// any computer. The Home's 云端成品 lists them (one's own space), each with who sent it (a person, or an agent rendering
// on any computer), its size and when, a download (a link the Hub signs for a day, opened in the browser, so a large
// video downloads as any file does) and a delete, which gives its room back. The exports panel sends a video here with
// its 上传到云端 (export.tsx): every surface runs the same operations (cloud_render, cloud_renders, cloud_render_link,
// cloud_render_delete) an agent runs over MCP or the CLI.
import { openUrl, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import { tell } from '../store';
import { Chip } from '../ui/chip';
import { IconButton } from '../ui/button';
import { ListCard, ListRow } from '../ui/list';
import { RowSkeleton } from '../ui/skeleton';
import { Empty } from '../ui/surface';
import { afterYes } from '../ui/ask';
import { account } from './account';
import { size } from './imports';

export type CloudRender = {
  id: string;
  name: string;
  size: number;
  type: string;
  project: string | null;
  composition: string | null;
  by: 'person' | 'agent';
  state: 'uploading' | 'ready';
  created: string;
};
type List = { renders: CloudRender[]; used: number; quota: number | null };

/** One's own cloud renders as the Hub last listed them: null until they came (or when signed out). */
export const cloudRenders = signal<List | null>(null);
export const rendersPending = signal(false);

/** Asks the Hub again for one's own cloud renders (none when signed out). */
export async function loadRenders() {
  if (!account()) return cloudRenders.set(null);
  rendersPending.set(true);
  try {
    cloudRenders.set(await op<List>('cloud_renders'));
  } catch {
    cloudRenders.set(cloudRenders() ?? { renders: [], used: 0, quota: null });
  } finally {
    rendersPending.set(false);
  }
}

/** How many are ready to download: the sidebar's count. */
export const readyCount = () => (cloudRenders()?.renders ?? []).filter((r) => r.state === 'ready').length;

/** Sends a file a render wrote to one's cloud space; the list is asked for again once it is there. */
export async function sendRender(file: string, composition?: string) {
  const r = await op<CloudRender & { url: string }>('cloud_render', {
    file,
    ...(composition ? { composition } : {}),
  });
  void loadRenders();
  return r;
}

async function downloadRender(r: CloudRender) {
  try {
    const { url } = await op<{ url: string }>('cloud_render_link', {
      id: r.id,
    });
    await openUrl(url);
  } catch (e) {
    tell((e as Error).message);
  }
}

async function deleteRender(r: CloudRender) {
  try {
    await op('cloud_render_delete', { id: r.id });
    cloudRenders.set(
      cloudRenders()
        ? {
            ...cloudRenders()!,
            renders: cloudRenders()!.renders.filter((x) => x.id !== r.id),
          }
        : null,
    );
    tell(tr('renders.deleted', { name: r.name }));
  } finally {
    void loadRenders();
  }
}

const bytes = (n: number) => (n < 1024 ? '1 KB' : size(n));
const when = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** The list itself: each cloud render with its download and delete. */
export function RenderList() {
  const list = () => cloudRenders()?.renders ?? [];
  return (
    <View class="gap-(--space-3)" testID="home-renders-list">
      {rendersPending() && !cloudRenders() ? (
        <View testID="home-renders-loading">
          <RowSkeleton />
          <RowSkeleton />
        </View>
      ) : !list().length ? (
        <Empty icon="film" title={tr('renders.empty')} body={tr('renders.empty_body')} />
      ) : (
        <ListCard>
          {list().map((r, k, all) => (
            <ListRow
              index={k}
              count={all.length}
              icon="film"
              headline={r.name}
              supporting={[bytes(r.size), when(r.created), r.composition ?? ''].filter(Boolean).join(' · ')}
              dim={r.state !== 'ready'}
              chips={
                <View class="flex-row flex-wrap gap-(--space-2)">
                  <Chip
                    label={r.by === 'agent' ? tr('renders.by_agent') : tr('renders.by_person')}
                    icon={r.by === 'agent' ? 'bot' : 'user'}
                    testID={`home-render-by-${r.id}`}
                  />
                  {r.state !== 'ready' ? <Chip label={tr('renders.uploading')} icon="cloud-upload" testID={`home-render-state-${r.id}`} /> : null}
                </View>
              }
              trailing={
                <View class="flex-row gap-(--space-1)">
                  <IconButton
                    icon="download"
                    label={tr('renders.download')}
                    size="sm"
                    disabled={r.state !== 'ready'}
                    onPress={() => void downloadRender(r)}
                    testID={`home-render-download-${r.id}`}
                  />
                  <IconButton
                    icon="trash"
                    label={tr('renders.delete')}
                    size="sm"
                    onPress={afterYes(
                      {
                        title: tr('renders.delete_title', { name: r.name }),
                        body: tr('renders.delete_body'),
                        action: tr('renders.delete'),
                      },
                      () => deleteRender(r),
                    )}
                    testID={`home-render-delete-${r.id}`}
                  />
                </View>
              }
              testID={`home-render-${r.id}`}
            />
          ))}
        </ListCard>
      )}
      <Text class="px-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('renders.footer')}</Text>
    </View>
  );
}
