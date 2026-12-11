// The cloud operations' Hono client types: the core copies stay the same as ops/, and wrong inputs or results do not compile.
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const sameReport: Same<import('../core/cloud-rpc.ts').SyncReport, import('../ops/cloud.ts').SyncReport> = true;
const sameSave: Same<import('../core/cloud-rpc.ts').SaveResult, import('../ops/cloud.ts').SaveResult> = true;
const sameOpen: Same<import('../core/cloud-rpc.ts').OpenResult, import('../ops/cloud.ts').OpenResult> = true;
const sameLive: Same<import('../core/cloud-rpc.ts').LiveSyncStatus, import('../ops/live-options.ts').SyncStatus> = true;
const sameLiveState: Same<import('../core/cloud-rpc.ts').LiveState, ReturnType<typeof import('../ops/live-sync.ts').liveSyncStatus>> = true;
const sameSyncStatus: Same<import('../core/cloud-rpc.ts').CloudSyncStatus, ReturnType<typeof import('../ops/cloud-sync.ts').syncStatus>> = true;
const samePulled: Same<import('../core/cloud-rpc.ts').Pulled, Awaited<ReturnType<typeof import('../ops/cloud.ts').cloudPull>>> = true;
void [sameReport, sameSave, sameOpen, sameLive, sameLiveState, sameSyncStatus, samePulled];

async function cloudSync(base: string) {
  // @ts-expect-error the switch is on or off
  void requestOperation(base, 'set_cloud_sync', { auto: 'yes' });
  // @ts-expect-error a forced save is a yes or no
  void requestOperation(base, 'cloud_save', { force: 1 });
  const status = await (await requestOperation(base, 'cloud_sync_status', {})).json();
  if (status.ok && status.result.liveSync.state !== 'off') void status.result.liveSync.rev.toFixed();
  // @ts-expect-error a live copy that is off has no room
  if (status.ok && status.result.liveSync.state === 'off') void status.result.liveSync.room;
  const pulled = await (await requestOperation(base, 'cloud_pull', {})).json();
  if (pulled.ok && 'updated' in pulled.result) pulled.result.removed.map((f) => f.trim());
  const synced = await (await requestOperation(base, 'cloud_sync', {})).json();
  if (synced.ok) void (synced.result.state satisfies 'current' | 'saved' | 'pulled' | 'conflict' | 'error' | 'signed-out' | 'busy');
}
void cloudSync;

const sameCloudCard: Same<import('../core/cloud-rpc.ts').CloudCard, import('../ops/cloud.ts').CloudCard> = true;
const sameOwnCard: Same<import('../core/cloud-rpc.ts').OwnCard, import('../ops/cloud.ts').OwnCard> = true;
const sameLink: Same<import('../core/cloud-rpc.ts').LinkState, import('../ops/project-link.ts').LinkState> = true;
void [sameCloudCard, sameOwnCard, sameLink];

async function cloudProjects(base: string) {
  // @ts-expect-error a move names the space it goes to
  void requestOperation(base, 'cloud_move', { id: 'p1' });
  // @ts-expect-error a delete names the cloud project
  void requestOperation(base, 'cloud_delete', {});
  // @ts-expect-error a space is an id
  void requestOperation(base, 'cloud_projects', { space: 1 });
  const listed = await (await requestOperation(base, 'cloud_projects', {})).json();
  if (listed.ok) listed.result.projects.map((p) => p.latestSize.toFixed());
  const deleted = await (await requestOperation(base, 'cloud_delete', { id: 'p1' })).json();
  if (deleted.ok) void (deleted.result.snapshots satisfies number);
  const seen = await (await requestOperation(base, 'live_sync_seen', {})).json();
  // @ts-expect-error a link is one of its states
  if (seen.ok) void (seen.result.link satisfies 'on');
}
void cloudProjects;
