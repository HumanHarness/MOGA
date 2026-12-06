// Moves MOGA Hub's public projects into the Marketplace as project packages (hub/move-projects.ts, migration 0010), once
// the Hub that has it is deployed and the migration applied. It runs as MOGA: a person who runs the Hub signed in here
// (hub_sign_in; the Hub records who moved them), or MOGA_HUB_TOKEN for a local Hub.
//
//   node scripts/hub-move-projects.ts           says what would move and what stays, with why (nothing changes)
//   node scripts/hub-move-projects.ts --apply   moves them
//
// Run it again any time: a project that moved is not public any more, so only the ones left are looked at.
import { actAsMoga, authed, call } from '../ops/hub.ts';

actAsMoga();
const apply = process.argv.includes('--apply');
const body = await call<{
  moved?: { project: string; title: string; name: string; files: number; media: number }[];
  skipped?: { project: string; title: string; why: string }[];
}>(`/v1/admin/move-projects${apply ? '' : '?dry=1'}`, { method: 'POST', headers: authed() });
for (const m of body.moved ?? []) console.log(`${apply ? 'moved' : 'would move'} ${m.title} → ${m.name} (${m.files} files, ${m.media} kept as chunks)`);
for (const s of body.skipped ?? []) console.log(`stays: ${s.title} (${s.project}): ${s.why}`);
console.log(`${body.moved?.length ?? 0} ${apply ? 'moved' : 'to move'}, ${body.skipped?.length ?? 0} staying${apply ? '' : '; run with --apply to move them'}`);
