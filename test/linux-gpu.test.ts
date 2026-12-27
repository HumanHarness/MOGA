import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { vaapiNode } from '../ops/linux-gpu.ts';

const vaapi = { MOGA_HWDEC: 'vaapi' };

test('a VA-API proxy is encoded on the Intel or AMD GPU, whatever its render node, and never on NVIDIA', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-drm-'));
  const drm = path.join(root, 'drm');
  const gpu = (node: string, driver: string) => {
    const at = path.join(root, 'drivers', driver);
    fs.mkdirSync(at, { recursive: true });
    fs.mkdirSync(path.join(drm, node, 'device'), { recursive: true });
    fs.symlinkSync(at, path.join(drm, node, 'device', 'driver'), 'junction');
  };
  assert.equal(vaapiNode(drm, vaapi), undefined, 'no GPU at all');
  // a laptop's NVIDIA GPU listed first, its Intel one second
  gpu('renderD128', 'nvidia');
  fs.mkdirSync(path.join(drm, 'renderD130'));
  assert.equal(vaapiNode(drm, vaapi), undefined);
  gpu('renderD129', 'i915');
  assert.equal(vaapiNode(drm, vaapi), '/dev/dri/renderD129');
  assert.equal(vaapiNode(drm, { ...vaapi, LIBVA_DRIVER_NAME: 'nvidia' }), undefined, "libva is told to load NVIDIA's driver");
  assert.equal(vaapiNode(drm, {}), undefined, 'nobody asked for it');
  fs.rmSync(root, { recursive: true });
});
