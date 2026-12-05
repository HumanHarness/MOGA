// What agents changed and no one has looked at yet: the rail's badge counts it, and History marks each such version
// with its accept and reject. The panel's header counts what the checks found and names the version now.
import { View } from 'nsh';
import { Chip } from '../ui/chip';
import { server } from '../api';
import { composition, lint } from '../store';
import { beforeProject } from '../before-project';
import { loadPending } from './review';
import { locked } from './beta';
import { SnapshotButton } from './history';
import { t as tr } from 'nsh/i18n';
import { scopeEffect } from '../scope';

// what waits is asked again whenever the server changes: the first ask can go out before the saved server is read, and
// fail. Not over the beta lock: the list is the slowest thing the Studio asks for on opening, and the invite code goes
// first
scopeEffect(() => {
  server();
  if (locked() || beforeProject()) return;
  void loadPending();
});

/** At the right of History's header: what the checks found in the composition on screen (an icon and a figure, the
 * words in the tooltip), and naming the version now. */
export function HistoryCounts() {
  const checks = () => {
    const l = lint();
    if (!l) return null;
    if (l.errors) return { n: l.errors, hint: tr('preview.errors', { n: l.errors }), tone: 'bad' as const, icon: 'circle-exclamation-point' as const };
    if (l.warnings) return { n: l.warnings, hint: tr('preview.warnings', { n: l.warnings }), tone: 'neutral' as const, icon: 'shield-check' as const };
    return { n: 0, hint: tr('preview.checks_pass'), tone: 'good' as const, icon: 'shield-check' as const };
  };
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <If when={composition() && checks()}>
        <Chip label={String(checks()!.n)} icon={checks()!.icon} tone={checks()!.tone} hint={checks()!.hint} testID="lint-status" />
      </If>
      <SnapshotButton />
    </View>
  );
}
