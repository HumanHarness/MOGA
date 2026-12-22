// Stands in for an agent in the Studio's tour test (studio/test/agent-tour.test.tsx): each time a new Studio window
// says it is on the project (presence), sends it a tour through show_in_studio, as an agent's call would.
//   node scripts/tour-send.ts studio/test/agent-tour.json [--port 8790] [--for 600]
import fs from 'node:fs';

const arg = (k: string, d: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1]! : d);
const tour = JSON.parse(fs.readFileSync(process.argv[2]!, 'utf8'));
const base = `http://127.0.0.1:${arg('--port', '8790')}/api/ops`;
const op = async (name: string, input: unknown) => {
  const r = await fetch(`${base}/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  const j = (await r.json()) as { ok: boolean; result?: unknown; error?: string };
  if (!j.ok) throw new Error(`${name}: ${j.error}`);
  return j.result;
};
const windows = async () => new Set(((await op('presence', {})) as { id: string; kind: string }[]).filter((p) => p.kind === 'person').map((p) => p.id));

const seen = await windows();
const end = Date.now() + Number(arg('--for', '600')) * 1000;
while (Date.now() < end) {
  const now = await windows();
  if ([...now].some((w) => !seen.has(w))) {
    // the window is up; give it a moment to open its event stream
    await new Promise((r) => setTimeout(r, 1500));
    await op('show_in_studio', { tour });
    console.log(`sent "${tour.title}" to ${[...now].filter((w) => !seen.has(w)).join(', ')}`);
    for (const w of now) seen.add(w);
  }
  await new Promise((r) => setTimeout(r, 300));
}
