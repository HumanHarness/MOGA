// A project this device may only view (docs/decisions/hub.md#devices): a public link's view, or a live sync reader (the
// project edited on as many other devices as its plan allows, or its organization unpaid). Its editing tools still
// show; what they ask is refused by MOGA (agent/claims.ts), and the refusal is said here once, in the person's words,
// with the way to edit: the plan (Settings › 套餐). The preview's header and the rail's cloud say it all along.
import { signal, Text, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { opFailed } from '../api';
import { toldElsewhere } from '../error-notice';
import { info, tell } from '../store';
import { readerNow, syncStatus } from './project-access';
export { viewOnlyNow } from './project-access';
import { openSettingsAt } from './settings-open';

/** MOGA's word for a reader its own sign-in took over from another network (core/sync-patch.ts READ_ONLY_MOVED): no plan
 * gives it more, so it shows no upgrade. */
const MOVED = /edited from another network signed in as you/;
const readWhy = () => {
  const l = syncStatus()?.liveSync;
  return l && l.state !== 'off' ? (l.read ?? '') : '';
};
/** The open project only views because this sign-in edits it from another network, not because of the plan. */
export const movedNow = () => MOVED.test(readWhy());

/** Why, in the person's words: this sign-in editing it from another network, the plan's devices all editing it (how
 * many), or its organization unpaid. */
export function readReason(): string {
  const why = readWhy();
  if (MOVED.test(why)) return tr('cloud.read_body_moved');
  if (/organization may not edit/.test(why)) return tr('cloud.read_body_org');
  const n = Number(/open on (\d+) device/.exec(why)?.[1] ?? 1);
  return tr('cloud.read_body_devices', { n });
}

/** To the plan, where more devices are had. */
export const toPlan = () => openSettingsAt('billing');

/** MOGA's refusal of a change on a project that may not change (ops/live-sync.ts readOnlyWhy, ops/project.ts viewOnly). */
const REFUSED =
  /^this project is open on \d+ devices? at once|organization may not edit now|is a view of a public link|edited from another network signed in as you/;

/** The Hub's refusal of a new cloud project past the plan's count (hub/plans.ts projectLimit, Free: 3). */
const PROJECT_LIMIT = /plan keeps at most (\d+) cloud projects/;

toldElsewhere.is = (e) => REFUSED.test(e.message) || PROJECT_LIMIT.test(e.message);
opFailed.hear = (e, s) => {
  const limit = PROJECT_LIMIT.exec(e.message);
  if (limit) return void s.run(() => tell(tr('cloud.limit_refused', { max: Number(limit[1]) }), { label: tr('cloud.upgrade'), run: toPlan }));
  if (!REFUSED.test(e.message)) return;
  const org = /organization may not edit/.test(e.message);
  s.run(() =>
    info()?.view
      ? tell(tr('public.view_chat'))
      : MOVED.test(e.message)
        ? tell(tr('cloud.read_refused_moved'))
        : tell(tr(org ? 'cloud.read_body_org' : 'cloud.read_refused'), { label: tr('cloud.upgrade'), run: toPlan }),
  );
};

/** The preview header's 只能看, while this device only views a cloud project: pressed, why, and the plan. */
export function ReadOnlyChip(props: { compact?: boolean }) {
  const open = signal(false);
  return (
    <If when={readerNow()}>
      <Popover
        open={open()}
        onOpenChange={({ open: o }) => open.set(o)}
        placement="bottom"
        align="start"
        offset={6}
        margin={8}
        popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
        trigger={
          <Chip
            size="sm"
            tone="secondary"
            icon="eye"
            label={props.compact ? '' : tr('cloud.rail_read')}
            hint={tr('cloud.read_title')}
            selected={open()}
            testID="read-only-chip"
          />
        }
      >
        <View class="gap-(--space-3) p-(--space-4)" style={{ width: 300 }} testID="read-only-why">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('cloud.read_title')}</Text>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{readReason()}</Text>
          <If when={!movedNow()}>
            <View class="flex-row">
              <Button label={tr('cloud.upgrade')} variant="filled" size="sm" onPress={() => (open.set(false), toPlan())} testID="read-only-upgrade" />
            </View>
          </If>
        </View>
      </Popover>
    </If>
  );
}
