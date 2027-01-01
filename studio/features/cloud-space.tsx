// The start screen's cloud space (docs/decisions/hub.md#organizations): whose space it shows, one's own or an
// organization's one belongs to, and that space's packages on MOGA Hub (hub_mine with its space; an organization's
// private ones are seen by its members). Its cloud projects are listed by cloud.tsx, narrowed to the space picked here.
import { signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip, ChipGroup } from '../ui/chip';
import { ListCard, ListRow } from '../ui/list';
import { rpc } from '../api';
import { here } from '../scope';
import { cached } from '../query';
import { Button } from '../ui/button';
import { RowSkeleton } from '../ui/skeleton';
import { account } from './account';
import { size } from './imports';
import { kindIcon } from './package-kinds';
import { myOrgs } from './org-data';
import type { HubCard } from './online';

const picked = signal('');
/** The space the start screen shows: '' one's own, else an organization's id (one left is no longer shown). */
export const homeSpace = () => (picked() && myOrgs()?.some((g) => g.id === picked()) ? picked() : '');
/** Whose a project or package is, as the space picked here names it. */
export const inSpace = (owner: string | undefined) => (owner ?? account()?.id) === (homeSpace() || account()?.id);

type SpacePackage = HubCard & { visibility?: 'public' | 'private'; review?: 'pending' | 'approved' | 'rejected' };
/** The picked space's packages, kept per space (query.ts): a space picked again shows its packages at once. */
const packages = cached<SpacePackage[]>(['hub_mine', '', ''], () => Promise.resolve([]));
/** Packages shown before 更多. */
const PAGE = 5;

/** Asks again for the packages of the space picked (none when signed out) when older than a minute; `force`: now. */
export function loadSpacePackages(force?: boolean) {
  const who = account();
  if (!who) return;
  const w = here();
  const space = homeSpace();
  packages.to(['hub_mine', who.id, space], () =>
    rpc('hub_mine', space ? { space } : {}, w).then(
      (r) => r.packages,
      () => [],
    ),
  );
  packages.fresh(force);
}

/** The bytes the picked space keeps and may keep: one's own as cloud_projects said, an organization's as hub_orgs. */
export function spaceLine(own: { used: number; quota: number | null } | null): { used: number; quota: number | null } | null {
  if (!homeSpace()) return own;
  const o = myOrgs()?.find((g) => g.id === homeSpace());
  return o ? { used: o.used, quota: o.quota } : null;
}

/** 我的 and each organization: which space the start screen shows. */
export function SpaceSwitch() {
  const pick = (id: string) => {
    picked.set(id);
    loadSpacePackages();
  };
  // drawn again as the organizations come in (a component's body runs once)
  return (
    <>
      {(myOrgs() ?? []).length ? (
        <ChipGroup testID="home-spaces">
          <Chip label={tr('cloud.space_mine')} icon="user" selected={!homeSpace()} onPress={() => pick('')} testID="home-space-mine" />
          {(myOrgs() ?? []).map((g) => (
            <Chip label={g.name} icon="users" selected={homeSpace() === g.id} onPress={() => pick(g.id)} testID={`home-space-${g.id}`} />
          ))}
        </ChipGroup>
      ) : null}
    </>
  );
}

/** The picked space's packages: what it published, private ones marked. */
export function SpacePackages() {
  const count = signal(PAGE);
  const all = () => packages.data() ?? [];
  const list = () => all().slice(0, count());
  const state = (c: SpacePackage) =>
    c.review === 'pending' ? tr('cloud.pkg_pending') : c.visibility === 'private' ? tr('cloud.pkg_private') : tr('cloud.pkg_public');
  return (
    <View class="gap-(--space-1)" testID="home-space-packages">
      <Text class="px-(--space-1) pt-(--space-2) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
        {tr('cloud.space_packages')}
      </Text>
      {packages.pending() ? (
        <View testID="home-space-packages-loading">
          <RowSkeleton />
        </View>
      ) : list().length ? (
        <ListCard>
          {list().map((c, k, all) => (
            <ListRow
              index={k}
              count={all.length}
              icon={kindIcon(c.kind, c.contents)}
              headline={c.title || c.name}
              supporting={`v${c.version}${c.size ? ` · ${size(c.size)}` : ''}`}
              chips={<Chip label={state(c)} icon={c.visibility === 'private' ? 'eye-off' : 'globe'} testID={`home-package-state-${c.name}`} />}
              testID={`home-package-${c.name}`}
            />
          ))}
        </ListCard>
      ) : (
        <Text class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="home-space-no-packages">
          {tr('cloud.space_no_packages')}
        </Text>
      )}
      <If when={all().length > count()}>
        <View class="flex-row px-(--space-1)">
          <Button
            variant="text"
            size="sm"
            icon="chevron-down"
            label={tr('cloud.more', { n: all().length - count() })}
            onPress={() => count.set(count() + PAGE * 2)}
            testID="home-space-packages-more"
          />
        </View>
      </If>
    </View>
  );
}
