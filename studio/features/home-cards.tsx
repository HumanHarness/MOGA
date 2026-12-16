// The Home's projects as cards, the way a design tool's file browser shows its files: the project's cover (a still of
// its main composition in the theme on screen: project_cover, kept in out/cover/), its name, where it is and when it
// was last opened; the AI at work in it, or done since it was last opened, as a badge on the cover. A cloud project not
// on this computer is a card too: a press brings it here (cloud_open). A right click (a finger held) opens its menu
// (launch-menus.ts), where 移动到 moves it to another folder.
import { computed, signal, Text, View, type JSX, type Signal } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Icon } from '../ui/icon';
import { Picture } from '../ui/surface';
import { LinearProgress } from '../ui/progress';
import { menuOpener, RightMenu } from '../ui/menu';
import { rpcIn, server, type ProjectEntry } from '../api';
import { later } from '../background';
import { note } from '../log';
import { outPath } from '../file-url';
import { info, mode } from '../store';
import { here } from '../scope';
import { account } from './account';
import { bytes, mine } from './cloud';
import { openCloud } from './cloud-link';
import { cloudJob, fraction, openFromHub, status } from './imports';
import { myOrgs } from './org-data';
import { cloudMenu, launchNote, projectMenu } from './launch-menus';
import { doneIds, enter, fetchingCloud, reload, reloadCloud, workingIds } from './home-data';
import { indexed, folderName } from './home-nav';
import { fit } from './card-list';
import type { Row } from './recent-groups';
import { isSample } from './sample';

/** The narrowest a card may be. */
export const CARD_MIN = 216;
/** The cover's corners and the card's: the card's are the cover's plus the card's padding (--space-2, 4): --radius-lg. */
const COVER_RADIUS = 12;

/** When it was last opened, in words. */
export const ago = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(s)) return '';
  if (s < 60) return tr('time.just_now');
  if (s < 3600) return tr('time.minutes_ago', { n: Math.floor(s / 60) });
  if (s < 86400) return tr('time.hours_ago', { n: Math.floor(s / 3600) });
  return tr('time.days_ago', { n: Math.floor(s / 86400) });
};

/** Covers made since the list was read (a project left for the Home): its files, and when, so the picture is asked
 * for again rather than taken from the cache. */
type FreshCover = { cover: NonNullable<ProjectEntry['cover']>; at: number };
const fresh = new Map<string, Signal<FreshCover | undefined>>();
function freshFor(id: string) {
  let picture = fresh.get(id);
  if (!picture) {
    picture = signal<FreshCover | undefined>(undefined);
    fresh.set(id, picture);
  }
  return picture;
}
export const freshCover = (id: string, cover: NonNullable<ProjectEntry['cover']>) => freshFor(id).set({ cover, at: Date.now() });

/** The projects whose missing cover was asked for in this run: each once. */
const asked = new Set<string>();
/** A project on this computer with compositions and no cover (never made: a project only ever closed, never left for
 * the Home, or converted elsewhere): made in the background, one piece at a time while the Studio is quiet
 * (studio/background.ts), and shown in place. */
function coverLater(p: Pick<ProjectEntry, 'id' | 'cover' | 'compositions' | 'missing'>) {
  if (p.cover || p.missing || !p.compositions || asked.has(p.id)) return;
  asked.add(p.id);
  later({
    run: () =>
      rpcIn(p.id, 'project_cover', {}).then(
        (r) => freshCover(p.id, r.cover),
        (e) => note('warn', 'studio.cover', { msg: (e as Error).message, data: { project: p.id } }),
      ),
  });
}

/** The project's cover in the theme on screen (the other theme's when it has only that one), from the server. */
/** A cloud project's picture on the Hub (sent with its saves: ops/cloud.ts sendCover): a folder in the cloud that has
 * no cover of its own yet shows the one another computer sent. */
const cloudCover = (id: string | undefined) => (id ? ((mine()?.projects ?? []).find((c) => c.id === id)?.cover ?? '') : '');

export function coverUrl(p: Pick<ProjectEntry, 'id' | 'cover'>): string {
  const f = freshFor(p.id)();
  const c = f?.cover ?? p.cover;
  const file = c?.[mode()] ?? c?.light ?? c?.dark;
  return file ? `${server()}/p/${p.id}/${outPath(file)}${f ? `?v=${f.at}` : ''}` : '';
}

