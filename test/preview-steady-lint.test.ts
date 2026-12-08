// Design lint, layout/preview-steady: nothing comes and goes between the preview's header and its frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkPreviewSteady } from '../scripts/preview-steady.ts';

const check = (text: string) => checkPreviewSteady([{ rel: 'studio/features/p.tsx', text }]).map((f) => `${f.line} ${f.message}`);

test('a note or a conditional between the preview panel header and its body is flagged', () => {
  assert.deepEqual(
    check(
      [
        'export const P = () => (',
        '  <Panel id={PREVIEW}>',
        '    <Toolbar />',
        '    <MediaNote />',
        '    {busy() ? <Banner /> : null}',
        '    <View class="flex-1" />',
        '  </Panel>',
        ');',
      ].join('\n'),
    ),
    [
      "4 <MediaNote> stands between the preview's header and its frame, which moves as it comes and goes",
      "5 a conditional child stands between the preview's header and its frame, which moves as it comes and goes",
    ],
  );
});

test('the header, the body, a steady note, comments and other panels are fine', () => {
  assert.deepEqual(
    check(
      [
        'export const P = () => (',
        '  <Panel id={PREVIEW}>',
        '    <Toolbar />',
        '    {/* a note */}',
        '    <CopyNote />',
        '    <View class="flex-1"><If when={x()}><Banner /></If></View>',
        '  </Panel>',
        ');',
        'export const Q = () => <Panel id={CHAT}><Banner /></Panel>;',
      ].join('\n'),
    ),
    [],
  );
});

test("the Studio's preview passes", () => {
  const rel = 'studio/features/preview.tsx';
  assert.deepEqual(checkPreviewSteady([{ rel, text: fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8') }]), []);
});
