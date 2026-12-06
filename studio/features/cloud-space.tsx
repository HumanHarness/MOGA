// The start screen's cloud space (docs/decisions/hub.md#organizations): whose space it shows, one's own or an
// organization's one belongs to, and that space's packages on MOGA Hub (hub_mine with its space; an organization's
// private ones are seen by its members). Its cloud projects are listed by cloud.tsx, narrowed to the space picked here.
import { effect, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip, ChipGroup } from '../ui/chip';
import { ListCard, ListRow } from '../ui/list';
import { op } from '../api';
import { account } from './account';
import { size } from './imports';
import { kindIcon } from './package-kinds';
import { myOrgs } from './orgs';
import type { HubCard } from './online';

/** The space the start screen shows: '' one's own, else an organization's id. */
export const homeSpace = signal('');
/** Whose a project or package is, as the space picked here names it. */
export const inSpace = (owner: string | undefined) => (owner ?? account()?.id) === (homeSpace() || account()?.id);

type SpacePackage = HubCard & { visibility?: 'public' | 'private'; review?: 'pending' | 'approved' | 'rejected' };
const packages = signal<SpacePackage[] | null>(null);
let asked = 0;

/** Asks again for the packages of the space picked (none when signed out). */
export function loadSpacePackages() {
  const n = ++asked;
  if (!account()) return packages.set(null);
  const space = homeSpace();
  void op<{ packages: SpacePackage[] }>('hub_mine', space ? { space } : {}).then(
    (r) => n === asked && packages.set(r.packages),
    () => n === asked && packages.set([]),
  );
}

/** The bytes the picked space keeps and may keep: one's own as cloud_projects said, an organization's as hub_orgs. */
export function spaceLine(own: { used: number; quota: number | null } | null): { used: number; quota: number | null } | null {
  if (!homeSpace()) return own;
  const o = myOrgs()?.find((g) => g.id === homeSpace());
  return o ? { used: o.used, quota: o.quota } : null;
}

/** 我的 and each organization: which space the start screen shows. */
export function SpaceSwitch() {
  // an organization one left is no longer offered: back to one's own
  effect(() => {
    if (homeSpace() && myOrgs() && !myOrgs()!.some((g) => g.id === homeSpace())) homeSpace.set('');
  });
  const pick = (id: string) => {
    homeSpace.set(id);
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
  if (packages() === null && account()) loadSpacePackages();
  const list = () => packages() ?? [];
  const state = (c: SpacePackage) =>
    c.review === 'pending' ? tr('cloud.pkg_pending') : c.visibility === 'private' ? tr('cloud.pkg_private') : tr('cloud.pkg_public');
  return (
    <View class="gap-(--space-1)" testID="home-space-packages">
      <Text class="px-(--space-1) pt-(--space-2) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
        {tr('cloud.space_packages')}
      </Text>
      {list().length ? (
        <ListCard>
          {list().map((c, k, all) => (
            <ListRow
              index={k}
              count={all.length}
              icon={kindIcon(c.kind)}
              headline={c.title || c.name}
              supporting={`v${c.version}${c.size ? ` · ${size(c.size)}` : ''}`}
              chips={<Chip label={state(c)} icon={c.visibility === 'private' ? 'eye-off' : 'globe'} testID={`home-package-state-${c.name}`} />}
              testID={`home-package-${c.name}`}
            />
          ))}
        </ListCard>
      ) : (
        <Text class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="home-space-no-packages">
          {packages() === null ? '…' : tr('cloud.space_no_packages')}
        </Text>
      )}
    </View>
  );
}