/** Where a project is, in a few words: its indexed folder's name, or the folder it is in. */
const placeOf = (p: ProjectEntry) => (p.folder ? folderName(p.folder) : folderName(p.dir.replace(/[\\/][^\\/]+[\\/]?$/, '')));

/** A card's cover box: the picture, or the kind's mark on a quiet fill, with what is on top of it. */
function CoverBox(props: { src: string; icon: 'clapperboard' | 'folder' | 'cloud'; children?: JSX.Element; testID?: string }) {
  const src = computed(() => props.src);
  return (
    <View class="items-center justify-center overflow-hidden bg-surface-container-high" style={{ aspectRatio: 16 / 9, borderRadius: COVER_RADIUS }}>
      {src() ? (
        <Picture src={src()} class="absolute inset-0 h-full w-full object-cover" testID={props.testID} />
      ) : (
        <Icon name={props.icon} size={24} tone="muted-foreground" />
      )}
      {props.children}
    </View>
  );
}

/** A badge on a cover's top left corner: the AI at work (the ink's colour, its dot) or done (green). */
function Badge(props: { done: boolean; testID: string }) {
  return (
    <View
      class={`absolute left-(--space-2) top-(--space-2) flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-3) py-(--space-1) ${props.done ? 'bg-good' : 'bg-primary'}`}
      testID={props.testID}
    >
      {props.done ? <Icon name="check" size={12} tone="good-foreground" /> : <View class="h-1.5 w-1.5 rounded-(--radius-full) bg-primary-foreground" />}
      <Text
        class={`text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${props.done ? 'text-good-foreground' : 'text-primary-foreground'}`}
      >
        {tr(props.done ? 'launcher.done' : 'launcher.working')}
      </Text>
    </View>
  );
}

/** A project's card: one on this computer, or one of the person's cloud projects that is not. */
type LocalProject = Extract<Row<ProjectEntry>, { remote?: undefined }>;
export function ProjectCard(props: { p: Row<ProjectEntry>; width: number }) {
  if (props.p.remote) return <CloudCard p={props.p} width={props.width} />;
  return <LocalCard p={props.p} width={props.width} />;
}

function LocalCard(props: { p: LocalProject; width: number }) {
  const p = () => props.p;
  coverLater(props.p);
  const busy = () => workingIds().includes(p().id);
  const done = () => !busy() && doneIds().includes(p().id);
  const open = () => info()?.id === p().id;
  const opener = menuOpener();
  const where = () => (p().missing ? tr('launcher.missing', { dir: p().dir }) : `${placeOf(p())} · ${open() ? tr('launcher.last_opened') : ago(p().openedAt)}`);
  return (
    <RightMenu items={() => projectMenu(p(), { enter, reload, cloud: p().cloud })} opener={opener} testID={`launch-project-menu-${p().id}`}>
      <Press
        onPress={() => !p().missing && void enter(p().id)}
        disabled={p().missing}
        class="rounded-(--radius-lg) p-(--space-2) hover:bg-surface-container-high"
        style={{ width: props.width }}
        accessibilityLabel={
          busy() || done()
            ? `${tr('launcher.open_project', { name: p().name })}，${tr(busy() ? 'launcher.working' : 'launcher.done')}`
            : tr('launcher.open_project', { name: p().name })
        }
        testID={`launch-project-${p().id}`}
      >
        <View onLongPress={opener.hold} class={`gap-(--space-2) ${p().missing ? 'opacity-60' : ''}`} testID="launch-project-hold">
          <CoverBox src={coverUrl(p()) || cloudCover(p().cloud)} icon={isSample(p().name) ? 'clapperboard' : 'folder'}>
            {busy() || done() ? <Badge done={done()} testID={`launch-${busy() ? 'working' : 'done'}-${p().id}`} /> : null}
          </CoverBox>
          <View class="gap-(--space-0) px-(--space-1)">
            <View class="flex-row items-center gap-(--space-2)">
              <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground line-clamp-1">{p().name}</Text>
              {/* saved to the cloud too: it opens on another computer, or from its link */}
              {p().cloud ? (
                <View accessibilityLabel={tr('launcher.in_cloud')} testID={`launch-cloud-mark-${p().id}`}>
                  <Icon name="cloud" size={14} tone="muted-foreground" />
                </View>
              ) : null}
            </View>
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1">{where()}</Text>
          </View>
        </View>
      </Press>
    </RightMenu>
  );
}

