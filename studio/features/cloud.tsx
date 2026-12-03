// Whole projects on MOGA Hub, in the Studio (ops/cloud.ts): the control bar's 工程 menu packs the project, copies it
// to a project folder or makes it public (a dialog: title, description, license, the person's word that they may share
// its media, whether its conversations go along, a cover; hub_publish_project). The start screen shows the person's cloud projects (cloud_projects: open
// the one on this computer, or download it) and public projects to explore (hub_projects, MOGA's own first), each
// opened as a copy of one's own (cloud_open). Offline, or with nothing to show, those sections are not there.
import { computed, Image, signal, Text, View, type JSX } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip, ChipGroup } from '../ui/chip';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { Picker } from '../ui/select';
import { Switch } from '../ui/switch';
import { LinearProgress } from '../ui/progress';
import { cloudJob, fraction, openFromHub, status, stopJob } from './imports';
import { dialogBox } from '../ui/dialog';
import { concentric } from '../ui/shape';
import { op, type ProjectEntry } from '../api';
import { info, tell, tellError } from '../store';
import { here } from '../scope';
import { account, Avatar, CoverPicker, loadAccount, requireSignIn, type ChosenCover } from './account';
import { exportProject, packProject } from './projects';

type License = 'CC-BY-4.0' | 'CC-BY-NC-4.0' | 'CC0-1.0' | 'view-only';
export type ProjectCard = {
  id: string;
  name: string;
  title: string;
  description: string;
  tags: string[];
  license: License | null;
  size: number;
  files: number;
  opens: number;
  /** Opens in the last 7 days, on the hot and rising rankings. */
  recent?: number;
  publisher?: { name: string; avatar?: string; official?: boolean };
  official?: boolean;
  cover?: string;
};
type OwnCard = ProjectCard & { public: boolean; latest: string | null; latestSize: number; updated: string; dir?: string };

/** 840 KB, 1.4 MB, 2.1 GB */
export const bytes = (n: number) =>
  n < 1048576
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : n < 1024 ** 3
      ? `${(n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0)} MB`
      : `${(n / 1024 ** 3).toFixed(1)} GB`;

/** requireSignIn, after asking MOGA who is signed in when this run has not asked yet (the library never does). */
const signedIn = (next: () => void) => (account() === undefined ? void loadAccount().then(() => requireSignIn(next)) : requireSignIn(next));

// ---- publishing

const publishing = signal(false);
const title = signal('');
const description = signal('');
const license = signal<License>('CC-BY-4.0');
const rights = signal(false);
const chats = signal(false);
const cover = signal<ChosenCover | null>(null);
const busy = signal(false);
const problem = signal('');

/** The control bar's 工程 menu: what is done with the whole project, apart from what the library exports of its items.
 * A .moga file, a copy in a project folder, or a public project on the Marketplace. */
export function ProjectMenu() {
  return (
    <Picker
      lead="folder-cog"
      label={tr('cloud.project_menu')}
      placeholder={tr('cloud.project_menu')}
      value={null}
      align="end"
      items={[
        { value: 'pack', title: tr('cloud.project_pack'), icon: 'box' },
        { value: 'folder', title: tr('cloud.project_copy'), icon: 'folder-input' },
        { value: 'public', title: tr('cloud.publish'), icon: 'globe' },
      ]}
      onChange={(v) => (v === 'pack' ? void packProject() : v === 'folder' ? void exportProject() : startPublishProject())}
      wide
      testID="project-menu"
    />
  );
}

/** From the 工程 menu: the dialog that makes this project public. */
export function startPublishProject() {
  signedIn(() => {
    title.set(info()?.name ?? '');
    description.set('');
    rights.set(false);
    chats.set(false);
    cover.set(null);
    problem.set('');
    publishing.set(true);
  });
}

async function publish() {
  busy.set(true);
  problem.set('');
  try {
    const r = await op<{ title: string }>('hub_publish_project', {
      title: title().trim(),
      description: description().trim(),
      license: license(),
      rights: rights(),
      chats: chats(),
      ...(cover() ? { cover_data: cover()!.data } : {}),
    });
    publishing.set(false);
    tell(tr('cloud.published', { title: r.title }));
  } catch (e) {
    problem.set((e as Error).message);
  } finally {
    busy.set(false);
  }
}

