import assert from 'node:assert/strict';
import test from 'node:test';
import { listedSample, searchSample } from '../studio/features/listed-sample.ts';

test('an exhaustive project list answers the sample question even on a Hub without samples', () => {
  const name = '@moga/sample';
  const english = { name: name + '-en' };
  const projects = [{ name: '@moga/uat-orbit-project' }];
  assert.equal(listedSample(projects, name, false, false), null);
  assert.equal(listedSample([], name, false, false), null);
  assert.equal(listedSample([english], name, false, false), null);
  assert.equal(listedSample([english], english.name, true, false), english);
  assert.equal(listedSample(projects, name, true, false), undefined);
  assert.equal(listedSample(projects, name, false, true), undefined);
});

test('the fallback accepts only the exact project, including beyond the first page', async () => {
  const name = '@moga/sample';
  const pages = [{ name: name + '-en' }, { name }];
  const offsets: number[] = [];
  const read = async (offset: number) => {
    offsets.push(offset);
    return pages.slice(offset, offset + 1);
  };
  assert.equal(await searchSample(name, 1, read), pages[1]);
  assert.deepEqual(offsets, [0, 1]);
  assert.equal(await searchSample('missing', 1, read), null);
});
