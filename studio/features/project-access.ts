import type { CloudSyncStatus } from '../../core/cloud-rpc.ts';
import { scoped } from '../scope';
import { info } from '../store';

export const status = scoped<CloudSyncStatus | null>(null);
/** This window's project's sync, as cloud_sync_status last said (null before it has). */
export const syncStatus = () => status();
/** This copy is a reader now (past the plan's devices, or its organization unpaid): it only views, notes included. */
export const readerNow = () => {
  const l = status()?.liveSync;
  return !!(l && l.state !== 'off' && l.read);
};

/** This device only views the open project. */
export const viewOnlyNow = () => !!info()?.view || readerNow();
