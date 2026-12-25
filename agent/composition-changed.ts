// What changed in a composition since the agent last had it (DP8), out of the two texts compositionNow gave it
// (agent/composition-index.ts): only the lines that changed, so a long conversation does not carry the film again.

/** The lines of `a` that are gone (-) and of `b` that are new (+), in the order they stand, each run of them with the
 * index in `b` where it is. Lines are matched in order (a longest common run), so a line that also stands elsewhere,
 * as `y={640}` does in many elements, still counts as gone. */
function runs(a: string[], b: string[]): { at: number; lines: string[] }[] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  // how many lines x from i and y from j have in common
  const common = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--) common[i][j] = x[i] === y[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  const out: { at: number; lines: string[] }[] = [];
  let run: { at: number; lines: string[] } | undefined;
  for (let i = 0, j = 0; i < x.length || j < y.length;) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      run = undefined;
      i++;
      j++;
      continue;
    }
    if (!run) out.push((run = { at: head + j, lines: [] }));
    if (j >= y.length || (i < x.length && common[i + 1][j] >= common[i][j + 1])) run.lines.push('- ' + x[i++].trim());
    else run.lines.push('+ ' + y[j++].trim());
  }
  return out;
}

const indent = (l: string) => l.length - l.trimStart().length;

/** The element whose tag the line at `at` stands in, as `Rect id="cta"`; '' on a line that opens one or is in none. */
function elementAt(lines: string[], at: number): string {
  const line = lines[Math.min(at, lines.length - 1)];
  if (/^\s*</.test(line)) return '';
  for (let k = at - 1; k >= 0; k--) {
    if (indent(lines[k]) >= indent(line)) continue;
    const tag = /^\s*<([A-Z]\w*)/.exec(lines[k])?.[1];
    if (!tag) return '';
    for (const l of lines.slice(k)) {
      const id = /\bid="[^"]+"/.exec(l)?.[0];
      if (id) return `${tag} ${id}`;
      if (/^\s*\/?>/.test(l)) break;
    }
    return tag;
  }
  return '';
}

/** What changed in a composition between two texts of it: '' when nothing did. In TSX each run of changed lines comes
 * under the element it is in; in the index of a JSON one, a changed layer's two lines come together. */
export function compositionChanged(name: string, before: string, now: string): string {
  if (now === before) return '';
  const a = before.split('\n');
  const b = now.split('\n');
  const out: string[] = [];
  if (b[0].includes(' format="tsx"')) {
    let last = '';
    for (const r of runs(a, b)) {
      const el = elementAt(b, r.at);
      if (el && el !== last) out.push(`in ${el}:`);
      last = el;
      out.push(...r.lines);
    }
  } else {
    const key = (l: string) => l.trim().split(' ')[0];
    const gone = a.filter((l) => !b.includes(l));
    for (const l of b.filter((x) => !a.includes(x))) {
      const was = gone.findIndex((g) => key(g) === key(l));
      if (was >= 0) out.push('- ' + gone.splice(was, 1)[0].trim());
      out.push('+ ' + l.trim());
    }
    out.push(...gone.map((g) => '- ' + g.trim()));
  }
  return `<composition-changed name="${name}" since="your last turn">\n${out.join('\n')}\n</composition-changed>`;
}
