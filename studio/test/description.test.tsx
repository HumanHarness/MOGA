import { expect, open, test } from 'nsh/test';

const at = (project: string, name: string) => `http://127.0.0.1:8790/p/${project}/api/ops/${name}`;
const ref = 'asset:card';
const row = { kind: 'asset', name: 'card', title: 'Card', folder: '', detail: '', tags: [], described: 'Original' };
const listing = { body: { ok: true, result: { folder: '', items: [row], folders: [], tags: [], counts: {} } } };

for (const [action, draft, reply] of [
  ['saves', '  A red card  ', { ok: true, result: { ref, description: { text: 'A red card', of: 'hash', at: '2026-12-11T00:00:00Z' } } }],
  ['clears', '', { ok: true, result: { ref, removed: true } }],
  ['reports a failed edit to', 'Missing card', { ok: false, error: 'Missing asset', ref: 'E-1234' }],
] as const)
  test(`the library ${action} the description in the window that submitted it`, async () => {
    const app = await open('./description-entry.tsx', {
      width: 800,
      height: 640,
      locale: 'en',
      network: {
        ['POST ' + at('author', 'describe')]: { delay: 1000, body: reply },
        ['POST ' + at('author', 'browse')]: listing,
        ['POST ' + at('other', 'browse')]: listing,
      },
    });
    const calls = (project: string, name: string) => app.requests().filter((r) => r.url === at(project, name));
    const field = 'id:describe-field-card';
    await app.press('id:tags-card');
    await app.waitFor(field);
    expect(app.value(field)).toBe('Original');
    await app.clear(field);
    if (draft) await app.type(field, draft);
    const before = calls('author', 'browse').length;
    const elsewhere = calls('other', 'browse').length;
    await app.submit(field);
    await app.keyboard.press('f6');
    if (reply.ok) await app.waitUntil(() => calls('author', 'browse').length > before);
    else {
      await app.waitFor('text:Could not save the description: Missing asset');
      expect(app.shows('text:E-1234')).toBe(true);
      expect(calls('author', 'browse').length).toBe(before);
    }
    expect(calls('author', 'describe').map((r) => r.body)).toEqual([JSON.stringify({ ref, text: draft.trim() })]);
    expect(calls('other', 'describe').length).toBe(0);
    expect(calls('other', 'browse').length).toBe(elsewhere);
    expect(app.shows('text:Other window: clear')).toBe(true);
  });
