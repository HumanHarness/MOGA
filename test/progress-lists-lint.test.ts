// Design lint, progress/remount: a progress indicator in a list lives on while the list changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkProgressLists } from '../scripts/progress-lists.ts';

const check = (files: Record<string, string>) =>
  checkProgressLists(Object.entries(files).map(([rel, text]) => ({ rel, text }))).map((f) => `${f.file}:${f.line} ${f.message}`);

test('a .map() that draws a progress indicator, itself or through components in this file or another, is flagged', () => {
  assert.deepEqual(
    check({
      'studio/ui/progress.tsx':
        'export function LinearProgress() { return <Canvas />; }\nexport function Ring() { const f = progressFrames(); return <Canvas />; }\n',
      'studio/features/row.tsx':
        "import { LinearProgress } from '../ui/progress';\nexport function Row(p: { e: E }) { return <View><LinearProgress /></View>; }\n",
      'studio/features/a.tsx': [
        "import { Row } from './row';",
        "import { LinearProgress, Ring } from '../ui/progress';",
        'function Card(p: { c: C }) { return <Row e={p.c} />; }',
        'export const A = () => <View>{jobs().map((j) => <LinearProgress value={() => j.done} />)}</View>;',
        'export const B = () => <View>{jobs().map((j) => <Card c={j} />)}</View>;',
        'export const C = () => <View>{jobs().flatMap((j) => [<Ring />])}</View>;',
      ].join('\n'),
    }),
    [
      'studio/features/a.tsx:4 .map() draws LinearProgress anew on every change of its list, so the bar jumps from value to value',
      'studio/features/a.tsx:5 .map() draws <Card>, which draws a progress indicator, anew on every change of its list, so the bar jumps from value to value',
      'studio/features/a.tsx:6 .flatMap() draws <Ring>, which draws a progress indicator, anew on every change of its list, so the bar jumps from value to value',
    ],
  );
});

test('a keyed <Each>, a .map() of rows with no progress, and a Row of the same name elsewhere are fine', () => {
  assert.deepEqual(
    check({
      'studio/features/row.tsx': "import { LinearProgress } from '../ui/progress';\nexport function Row() { return <LinearProgress />; }\n",
      'studio/features/b.tsx': [
        'function Row(p: { t: string }) { return <Text>{p.t}</Text>; }',
        'export const A = () => <View>{tags().map((t) => <Row t={t} />)}</View>;',
        'export const B = () => <Each of={jobs()} key={(j: J) => j.id}>{(j: () => J) => <LinearProgress value={() => j().done} />}</Each>;',
      ].join('\n'),
    }),
    [],
  );
});