const LICENSES: { value: License; key: 'cloud.license_cc_by' | 'cloud.license_cc_by_nc' | 'cloud.license_cc0' | 'cloud.license_view_only' }[] = [
  { value: 'CC-BY-4.0', key: 'cloud.license_cc_by' },
  { value: 'CC-BY-NC-4.0', key: 'cloud.license_cc_by_nc' },
  { value: 'CC0-1.0', key: 'cloud.license_cc0' },
  { value: 'view-only', key: 'cloud.license_view_only' },
];

function Field(props: { label: string; children: JSX.Element }) {
  return (
    <View class="gap-(--space-1)">
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{props.label}</Text>
      {props.children}
    </View>
  );
}

/** A switch with its words beside it. */
function Toggle(props: { on: boolean; set: (on: boolean) => void; label: string; testID: string }) {
  return (
    <View class="flex-row items-center gap-(--space-4)">
      <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{props.label}</Text>
      <Switch checked={props.on} onChange={props.set} label={props.label} testID={props.testID} />
    </View>
  );
}

export function PublishProjectDialog() {
  return (
    <Dialog
      open={publishing()}
      onOpenChange={({ open }) => !open && publishing.set(false)}
      accessibilityLabel={tr('cloud.publish_title')}
      style={dialogBox(520)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="publish-project-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('cloud.publish_title')}</Text>
      <View class="flex-row items-center gap-(--space-2)">
        <Avatar user={account()} size={24} />
        <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('cloud.publish_body')}</Text>
      </View>
      <TextField value={title()} onChange={title.set} label={tr('cloud.title')} placeholder={info()?.name ?? ''} testID="publish-project-title" />
      <TextField
        value={description()}
        onChange={description.set}
        label={tr('cloud.description')}
        placeholder={tr('cloud.description_hint')}
        multiline
        testID="publish-project-description"
      />
      <Field label={tr('cloud.license')}>
        <Picker
          outlined
          grow
          label={tr('cloud.license')}
          value={license()}
          items={LICENSES.map((l) => ({ value: l.value, title: tr(l.key) }))}
          onChange={(v) => license.set(v as License)}
          testID="publish-project-license"
        />
      </Field>
      <Field label={tr('cloud.cover')}>
        <CoverPicker chosen={cover()} auto={tr('cloud.cover_auto')} onChoose={cover.set} testID="publish-project-cover" />
      </Field>
      <Toggle on={chats()} set={chats.set} label={tr('cloud.chats')} testID="publish-project-chats" />
      <Toggle on={rights()} set={rights.set} label={tr('cloud.rights')} testID="publish-project-rights" />
      {problem() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text> : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => publishing.set(false)} />
        <Button
          label={busy() ? tr('cloud.publishing') : tr('cloud.publish_go')}
          icon="globe"
          disabled={busy() || !rights() || !title().trim()}
          onPress={() => void publish()}
          testID="publish-project-go"
        />
      </View>
    </Dialog>
  );
}

// ---- on the start screen

const PAD = 'space-3';
const PICTURE_RADIUS = concentric('radius-lg', PAD);
const opening = signal('');

/** The card's picture: the chosen cover, or the title on a tinted ground. */
function Cover(props: { c: ProjectCard }) {
  return (
    <View
      class="items-center justify-center overflow-hidden bg-secondary-container px-(--space-4)"
      style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
    >
      {props.c.cover ? (
        <Image src={props.c.cover} class="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <Text class="text-center text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-on-secondary-container line-clamp-2">
          {props.c.title}
        </Text>
      )}
    </View>
  );
}

