// Half a year of sample time in the MOGA home's activity log, for the start screen's pictures and tests: editing on
// most weekdays, more lately, conversations with the AI beside it, a few weeks off, and the last days in a row.
//   MOGA_HOME=<dir> node scripts/activity-seed.ts   (with scripts/usage-seed.ts for the tokens), then serve with it
import { recordActivity } from '../ops/usage.ts';

let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const projects = ['Tobs 宣传片', 'MOGA launch', '新品发布'];
const now = new Date();
for (let day = 180; day >= 0; day--) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day, 10);
  const weekend = d.getDay() === 0 || d.getDay() === 6;
  // a fortnight off in the summer, the odd quiet day, and every one of the last five days
  const off = (day > 120 && day < 135) || (day > 5 && rand() < (weekend ? 0.7 : 0.25));
  if (off) continue;
  const lately = 1 + (180 - day) / 120;
  const edit = Math.round((20 + rand() * 120) * lately) * 60;
  const chat = Math.round(edit * (0.2 + rand() * 0.4));
  const project = projects[Math.floor(rand() * projects.length)]!;
  recordActivity({ kind: 'edit', seconds: Math.min(edit, 4 * 3600), project, at: d.toISOString() });
  recordActivity({ kind: 'chat', seconds: chat, project, at: new Date(+d + 3600e3).toISOString() });
}
console.log('wrote sample activity to the MOGA home');
