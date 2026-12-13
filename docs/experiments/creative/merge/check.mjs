import assert from 'node:assert/strict';
import './model.js';
const { ids, fields, parse, example, plan, sources, session } = globalThis.Merge;
const original = structuredClone(sources);
const request = parse(example);
assert.deepEqual(request, { framing: 'A', camera: 'B', words: 'C', music: 'D' });
assert.deepEqual(parse('d的音乐，c的文字，b的运镜，a的构图。'), request);
for (const input of ['A 的构图', example + '、B的文字', example + '、更好看', example.replace('A', 'X'), '用A或B的构图']) assert.throws(() => parse(input));
const unresolved = plan(request);
assert.deepEqual(
  unresolved.issues.map((i) => i.key),
  ['rig', 'layout'],
);
assert.equal(unresolved.scene, null);
const choices = { rig: 'bring', layout: 'words' };
const s = session();
assert.throws(() => s.create());
assert.throws(() => s.preview(request, { rig: 'bring' }));
const draft = s.preview(request, choices);
assert.equal(draft.scene.words.side, '左');
assert.equal(draft.scene.framing.side, '右');
assert.equal(draft.scene.camera.pan, 48);
assert.deepEqual(draft.scene.music, sources.D.music);
assert.deepEqual(draft.trace.camera, ['推近横移', '控制器 orbit', '轨迹 arc']);
s.cancel();
assert.throws(() => s.create());
assert.deepEqual(s.list(), []);
s.preview(request, choices);
const saved = s.create();
assert.deepEqual(saved.requested, request);
assert.deepEqual(saved.effective, request);
assert.throws(() => s.create());
assert.throws(() => {
  saved.scene.music.notes[0] = 999;
});
const alt = s.preview(request, { rig: 'fallback', layout: 'subject' });
assert.equal(alt.scene.camera.pan, 0);
assert.equal(alt.effective.camera, 'A');
assert.equal(alt.requested.camera, 'B');
assert.equal(alt.scene.framing.side, '左');
assert.notEqual(s.create().id, saved.id);
assert.deepEqual(s.list()[0], saved);
for (const framing of ids)
  for (const camera of ids)
    for (const words of ids)
      for (const music of ids) {
        const req = { framing, camera, words, music };
        const a = plan(req);
        assert.equal(a.issues.length, Number(camera === 'B' && framing !== 'B') + Number(sources[framing].framing.side === sources[words].words.side));
        for (const rig of ['bring', 'fallback'])
          for (const layout of ['words', 'subject']) {
            const b = plan(req, { rig, layout });
            assert.deepEqual(b.issues, []);
            assert.notEqual(b.scene.framing.side, b.scene.words.side);
            assert.ok(Number.isFinite(b.scene.camera.scale) && Number.isFinite(b.scene.camera.pan));
            assert.equal(b.scene.words.text, sources[words].words.text);
            assert.deepEqual(b.scene.music, sources[music].music);
            for (const k of fields) assert.ok(b.trace[k].length > 0);
          }
      }
assert.deepEqual(sources, original);
console.log('PASS · parsing, ambiguity, dependencies, cancellation, provenance, immutable sources and all 256 combinations');
