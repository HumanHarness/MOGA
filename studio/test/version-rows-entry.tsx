// A test-only entry: the whole project's versions, read again when the test says, with nothing new in them (`same`) or
// with one more made (`newer`).
import { mount, View } from 'nsh';
import type { Commit } from '../api';
import { ProjectVersions } from '../features/history';
import { versions } from '../store';
import { Button } from '../ui/button';

const read = (made: number) =>
  Array.from({ length: made }, (_, i) => ({
    id: `v${i}`,
    parent: i ? `v${i - 1}` : null,
    at: '2026-12-24T00:00:00.000Z',
    author: { kind: 'person', surface: 'studio' },
    op: 'snapshot',
    message: `version ${i}`,
    changes: [{ path: 'compositions/teaser.tsx' }],
  })).reverse() as unknown as Commit[];
versions.set(read(6));

mount(() => (
  <View class="flex-1">
    <Button label="same" onPress={() => versions.set(read(6))} testID="same" />
    <Button label="newer" onPress={() => versions.set(read(7))} testID="newer" />
    <ProjectVersions />
  </View>
));
