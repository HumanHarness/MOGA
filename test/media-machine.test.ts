// A media file's two machines (ops/media-machine.ts, docs/decisions/sync.md#media-quota): every move in a table, a
// move with no row refused, and every (cloud, device) pair shown one way: never exported unless whole here, never
// "missing" while some device has its bytes, and never a proxy in a film.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLOUD, DEVICE, moveCloud, moveDevice, shown, type CloudState, type DeviceState } from '../ops/media-machine.ts';

const clouds = Object.keys(CLOUD) as CloudState[];
const devices = Object.keys(DEVICE) as DeviceState[];

test('the tables are closed: every move names a state of the same machine', () => {
  for (const [from, to] of Object.entries(CLOUD)) for (const s of to) assert.ok(clouds.includes(s), `cloud ${from} → ${s}`);
  for (const [from, to] of Object.entries(DEVICE)) for (const s of to) assert.ok(devices.includes(s), `device ${from} → ${s}`);
});

test('a move in the table is taken, staying put is allowed, and a move with no row is refused', () => {
  for (const from of clouds) {
    for (const to of clouds) {
      if (from === to || CLOUD[from].includes(to)) assert.equal(moveCloud('clip.mp4', from, to), to);
      else assert.throws(() => moveCloud('clip.mp4', from, to), /cannot go from/);
    }
  }
  for (const from of devices) {
    for (const to of devices) {
      if (from === to || DEVICE[from].includes(to)) assert.equal(moveDevice('clip.mp4', from, to), to);
      else assert.throws(() => moveDevice('clip.mp4', from, to), /cannot go from/);
    }
  }
});

test('purged is the end; a refused upload can always go up once there is room', () => {
  assert.deepEqual(CLOUD.purged, []);
  assert.ok(CLOUD['over-quota'].includes('uploading'));
  // a copy here is dropped only to none (the cloud has it whole) or replaced by a new version
  assert.deepEqual(DEVICE.ready, ['none', 'stale']);
});

test('every pair is shown one way', () => {
  for (const cloud of [...clouds, null]) {
    for (const device of devices) {
      const v = shown(cloud, device);
      const at = `${cloud}/${device}`;
      // only a whole file here goes into a film; a proxy never does
      assert.equal(v.exports, device === 'ready', at);
      if (device === 'proxy') assert.equal(v.exports, false, at);
      // bytes another device holds are "only on A", with why; never "missing"
      if (device === 'none' && (cloud === 'over-quota' || cloud === 'local' || cloud === 'paused')) {
        assert.equal(v.phase, 'elsewhere', at);
        assert.ok(v.elsewhere, at);
      }
      if (v.phase === 'missing') assert.ok(cloud === null || cloud === 'deleted' || cloud === 'purged', at);
      if (v.phase !== 'elsewhere') assert.equal(v.elsewhere, undefined, at);
      if (v.preview === 'plays') assert.ok(device === 'ready' || device === 'proxy', at);
    }
  }
});

test('the pairs a person meets', () => {
  assert.deepEqual(shown('in-cloud', 'ready'), { phase: 'ready', preview: 'plays', exports: true });
  assert.deepEqual(shown('in-cloud', 'none'), { phase: 'coming', preview: 'waits', exports: false });
  assert.deepEqual(shown('over-quota', 'none'), { phase: 'elsewhere', elsewhere: 'over-quota', preview: 'none', exports: false });
  assert.deepEqual(shown('local', 'none'), { phase: 'elsewhere', elsewhere: 'kept', preview: 'none', exports: false });
  assert.deepEqual(shown('in-cloud', 'proxy'), { phase: 'coming', preview: 'plays', exports: false });
  assert.deepEqual(shown('over-quota', 'proxy'), { phase: 'elsewhere', elsewhere: 'over-quota', preview: 'plays', exports: false });
  assert.deepEqual(shown(null, 'none'), { phase: 'missing', preview: 'none', exports: false });
});
