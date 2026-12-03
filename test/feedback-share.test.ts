// Sharing a piece of feedback (FR12): the conversation that came before it, and its frame with what was framed boxed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { boxed, sessionBefore } from '../ops/registry/feedback-share.ts';
import type { Chat } from '../agent/chat.ts';

const chat = (id: string, composition: string | undefined, ats: string[]): Chat => ({
  id,
  title: id,
  engine: 'api',
  ...(composition ? { composition } : {}),
  createdAt: ats[0]!,
  messages: ats.map((at, k) => ({
    id: `${id}${k}`,
    role: k % 2 ? 'agent' : 'user',
    text: `${id} ${k}`,
    at,
    ...(k % 2 ? { tools: [{ name: 'edit_elements', input: { id: 'logo' }, ok: true }] } : {}),
  })),
});

test('the conversation before a piece of feedback: the one on its composition that spoke last, up to that moment', () => {
  const chats = [
    chat('cold', 'teaser', ['2026-12-01T10:00:00Z', '2026-12-01T10:01:00Z']),
    chat('warm', 'teaser', ['2026-12-03T09:00:00Z', '2026-12-03T09:01:00Z', '2026-12-03T11:00:00Z']),
    chat('other', 'endcard', ['2026-12-03T09:30:00Z']),
  ];
  const s = sessionBefore(chats, { composition: 'teaser', createdAt: '2026-12-03T10:00:00Z' })!;
  assert.equal(s.chat, 'warm');
  // what was said after the feedback is not part of what led to it
  assert.deepEqual(
    s.messages.map((m) => m.text),
    ['warm 0', 'warm 1'],
  );
  assert.deepEqual(s.messages[1]!.tools, [{ name: 'edit_elements', ok: true, input: '{"id":"logo"}' }]);
  assert.equal(sessionBefore(chats, { composition: 'teaser', createdAt: '2026-11-01T00:00:00Z' }), null);
});

test('the frame shows what was framed: a box on its edge, the inside left as it was', () => {
  const img = new PNG({ width: 40, height: 30 });
  img.data.fill(255);
  const out = PNG.sync.read(boxed(PNG.sync.write(img), { x: 10, y: 5, w: 20, h: 15 }));
  const at = (x: number, y: number) => [...out.data.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 3)];
  assert.deepEqual(at(10, 5), [0x67, 0x50, 0xa4]);
  assert.deepEqual(at(20, 12), [255, 255, 255]);
  assert.deepEqual(at(2, 2), [255, 255, 255]);
});
