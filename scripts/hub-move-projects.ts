// Moves MOGA Hub's public projects into the Marketplace as project packages (hub/move-projects.ts, migration 0010), once
// the Hub that has it is deployed and the migration applied. MOGA's admin token (MOGA_HUB_TOKEN) is needed.
//
//   node scripts/hub-move-projects.ts           says what would move and what stays, with why (nothing changes)
//   node scripts/hub-move-projects.ts --apply   moves them
//
// Run it again any time: a project that moved is not public any more, so only the ones left are looked at.
const hub = (process.env.MOGA_HUB_URL ?? 'https://hub.trymoga.app').replace(/\/$/, '');
const token = process.env.MOGA_HUB_TOKEN;
if (!token) throw new Error("MOGA_HUB_TOKEN (MOGA's admin token) is needed to move public projects");
const apply = process.argv.includes('--apply');
const res = await fetch(`${hub}/v1/admin/move-projects${apply ? '' : '?dry=1'}`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
const body = (await res.json()) as {
  error?: string;
  moved?: { project: string; title: string; name: string; files: number; media: number }[];
  skipped?: { project: string; title: string; why: string }[];
};
if (!res.ok) throw new Error(body.error ?? `the Hub answered ${res.status}`);
for (const m of body.moved ?? []) console.log(`${apply ? 'moved' : 'would move'} ${m.title} → ${m.name} (${m.files} files, ${m.media} kept as chunks)`);
for (const s of body.skipped ?? []) console.log(`stays: ${s.title} (${s.project}): ${s.why}`);
console.log(`${body.moved?.length ?? 0} ${apply ? 'moved' : 'to move'}, ${body.skipped?.length ?? 0} staying${apply ? '' : '; run with --apply to move them'}`);