function PublicCard(props: { c: ProjectCard; onOpen: (c: ProjectCard) => void }) {
  const c = props.c;
  return (
    <View class="min-w-0 grow basis-56 gap-(--space-2) rounded-(--radius-lg) bg-surface-container p-(--space-3)" testID={`explore-${c.id}`}>
      <Cover c={c} />
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{c.title}</Text>
        {c.official ? <Chip label={tr('cloud.official')} icon="badge-check" testID={`explore-official-${c.id}`} /> : null}
      </View>
      <View class="flex-row items-center gap-(--space-2)">
        <Avatar user={c.publisher ?? { name: '?' }} size={16} />
        <Text class="flex-1 truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {[c.publisher?.name ?? '', bytes(c.size), ...(c.recent ? [tr('cloud.week_opens', { n: c.recent })] : [])].join(' · ')}
        </Text>
      </View>
      {opening() === c.id ? (
        // the import module's line for its download: how far the whole project has got, and stop; at the card's foot
        <View class="mt-auto gap-(--space-1)">
          <LinearProgress value={() => (cloudJob(c.id) ? fraction(cloudJob(c.id)!) : null)} testID={`explore-progress-${c.id}`} />
          <View class="flex-row items-center gap-(--space-2)">
            <Text
              class="flex-1 truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
              testID={`explore-status-${c.id}`}
            >
              {cloudJob(c.id) ? status(cloudJob(c.id)!) : tr('cloud.opening', { size: bytes(c.size) })}
            </Text>
            <IconButton
              icon="x"
              label={tr('imports.stop', { name: c.title })}
              size="sm"
              disabled={!cloudJob(c.id)}
              onPress={() => stopJob(cloudJob(c.id)!.id)}
              testID={`explore-stop-${c.id}`}
            />
          </View>
        </View>
      ) : (
        // at the card's foot, on its right: the buttons of a row of cards line up whatever their titles hold
        <View class="mt-auto flex-row justify-end">
          <Button
            label={tr('cloud.open_copy')}
            icon="download"
            variant="tonal"
            size="sm"
            disabled={!!opening()}
            onPress={() => props.onOpen(c)}
            testID={`explore-open-${c.id}`}
          />
        </View>
      )}
    </View>
  );
}

function Shelf(props: { title: string; body: string; testID: string; tools?: JSX.Element; children: JSX.Element }) {
  return (
    <View class="gap-(--space-2)" testID={props.testID}>
      <View class="gap-(--space-1) px-(--space-1)">
        <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{props.title}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.body}</Text>
      </View>
      {props.tools}
      {props.children}
    </View>
  );
}

/** How 发现项目 is filtered: picks (MOGA's own, then the most opened), or one of the Hub's rankings (hub_projects sort),
 * as the marketplace ranks packages. */
const DISCOVER = [
  { id: 'picks', icon: 'badge-check' },
  { id: 'hot', icon: 'flame' },
  { id: 'rising', icon: 'trending-up' },
  { id: 'updated', icon: 'clock' },
  { id: 'opens', icon: 'download' },
] as const;
type Discover = (typeof DISCOVER)[number]['id'];
const discover = signal<Discover>('picks');
const explore = signal<ProjectCard[]>([]);
/** The Hub answered with something to show: the shelf, its filters with it, is there (offline, it is not). */
const hubHas = signal(false);
const mine = signal<{ projects: OwnCard[]; used: number; quota: number | null } | null>(null);
let asked = 0;

function loadExplore(by: Discover) {
  const ask = ++asked;
  const list = (input: Record<string, unknown>) => op<{ projects: ProjectCard[] }>('hub_projects', input).then((r) => r.projects);
  const got =
    by === 'picks'
      ? Promise.all([list({ official: true, limit: 6 }), list({ sort: 'opens', limit: 16 }).catch(() => [])]).then(([a, b]) =>
          [...a, ...b.filter((p) => !a.some((x) => x.id === p.id))].slice(0, 8),
        )
      : list({ sort: by, limit: 8 });
  void got.then(
    (projects) => {
      if (ask !== asked) return;
      explore.set(projects);
      if (projects.length) hubHas.set(true);
    },
    () => ask === asked && explore.set([]),
  );
}

/** Asks the Hub again (the start screen does, each time it shows). */
export function loadShelves() {
  loadExplore(discover());
  if (account()) void op<{ projects: OwnCard[]; used: number; quota: number | null }>('cloud_projects').then(mine.set, () => mine.set(null));
  else mine.set(null);
}

/** The person's cloud projects, then public projects to explore; enter goes into a project once it is here. only shows
 * one of the two: the start screen puts the person's own beside the projects opened lately, and the Hub's below. */
