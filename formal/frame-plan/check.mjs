// Supply TLC with observations from the TypeScript planner across cut placements and source trims.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compile } from '../../core/core.ts';
import { Project } from '../../ops/project.ts';
import { compositionRevision } from '../../bench/native-render/moga/frame-plan/media.ts';
import { planFrame } from '../../bench/native-render/moga/frame-plan/plan.ts';
import { check } from '../tlc.mjs';

const tracer = path.resolve(import.meta.dirname, '../../bench/native-render/moga/frame-plan');
const reference = JSON.parse(fs.readFileSync(path.join(tracer, 'reference/plans.json'), 'utf8'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-frame-plan-tlc-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const projectDir = path.join(dir, 'project');
fs.cpSync(path.join(tracer, 'fixture'), projectDir, { recursive: true });
const project = new Project(projectDir);
const original = project.compiled({ composition: 'cut' });
const versions = [];
const doc = project.stageDoc('cut');
const tokens = project.tokensFor('cut');
for (let cut = 1; cut <= 7; cut++) {
  for (const trimFrames of [0, 1, 3]) {
    const edited = structuredClone(doc);
    edited.elements.find((e) => e.id === 'slow').end = cut + 'f';
    const fast = edited.elements.find((e) => e.id === 'fast');
    fast.start = cut + 'f';
    fast.props.in = trimFrames / original.meta.fps;
    const compiled = compile(edited, tokens);
    versions.push({ compiled, revision: compositionRevision(compiled, reference.sources) });
  }
}
assert.equal(new Set(versions.map((v) => v.revision)).size, versions.length);

function read(version, n) {
  const request = () => planFrame(version.compiled, reference.sources, version.revision, n);
  if (Number.isInteger(n) && n >= 0 && n < version.compiled.frames) return request();
  assert.throws(request, RangeError);
  return null;
}

const requests = Array.from({ length: 10 }, (_, i) => i - 1);
const plans = versions.map((v) => requests.map((n) => read(v, n)));
const retained = versions.findIndex((v) => v.revision === reference.revision);
assert.ok(retained >= 0);
assert.deepEqual(plans[retained].slice(1, -1), reference.frames);
for (const v of versions) {
  for (const n of [0.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.equal(read(v, n), null);
}
// Compare the entire plan, including HTML, parameters and transforms, after every predecessor request.
const addresses = versions.flatMap((version, i) => requests.map((frame, j) => ({ version, frame, expected: plans[i][j] })));
for (const previous of addresses) {
  for (const next of addresses) {
    read(previous.version, previous.frame);
    assert.deepEqual(read(next.version, next.frame), next.expected);
  }
}

const seq = (values) => '<<' + values.join(', ') + '>>';
function observation(plan) {
  if (plan === null) return '[ok |-> FALSE]';
  const video = plan.elements.find((e) => e.type === 'video');
  const key = plan.elements.find((e) => e.id === 'key');
  const code = plan.elements.find((e) => e.type === 'code');
  return `[ok |-> TRUE, revision |-> ${JSON.stringify(plan.revision)}, index |-> ${plan.frameIndex}, fps |-> ${plan.fps},
    layers |-> ${seq(plan.elements.map((e) => JSON.stringify(e.id)))}, src |-> ${JSON.stringify(video.src)},
    ordinal |-> ${video.sample}, pts |-> ${video.pts}, base |-> ${JSON.stringify(video.timeBase)},
    x |-> ${key.x}, opacity16 |-> ${16 * key.opacity}, codeFrame |-> ${code?.localFrame ?? -1}, green |-> ${code?.params.green ?? -1}]`;
}
for (const file of ['FramePlan.tla', 'Replay.cfg', 'StaleRevision.cfg', 'LateCut.cfg', 'Scrub.tla', 'Scrub.cfg', 'LostWake.cfg', 'RetiredReply.cfg'])
  fs.copyFileSync(path.join(import.meta.dirname, file), path.join(dir, file));
fs.writeFileSync(
  path.join(dir, 'Observations.tla'),
  `---- MODULE Observations ----\nEXTENDS Integers\nRevisionsSHA == ${seq(versions.map((v) => JSON.stringify(v.revision)))}\nObserved == ${seq(plans.map((row) => seq(row.map(observation))))}\n====\n`,
);
check(dir, 'FramePlan', { Replay: 'pass', StaleRevision: 'Address', LateCut: 'Picture' }, [
  { module: 'Scrub', expect: { Scrub: 'pass', LostWake: 'NoLostSeek', RetiredReply: 'NoRetiredPicture' } },
]);
