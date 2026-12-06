// An organization's page (docs/decisions/hub.md#organizations): a screen of its own over the panels, as Settings is,
// opened from Settings → 账号 → 组织 or from an organization's chip on a cloud project. What the organization keeps on
// MOGA Hub: its cloud projects (cloud_projects with its space), each to open; its packages (hub_mine with its space),
// private ones included, which only its members see; and its members (orgs.tsx), with its seats and storage.
import { effect, keymap, Scroll, signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { LinearProgress } from '../ui/progress';
import { ListCard, ListRow } from '../ui/list';
import { op, type ProjectEntry } from '../api';
import { tellError } from '../store';
import { openProject } from '../windows';
import { account } from './account';
import { kindIcon } from './package-kinds';
import type { HubCard } from './online';
import { bytes, myOrgs, OrgMembers, readOrg, shown } from './orgs';
import { orgPage } from './org-page-open';

type OrgProject = { id: string; name: string; latestSize: number; updated: string; dir?: string };
type OrgPackage = HubCard & { visibility?: 'public' | 'private'; review?: 'pending' | 'approved' | 'rejected' };

const projects = signal<OrgProject[] | null>(null);
const packages = signal<OrgPackage[] | null>(null);
const opening = signal('');

function read(id: string) {
  shown.set(null);
  projects.set(null);
  packages.set(null);
  void readOrg(id);
  void op<{ projects: OrgProject[] }>('cloud_projects', { space: id }).then(
    (r) => orgPage() === id && projects.set(r.projects),
    () => projects.set([]),
  );
  void op<{ packages: OrgPackage[] }>('hub_mine', { space: id }).then(
    (r) => orgPage() === id && packages.set(r.packages),
    () => packages.set([]),
  );
}

async function openCloud(p: OrgProject) {
  opening.set(p.id);
  try {
    // one already on this computer opens from its folder; another comes down from the cloud first
    const e = p.dir ? await op<ProjectEntry>('open_project', { dir: p.dir }) : await op<ProjectEntry>('cloud_open', { id: p.id });
    orgPage.set(null);
    await openProject(e.id);
  } catch (e) {
    tellError((e as Error).message, e);
  } finally {
    opening.set('');
  }
}

function Part(props: { title: string; body?: string; testID: string; children: JSX.Element }) {
  return (
    <View class="gap-(--space-3) rounded-(--radius-lg) bg-surface-container p-(--space-4)" testID={props.testID}>
      <View class="gap-(--space-1)">
        <Text class="text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">{props.title}</Text>
        {props.body ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.body}</Text> : null}
      </View>
      {props.children}
    </View>
  );
}

const Empty = (props: { text: string; testID: string }) => (
  <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground" testID={props.testID}>
    {props.text}
  </Text>
);

const Loading = () => (
  <View class="w-32">
    <LinearProgress />
  </View>
);

const day = (iso: string) => iso.slice(0, 10);

function Projects() {
  const list = () => projects() ?? [];
  return (
    <Part title={tr('org_page.projects')} body={tr('org_page.projects_body')} testID="org-page-projects">
      {projects() === null ? (
        <Loading />
      ) : list().length ? (
        <ListCard>
          {list().map((p, k, all) => (
            <ListRow
              index={k}
              count={all.length}
              icon="cloud"
              headline={p.name}
              supporting={tr('org_page.project_line', { size: bytes(p.latestSize), day: day(p.updated) })}
              testID={`org-project-${p.id}`}
              trailing={
                opening() === p.id ? (
                  <Loading />
                ) : (
                  <Button
                    label={tr('cloud.open')}
                    variant="text"
                    size="sm"
                    disabled={!!opening()}
                    onPress={() => void openCloud(p)}
                    testID={`org-project-open-${p.id}`}
                  />
                )
              }
            />
          ))}
        </ListCard>
      ) : (
        <Empty text={tr('org_page.no_projects')} testID="org-page-no-projects" />
      )}
    </Part>
  );
}

function Packages() {
  const list = () => packages() ?? [];
  const state = (c: OrgPackage) =>
    c.review === 'pending' ? tr('org_page.pending') : c.visibility === 'private' ? tr('org_page.private') : tr('org_page.public');
  return (
    <Part title={tr('org_page.packages')} body={tr('org_page.packages_body')} testID="org-page-packages">
      {packages() === null ? (
        <Loading />
      ) : list().length ? (
        <ListCard>
          {list().map((c, k, all) => (
            <ListRow
              index={k}
              count={all.length}
              icon={kindIcon(c.kind)}
              headline={c.title || c.name}
              supporting={`${c.name} · v${c.version}`}
              chips={<Chip label={state(c)} icon={c.visibility === 'private' ? 'eye-off' : 'globe'} testID={`org-package-state-${c.name}`} />}
              testID={`org-package-${c.name}`}
            />
          ))}
        </ListCard>
      ) : (
        <Empty text={tr('org_page.no_packages')} testID="org-page-no-packages" />
      )}
    </Part>
  );
}

/** The organization's page, over everything right of the rail. */
export function OrgScreen() {
  const id = () => orgPage()!;
  effect(() => read(id()));
  // Esc leaves, as the back arrow does
  effect(() => keymap.bind({ escape: () => orgPage.set(null) }, { when: 'always' }));
  const card = () => myOrgs()?.find((o) => o.id === id());
  const o = () => shown();
  return (
    <View class="absolute inset-0 overflow-hidden rounded-(--radius-lg) bg-surface-container-low" testID="org-page">
      <View class="flex-row items-center gap-(--space-2) px-(--space-3) pb-(--space-2) pt-(--space-4)">
        <IconButton icon="chevron-left" label={tr('org_page.back')} onPress={() => orgPage.set(null)} testID="org-page-close" />
        <View class="flex-1 gap-(--space-1)">
          <View class="flex-row items-center gap-(--space-2)">
            <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground line-clamp-1">
              {o()?.name ?? card()?.name ?? ''}
            </Text>
            {card() ? <Chip label={tr(`orgs.role_${card()!.role}`)} icon="users" testID="org-page-role" /> : null}
          </View>
          {o() ? (
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="org-page-summary">
              {tr('orgs.seats_line', { taken: o()!.taken, seats: o()!.seats, used: bytes(o()!.used), quota: bytes(o()!.quota) })}
            </Text>
          ) : null}
        </View>
      </View>
      <Scroll class="min-h-0 flex-1" contentClass="items-center px-(--space-4) pb-(--space-6)">
        <View class="w-full max-w-4xl gap-(--space-3)">
          <Projects />
          <Packages />
          <Part title={tr('org_page.members')} testID="org-page-members">
            {o() ? <OrgMembers o={o()!} me={account()?.id} /> : <Loading />}
          </Part>
        </View>
      </Scroll>
    </View>
  );
}
