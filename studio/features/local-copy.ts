// What the Studio says of a project in a browser tab that is not in the browser's storage (#2046): cloud_sync_status's
// `local` (web/src/local-copy.ts; the desktop sends none). Three states read apart: only in this tab, not saved to this
// browser (未保存到本机, here, above every cloud word); saved here but not uploaded (offline, cloud-panel.tsx's 离线 with
// localWaiting's line); in the cloud (已同步). Each project the browser cleared is said once in a window.
import { t as tr } from 'nsh/i18n';
import type { IconName } from '../ui/icon';
import type { CloudSyncStatus } from '../../core/cloud-rpc.ts';
import { uiLangTag } from '../store';

/** Whether something of the project is only in this tab. */
export const onlyHere = (s: CloudSyncStatus | null | undefined) =>
  s?.local?.state === 'pending' || s?.local?.state === 'memory' || s?.local?.state === 'unsaved';

/** The rail's word when something is only in this tab: it comes before any word about the cloud. */
export function localWord(s: CloudSyncStatus | null | undefined): { label: string; icon: IconName; bad: boolean } | null {
  return onlyHere(s) ? { label: tr('cloud.rail_local'), icon: 'cloud-alert', bad: s?.local?.state !== 'pending' } : null;
}

/** What the rail's tooltip and the panel say of it: why, and what keeps the changes. */
export function localLine(s: CloudSyncStatus | null | undefined): string | null {
  const l = s?.local;
  if (l?.state === 'pending') return tr('cloud.local_pending');
  if (l?.state === 'memory') return tr('cloud.local_memory');
  if (l?.state === 'unsaved') return tr('cloud.local_unsaved', { n: (l.files?.length ?? 0) + (l.elsewhere ?? 0) });
  return null;
}

/** Names joined as a list in the Studio's language ("A, B and C", 「A、B和C」). */
export const listOf = (names: string[]) => new Intl.ListFormat(uiLangTag(), { type: 'conjunction' }).format(names);

/** The notices for projects the browser cleared (since the last visit, or under the open tab), leaving out those in
 * `said` (by name): the ones the cloud still has, the ones another tab of this site may still have open, and the rest. */
export function lostLines(s: CloudSyncStatus | null | undefined, said: ReadonlySet<string> = new Set()): string[] {
  const lost = (s?.local?.lost ?? []).filter((p) => !said.has(p.name));
  const cloud = lost.filter((p) => p.room);
  const open = lost.filter((p) => !p.room && p.maybeOpen);
  const gone = lost.filter((p) => !p.room && !p.maybeOpen);
  const names = (ps: typeof lost) => listOf(ps.map((p) => p.name));
  return [
    ...(cloud.length ? [tr('cloud.local_lost_cloud', { names: names(cloud) })] : []),
    ...(open.length ? [tr('cloud.local_lost_open', { names: names(open) })] : []),
    ...(gone.length ? [tr('cloud.local_lost_gone', { names: names(gone) })] : []),
  ];
}
