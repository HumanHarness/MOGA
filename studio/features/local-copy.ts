// What the Studio says of a project in a browser tab that is not in the browser's storage (#2046): cloud_sync_status's
// `local` (web/src/local-copy.ts; the desktop sends none). Three states read apart: only in this tab, not saved to this
// browser (未保存到本机, here, above every cloud word); saved here but not uploaded (offline, cloud-panel.tsx's 离线 with
// localWaiting's line); in the cloud (已同步). What the browser cleared since the last visit is said once.
import { t as tr } from 'nsh/i18n';
import type { IconName } from '../ui/icon';
import type { CloudSyncStatus } from '../../core/cloud-rpc.ts';

/** Whether something of the project is only in this tab. */
export const onlyHere = (s: CloudSyncStatus | null | undefined) => s?.local?.state === 'memory' || s?.local?.state === 'unsaved';

/** The rail's word when something is only in this tab: it comes before any word about the cloud. */
export function localWord(s: CloudSyncStatus | null | undefined): { label: string; icon: IconName; bad: true } | null {
  return onlyHere(s) ? { label: tr('cloud.rail_local'), icon: 'cloud-alert', bad: true } : null;
}

/** What the rail's tooltip and the panel say of it: why, and what keeps the changes. */
export function localLine(s: CloudSyncStatus | null | undefined): string | null {
  const l = s?.local;
  if (l?.state === 'memory') return tr('cloud.local_memory');
  if (l?.state === 'unsaved') return tr('cloud.local_unsaved', { n: (l.files?.length ?? 0) + (l.elsewhere ?? 0) });
  return null;
}

/** The notices for projects the browser cleared since the last visit: the ones the cloud still has, and the rest. */
export function lostLines(s: CloudSyncStatus | null | undefined): string[] {
  const lost = s?.local?.lost ?? [];
  const names = (cloud: boolean) =>
    lost
      .filter((p) => !!p.room === cloud)
      .map((p) => p.name)
      .join('、');
  return [
    ...(lost.some((p) => p.room) ? [tr('cloud.local_lost_cloud', { names: names(true) })] : []),
    ...(lost.some((p) => !p.room) ? [tr('cloud.local_lost_gone', { names: names(false) })] : []),
  ];
}
