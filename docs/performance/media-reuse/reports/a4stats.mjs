import fs from 'node:fs';
import path from 'node:path';
const pct = (values, x) => values.slice().sort((a, b) => a - b)[Math.ceil(values.length * x) - 1];
const r = (x) => Math.round(100 * x) / 100;
const root = import.meta.dirname;
for (const label of process.argv.slice(2)) {
  const rows = fs
    .readFileSync(path.join(root, label + '.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x));
  const res = {};
  for (const m of ['off', 'on']) {
    const sample = rows.filter((x) => x.mode === m);
    const play = sample.flatMap((x) => x.secLate ?? []);
    const sum = (a, k) => a.reduce((s, v) => s + v[k], 0);
    const steady = play.filter((x) => x[0] > 2);
    const inputs = sample.flatMap((x) => x.lat);
    const demands = sample.flatMap((x) => x.demands ?? []).filter((d) => d[1]);
    res[m] = {
      p95s: sample.map((x) => r(x.p95)),
      count: inputs.length,
      p95: r(pct(inputs, 0.95)),
      max: r(Math.max(...inputs)),
      late: [sum(play, 2), sum(play, 1)],
      steady: [sum(steady, 2), sum(steady, 1)],
      busy: demands.length,
      paths: sum(demands, 2),
      jobs: sample.map((x) => x.readings.map((t) => sum(t, 2))),
      long: sum(sample, 'long'),
      errors: sample.flatMap((x) => x.errors),
    };
  }
  const delta = res.on.p95s.map((v, i) => r(v - res.off.p95s[i]));
  console.log(label, JSON.stringify({ ...res, delta, median: r(pct(delta, 0.5)) }));
}
