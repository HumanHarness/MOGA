// The kinds of package on MOGA Hub as the Studio draws them: each one's chip label, icon and colour, in one place for
// the Marketplace's filter chips, its cards and the start screen's 发现项目 cards. A component wears the library's
// component colour and icon (ui/labels.ts KIND_LABEL, assets-library.ts KIND_ICON), a project a composition's.
import { t as tr } from 'nsh/i18n';
import type { IconName } from '../ui/icons';
import { KIND_LABEL, LOOK, type Label } from '../ui/labels';
import type { Tone } from '../ui/icon';

/** What the Marketplace filters by: all of them, or one kind (hub_search kind). */
export type PackageFilter = 'all' | 'component' | 'bundle' | 'project';

type KindLook = { icon: IconName; label?: Label };
const KINDS: Record<PackageFilter, KindLook> = {
  all: { icon: 'layout-grid' },
  component: { icon: 'component', label: KIND_LABEL.component },
  bundle: { icon: 'folder', label: 'amber' },
  project: { icon: 'clapperboard', label: KIND_LABEL.composition },
};

/** The Marketplace's filters, in the order its chips show them. */
export const PACKAGE_FILTERS = Object.keys(KINDS) as PackageFilter[];

/** A package's kind as the Hub names it (none is a component, as packages from before kinds were). */
const kindOf = (kind: string | undefined): Exclude<PackageFilter, 'all'> => (kind === 'bundle' || kind === 'project' ? kind : 'component');

/** A filter's chip label: 全部, 组件, 素材包, 工程. */
export const filterLabel = (f: PackageFilter) => tr(`market.kind.${f}`);
/** A filter's or a package's icon. */
export const kindIcon = (kind: string | undefined) => KINDS[kind === 'all' ? 'all' : kindOf(kind)].icon;
/** The ink of a filter's or a package's icon: its colour label's (全部 has none). */
export const kindInk = (kind: string | undefined): Tone | undefined => {
  const l = KINDS[kind === 'all' ? 'all' : kindOf(kind)].label;
  return l ? LOOK[l].ink : undefined;
};
