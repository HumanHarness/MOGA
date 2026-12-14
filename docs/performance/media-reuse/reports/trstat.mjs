import fs from 'node:fs';
import path from 'node:path';
const rows = fs
  .readFileSync(path.join(import.meta.dirname, process.argv[2] + '.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map(JSON.parse);
const med = (a, q = 0.5) => (a.length ? +a.sort((a, b) => a - b)[Math.ceil(a.length * q) - 1].toFixed(2) : null);
const groups = {};
for (const row of rows) {
  const [, ...items] = row.trace;
  const start = items.find((x) => x[0] === 'draw' && x[4])?.[1];
  if (!start) {
    console.log('empty', row.mode, row.i);
    continue;
  }
  const ps = items.filter((x) => x[1] >= start && x[1] < start + 6000);
  const draws = ps.filter((x) => x[0] === 'draw' && x[4] && x[3] >= 18 && x[3] < 198);
  const samples = ps.filter((x) => x[0] === 'sample');
  const runs = ps.filter((x) => x[0] === 'run');
  const counts = [
    draws.filter((x) => x[5]).length,
    new Set(draws.map((x) => x[3])).size,
    ps.filter((x) => x[0] === 'start').length || runs.length,
    samples.length - new Set(samples.map((x) => x[4])).size,
    med(samples.map((x) => x[2] - x[1])),
    Math.round(Math.max(...draws.slice(1).map((x, i) => x[1] - draws[i][1]))),
    +row.p95.toFixed(1),
    row.errors.length,
  ];
  console.log(row.mode, row.i, ...counts);
  (groups[row.mode] ??= []).push(counts);
}
for (const [name, data] of Object.entries(groups))
  console.log(
    name,
    'total',
    data[0].map((_, k) => data.reduce((a, d) => a + d[k], 0)).slice(0, 4),
    'median',
    data[0].map((_, k) => med(data.map((d) => d[k]))),
  );
