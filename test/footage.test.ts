// The footage pack (examples/footage, the @moga/footage bundle): one shader component draws every clip, each clip has
// a ten-second composition that renders it, the library folder files each rendered clip with the guide, the guide
// names every clip, and the shaders loop on the phase alone (no clock, no random source).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkSchema } from '../ops/components.ts';
import { REPO } from '../ops/project.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { PACKS } from '../scripts/official-package.ts';

const DIR = path.join(REPO, 'examples/footage');
const pack = PACKS.footage!;
const clips = Object.keys(pack.renders ?? {});

test('six clips, each with a composition that renders it for ten seconds at 1080p', () => {
  assert.equal(clips.length, 6);
  const schema = checkSchema('footage-shot', JSON.parse(fs.readFileSync(path.join(DIR, 'components/footage-shot/schema.json'), 'utf8')));
  assert.deepEqual([...(schema.properties.shot as { enum: string[] }).enum].sort(), [...clips].sort());
  const schemaDefault = JSON.stringify((schema.properties.shot as { default: string }).default); // not written in a film
  for (const c of clips) {
    assert.equal(pack.renders![c], `media/footage/${c}.mp4`);
    const [root] = parseTsx(fs.readFileSync(path.join(DIR, 'compositions', `${c}.tsx`), 'utf8')).root;
    assert.deepEqual([root!.attrs.width, root!.attrs.height, root!.attrs.fps, root!.attrs.duration], ['{1920}', '{1080}', '{30}', '{10}']);
    const [shot] = root!.children;
    assert.deepEqual([shot!.attrs.shot ?? schemaDefault, shot!.attrs.duration], [`"${c}"`, '{10}']);
  }
});

test('the library folder files every clip and the guide, and the guide names every clip', () => {
  const lib = JSON.parse(fs.readFileSync(path.join(DIR, 'library/folders.json'), 'utf8'));
  assert.deepEqual(Object.keys(lib.items).sort(), [...clips.map((c) => `media:media/footage/${c}.mp4`), 'skill:footage'].sort());
  assert.ok(Object.values(lib.items).every((f) => f === pack.folder));
  const guide = fs.readFileSync(path.join(DIR, 'skills/footage/SKILL.md'), 'utf8');
  for (const c of clips) assert.match(guide, new RegExp(`\`${c}\\.mp4\``));
  assert.ok(fs.existsSync(path.join(DIR, pack.cover!)));
});

test('every shot is a function of the loop phase alone', () => {
  const src = fs.readFileSync(path.join(DIR, 'components/footage-shot/component.ts'), 'utf8');
  assert.doesNotMatch(src, /Math\.random|Date\.now|performance\.now/);
  // the shaders see time only as uA, the phase; uT (seconds) would run past the loop
  assert.doesNotMatch(src.replace(/^.*\/\/.*$/gm, ''), /\buT\b/);
  // uA runs once round per loop: from t modulo the loop, over the loop, times 2π
  assert.match(src.replace(/[()\s]/g, ''), /uA:t%loop\+loop%loop\/loop\*Math\.PI\*2/);
});