/** A cloud project not on this computer: a press brings it here (cloud_open) and goes in; its menu is the cloud
 * project's (its link, another space). */
function CloudCard(props: { p: Extract<Row<ProjectEntry>, { remote: object }>; width: number }) {
  const c = () => props.p.remote;
  const opener = menuOpener();
  const open = async () => {
    if (fetchingCloud()) return;
    const w = here();
    fetchingCloud.set(c().id);
    try {
      // a job of the import module, as a Hub package's download: its bar follows the server's download of the whole
      // project (cloud:<id>), its bytes against the size the cloud lists
      const e = await openFromHub({ id: c().id, title: c().name, size: c().latestSize }, () => openCloud(c().id, w));
      await w.run(() => enter(e.id));
    } catch (e) {
      if (!(e as { cancelled?: boolean }).cancelled) w.run(() => launchNote.set({ text: (e as Error).message, error: true }));
    } finally {
      fetchingCloud.set('');
    }
  };
  const org = () => (c().space ? myOrgs()?.find((g) => g.id === c().space)?.name : undefined);
  return (
    <RightMenu
      items={() => cloudMenu(c(), () => void open(), reloadCloud, account() ? { me: account()!.id, orgs: myOrgs() ?? [] } : undefined)}
      opener={opener}
      testID={`launch-cloud-menu-${c().id}`}
    >
      <Press
        onPress={() => void open()}
        disabled={!!fetchingCloud()}
        class="rounded-(--radius-lg) p-(--space-2) hover:bg-surface-container-high"
        style={{ width: props.width }}
        accessibilityLabel={tr('launcher.open_cloud_project', { name: c().name })}
        testID={`launch-cloud-${c().id}`}
      >
        <View onLongPress={opener.hold} class="gap-(--space-2)">
          <CoverBox src={c().cover ?? ''} icon="cloud" testID="launch-cloud-cover">
            {fetchingCloud() === c().id ? (
              <View class="absolute bottom-(--space-3) left-(--space-3) right-(--space-3)" testID={`launch-cloud-opening-${c().id}`}>
                <LinearProgress value={() => (cloudJob(c().id) ? fraction(cloudJob(c().id)!) : null)} testID={`launch-cloud-bar-${c().id}`} />
              </View>
            ) : null}
          </CoverBox>
          <View class="gap-(--space-0) px-(--space-1)">
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground line-clamp-1">{c().name}</Text>
            {/* while it comes: how far, in bytes (the import module's words, as a package's bar says them) */}
            <Text
              class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1"
              testID={`launch-cloud-detail-${c().id}`}
            >
              {fetchingCloud() === c().id && cloudJob(c().id)
                ? status(cloudJob(c().id)!)
                : [org() ?? tr('launcher.cloud_only'), bytes(c().latestSize), ago(c().updated)].join(' · ')}
            </Text>
          </View>
        </View>
      </Press>
    </RightMenu>
  );
}

/** Cards in rows, as many across as fit (each at least CARD_MIN wide); `max` rows at most. */
export function CardGrid(props: { projects: Row<ProjectEntry>[]; rows?: number; testID?: string }) {
  const width = signal(0);
  const at = computed(() => fit(width(), CARD_MIN));
  const shown = () => (props.rows ? props.projects.slice(0, at().cols * props.rows) : props.projects);
  return (
    <View class="flex-row flex-wrap gap-(--space-3)" onLayout={(e) => width.set(e.bounds.size.width)} testID={props.testID}>
      <If when={width()}>
        <Each of={shown()} key={(p: Row<ProjectEntry>) => p.id}>
          {(p: () => Row<ProjectEntry>) => <ProjectCard p={p()} width={at().w} />}
        </Each>
      </If>
    </View>
  );
}

/** The indexed folders, each with how many projects are in it, as the sidebar and 移动到 list them. */
export const foldersWith = (all: ProjectEntry[]) => indexed().map((dir) => ({ dir, n: all.filter((p) => p.folder === dir).length }));
