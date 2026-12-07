// A media file's state as two machines, each a closed table (docs/decisions/sync.md#media-quota, checked by
// formal/media/MediaQuota.tla): its cloud copy, the same on every copy of the project (kept on its index entry and in
// the room), and this device's copy, each device's own. What a person sees comes from the pair through `shown`, one
// answer per pair, so a file is never half synced without saying why: bytes only on another device show as
// "only on A" with the reason, and "missing" is left for a file nothing knows the bytes of. A move a table has no row
// for is a bug: it is refused (`move` throws), as live sync's link is (ops/live-link.ts).
import { machine, type Table } from '../core/machine.ts';

/** The cloud copy. local: kept off the cloud on purpose; over-quota: refused for want of space (it tries again when
 * there is room); paused: its device is away mid-upload. */
export type CloudState = 'local' | 'uploading' | 'paused' | 'over-quota' | 'in-cloud' | 'deleted' | 'purged';
/** This device's copy. proxy: only the small copy for looking is here; stale: the version here is not the one the
 * project names; failed: its last download failed (tried again when asked). */
export type DeviceState = 'none' | 'downloading' | 'paused' | 'failed' | 'ready' | 'proxy' | 'stale';

export const CLOUD: Table<CloudState> = {
  // a person chooses to upload it after all
  local: ['uploading', 'over-quota', 'deleted'],
  // whole (in-cloud); its device went away (paused); its reservation lapsed and the next was refused (over-quota)
  uploading: ['in-cloud', 'paused', 'over-quota', 'local', 'deleted'],
  paused: ['uploading', 'over-quota', 'deleted'],
  // room came (a project deleted, a bigger plan): it reserves and goes up
  'over-quota': ['uploading', 'local', 'deleted'],
  // a new version goes up again; the old one's bytes stay 30 days
  'in-cloud': ['uploading', 'over-quota', 'deleted'],
  // restored within 30 days to where it was, or purged
  deleted: ['local', 'uploading', 'paused', 'over-quota', 'in-cloud', 'purged'],
  purged: [],
};

export const DEVICE: Table<DeviceState> = {
  none: ['downloading', 'proxy', 'ready'],
  downloading: ['ready', 'paused', 'failed', 'none'],
  paused: ['downloading', 'none'],
  failed: ['downloading', 'none'],
  // dropped only while the cloud has it whole (the browser's cache, freeing space); a new version
  ready: ['none', 'stale'],
  proxy: ['downloading', 'none'],
  stale: ['downloading', 'none'],
};

const cloudMachine = machine('media: the cloud copy', CLOUD);
const deviceMachine = machine("media: this device's copy", DEVICE);
/** The cloud copy's next state (of the file `what`); a move CLOUD does not have throws. */
export function moveCloud(what: string, from: CloudState, to: CloudState): CloudState {
  if (from !== to) cloudMachine.move(from, to, what);
  return to;
}
/** This device's copy's next state; a move DEVICE does not have throws. */
export function moveDevice(what: string, from: DeviceState, to: DeviceState): DeviceState {
  if (from !== to) deviceMachine.move(from, to, what);
  return to;
}

export type MediaPhase = 'ready' | 'coming' | 'downloading' | 'failed' | 'elsewhere' | 'missing';
/** Why a file's bytes are only on another device, as its entry says. */
export type Elsewhere = 'over-quota' | 'kept' | 'paused';

/** What a person sees of one pair (cloud null: nothing knows of its bytes). preview: whether the preview draws it now
 * (plays), will once it arrives (waits) or cannot (none); exports: whether a render or export may read it here. */
export function shown(
  cloud: CloudState | null,
  device: DeviceState,
): { phase: MediaPhase; elsewhere?: Elsewhere; preview: 'plays' | 'waits' | 'none'; exports: boolean } {
  if (device === 'ready') return { phase: 'ready', preview: 'plays', exports: true };
  if (device === 'downloading' || device === 'paused') return { phase: 'downloading', preview: 'waits', exports: false };
  if (device === 'failed') return { phase: 'failed', preview: 'none', exports: false };
  // a proxy is for looking, never for a film (NeverExportProxy)
  const looks = device === 'proxy' ? 'plays' : null;
  if (cloud === 'in-cloud' || cloud === 'uploading') return { phase: 'coming', preview: looks ?? 'waits', exports: false };
  if (cloud === 'over-quota' || cloud === 'local' || cloud === 'paused')
    return { phase: 'elsewhere', elsewhere: cloud === 'local' ? 'kept' : cloud, preview: looks ?? 'none', exports: false };
  return { phase: 'missing', preview: 'none', exports: false };
}
