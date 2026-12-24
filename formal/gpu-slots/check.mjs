// Measure slot equality and sibling admission without building wgpu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = import.meta.dirname;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-gpu-slots-'));
if (process.argv.includes('--keep')) console.log('Model and observed slots in ' + dir);
else process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const source = (file) => fs.readFileSync(path.resolve(here, file), 'utf8');
function section(file, start, end) {
  const text = source(file);
  const first = text.indexOf(start);
  const last = text.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `Review the GPU slot probe against ${file}. Expected ${start} through ${end}`);
  return text.slice(first, last);
}

// Keep the real enum and slot layout, omitting serde (derive and field attributes) so the probe still builds with rustc alone.
const blendSpace = section('../../engine/format/src/scene.rs', 'pub enum BlendSpace {', '\n}') + '\n}';
const types = section('../../engine/src/gpu/targets.rs', '#[derive(', 'pub(crate) struct Surface')
  .replace(', serde::Serialize', '')
  .replace(/#\[serde\([^\]]*\)\]\s*/g, '');
// A target names the layer cache's request; the probe lays out only stack layers, so it is always None there.
const cachedLayer = section('../../engine/src/layer_cache.rs', '#[derive(Clone, Copy, Debug, PartialEq, Eq)]\npub struct CachedLayer', '\n}') + '\n}';
const fits = section('../../engine/src/gpu/batch.rs', 'fn fits(', '\n}') + '\n}';
const bounds = section('../../engine/src/gpu.rs', 'fn union(', '/// What a draw covers');
const rust = `mod layer_cache {
    ${cachedLayer}
}
mod targets {
    use std::collections::{HashMap, HashSet};
    #[derive(Clone, Copy, Default, PartialEq)]
    ${blendSpace}
    ${bounds}
    ${fits}
    ${types}
    fn plan(targets: &mut [Target]) { layout(targets${types.includes('budget_percent: u32') ? ', 100' : ''}); }
    ${source('probe.rs')}
}
fn main() { targets::observe(); }`;
const file = path.join(dir, 'probe.rs');
const bin = path.join(dir, process.platform === 'win32' ? 'probe.exe' : 'probe');
fs.writeFileSync(file, rust);
execFileSync('rustc', ['--edition=2024', file, '-o', bin], { stdio: 'inherit' });

const seq = (values) => '<<' + values.join(', ') + '>>';
const observations = execFileSync(bin, { encoding: 'utf8' })
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
const [rectangles, runs] = observations.pop();
assert.ok(
  runs.some((run) => run.length === 4),
  'The probe must exercise a batch of four siblings',
);
const profiles = observations.map(([frame, rows]) => {
  assert.equal(rows.length, 3);
  const layers = rows.map((row) => {
    assert.equal(row.length, 3);
    return seq(row.map(([slot, scratch]) => `[slot |-> ${slot}, scratch |-> ${scratch}]`));
  });
  return `[frame |-> ${frame}, layers |-> ${seq(layers)}]`;
});
assert.equal(profiles.length, 3);
const observed = `---- MODULE Observed ----
Profiles == {
${profiles.join(',\n')}
}
Rectangles == ${seq(rectangles.map(seq))}
Runs == {${runs.map(seq).join(', ')}}
====
`;
fs.writeFileSync(path.join(dir, 'Observed.tla'), observed);
for (const name of ['Slots.tla', 'Slots.cfg', 'Mask.cfg', 'Scratch.cfg', 'Batch.tla', 'Batch.cfg', 'Overlap.cfg']) {
  fs.copyFileSync(path.join(here, name), path.join(dir, name));
}
check(dir, 'Slots', { Slots: 'pass', Mask: 'LiveSlotsDistinct', Scratch: 'LiveSlotsDistinct' }, [
  { module: 'Batch', expect: { Batch: 'pass', Overlap: 'DisjointPixels' } },
]);
