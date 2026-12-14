// Measure the actual slot equality relation, including coalescing, without building wgpu.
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

// Only the serde derive needs an external crate. Keep the constructors, Eq, Hash and layout together.
const types = section('../../engine/src/gpu/targets.rs', '#[derive(', 'pub(super) struct Surface').replace(', serde::Serialize', '');
const bounds = section('../../engine/src/gpu.rs', 'fn inflate(', '/// What a draw covers');
const rust = `mod targets {
    use std::collections::{HashMap, HashSet};
    ${bounds}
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
const profiles = execFileSync(bin, { encoding: 'utf8' })
  .trim()
  .split(/\r?\n/)
  .map((line) => {
    const [frame, rows] = JSON.parse(line);
    assert.equal(rows.length, 3);
    const layers = rows.map((row) => {
      assert.equal(row.length, 3);
      return seq(row.map(([slot, scratch]) => `[slot |-> ${slot}, scratch |-> ${scratch}]`));
    });
    return `[frame |-> ${frame}, layers |-> ${seq(layers)}]`;
  });
assert.equal(profiles.length, 2);
fs.writeFileSync(path.join(dir, 'Observed.tla'), `---- MODULE Observed ----\nProfiles == {\n${profiles.join(',\n')}\n}\n====\n`);
for (const name of ['Slots.tla', 'Slots.cfg', 'Mask.cfg', 'Scratch.cfg']) fs.copyFileSync(path.join(here, name), path.join(dir, name));
check(dir, 'Slots', { Slots: 'pass', Mask: 'LiveSlotsDistinct', Scratch: 'LiveSlotsDistinct' });
