import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { compareVersions, NOTE_LANGS, releasesSince, whatsNew, type Release } from '../studio/changelog.ts';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const log = read('../studio/changelog.json') as { versions: Release[] };
const app = read('../studio/nsh.json') as { version: string };

const r = (version: string): Release => ({ version, date: '2026-12-02', summary: { zh: version, en: version }, changes: [] });
const ALL = [r('0.2.0'), r('0.1.1'), r('0.1.0')];
const versions = (rs: Release[]) => rs.map((x) => x.version);

test('versions compare by number, not as text', () => {
  assert.equal(compareVersions('0.10.0', '0.9.0'), 1);
  assert.equal(compareVersions('0.1.0', '0.1'), 0);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
});

test('the dialog lists every version after the one last seen, up to the running one', () => {
  assert.deepEqual(versions(whatsNew(ALL, '0.1.0', '0.2.0', true)), ['0.2.0', '0.1.1']);
  assert.deepEqual(versions(whatsNew(ALL, '0.1.0', '0.1.1', true)), ['0.1.1']);
  assert.deepEqual(whatsNew(ALL, '0.2.0', '0.2.0', true), []);
  // an older build opened after a newer one shows nothing
  assert.deepEqual(whatsNew(ALL, '0.2.0', '0.1.1', true), []);
});

test('a first launch shows nothing; someone from before versions were kept sees all of them', () => {
  assert.deepEqual(whatsNew(ALL, null, '0.2.0', false), []);
  assert.deepEqual(versions(whatsNew(ALL, null, '0.1.1', true)), ['0.1.1', '0.1.0']);
  assert.deepEqual(versions(releasesSince(ALL, null, '0.2.0')), ['0.2.0', '0.1.1', '0.1.0']);
});

test('the running version has its changelog entry, newest first', () => {
  assert.equal(log.versions[0]?.version, app.version, 'add the version to studio/changelog.json before raising studio/nsh.json');
  for (let i = 1; i < log.versions.length; i++) assert.equal(compareVersions(log.versions[i - 1]!.version, log.versions[i]!.version), 1);
  for (const v of log.versions) {
    assert.match(v.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(v.changes.length && v.changes.every((c) => c.zh && c.en), `${v.version}: every change in zh and en`);
  }
});

test('from 0.2.0 on, a release is written in every Studio language', () => {
  for (const v of log.versions.filter((x) => compareVersions(x.version, '0.2.0') >= 0))
    for (const [i, t] of [v.summary, ...v.changes].entries())
      for (const lang of NOTE_LANGS) assert.ok(t[lang]?.trim(), `${v.version}: ${i ? `change ${i}` : 'summary'} has no ${lang}`);
});