export function ProjectShelves(props: { enter: (id: string) => unknown; only?: 'mine' | 'explore' }) {
  const open = async (id: string, c?: ProjectCard) => {
    const w = here();
    opening.set(id);
    try {
      // a public project downloads as a job of the import module, its bar following the whole project's files
      const p = c
        ? await openFromHub({ id, title: c.title, size: c.size }, () => op<ProjectEntry>('cloud_open', { id }))
        : await op<ProjectEntry>('cloud_open', { id });
      await w.run(() => props.enter(p.id));
    } catch (e) {
      w.run(() => tellError((e as Error).message, e));
    } finally {
      w.run(() => opening.set(''));
    }
  };
  const openMine = (p: OwnCard) => {
    if (!p.dir) return void open(p.id);
    void op<ProjectEntry>('open_project', { dir: p.dir }).then(
      (e) => props.enter(e.id),
      (e: Error) => tellError(e.message, e),
    );
  };
  const mineShown = computed(() => mine()?.projects ?? []);
  // how many cards of at least basis-56 (224) a row holds, its gap --space-3 (8) between them
  const shelfWidth = signal(0);
  const perRow = computed(() => Math.max(1, Math.floor((shelfWidth() + 8) / (224 + 8))));
  return (
    <>
      {props.only !== 'explore' && mineShown().length ? (
        <Shelf
          title={tr('cloud.mine')}
          body={tr('cloud.mine_body', { used: bytes(mine()!.used), quota: mine()!.quota ? bytes(mine()!.quota!) : '∞' })}
          testID="launch-cloud"
        >
          <View class="gap-(--space-1)">
            {mineShown().map((p) => (
              <View class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2)" testID={`cloud-${p.id}`}>
                <View class="h-8 w-8 items-center justify-center rounded-(--radius) bg-surface-container-high">
                  <Icon name="cloud" size={16} tone="muted-foreground" />
                </View>
                <View class="flex-1 gap-(--space-1)">
                  <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground line-clamp-1">{p.name}</Text>
                  <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1">
                    {p.dir ?? bytes(p.latestSize)}
                  </Text>
                </View>
                {p.public ? <Chip label={tr('cloud.public')} icon="globe" testID={`cloud-public-${p.id}`} /> : null}
                {opening() === p.id ? (
                  <View class="w-24">
                    <LinearProgress />
                  </View>
                ) : (
                  <Button label={tr('cloud.open')} variant="text" size="sm" disabled={!!opening()} onPress={() => openMine(p)} testID={`cloud-open-${p.id}`} />
                )}
              </View>
            ))}
          </View>
        </Shelf>
      ) : null}
      {props.only !== 'mine' && hubHas() ? (
        <Shelf
          title={tr('cloud.discover')}
          body={tr('cloud.discover_body')}
          testID="launch-explore"
          tools={
            <ChipGroup testID="explore-filters">
              {DISCOVER.map((d) => (
                <Chip
                  label={tr(`cloud.sort.${d.id}`)}
                  icon={d.icon}
                  selected={discover() === d.id}
                  onPress={() => {
                    discover.set(d.id);
                    loadExplore(d.id);
                  }}
                  testID={`explore-by-${d.id}`}
                />
              ))}
            </ChipGroup>
          }
        >
          {explore().length ? (
            <View class="flex-row flex-wrap gap-(--space-3)" onLayout={(e) => shelfWidth.set(e.bounds.size.width)}>
              {explore().map((c) => (
                <PublicCard c={c} onOpen={(x) => void open(x.id, x)} />
              ))}
              {/* a short last row keeps the cards' width: empty cards fill it, as many as its row has room for */}
              {Array.from({ length: (perRow() - (explore().length % perRow())) % perRow() }, () => (
                <View class="min-w-0 grow basis-56" />
              ))}
            </View>
          ) : (
            <Text class="px-(--space-1) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground" testID="explore-none">
              {tr(discover() === 'rising' ? 'cloud.none_rising' : 'cloud.none_here')}
            </Text>
          )}
        </Shelf>
      ) : null}
    </>
  );
}
