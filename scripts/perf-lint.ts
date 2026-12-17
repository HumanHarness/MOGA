// Design lint, perf/*: the Studio stays fluid only while what is expensive is asked for a bounded number of times. On
// 2026-12-08 the feedback toolbar asked for 34 stills on every drag of its start chip (#813), and the crop tool asked
// for two timelines of the whole film on every move (#816): each a frame drawn by a stage, which in WebKit shares the
// UI's thread, and each a picture kept in memory. The UI fuzz and budget (scripts/ui-fuzz.ts, scripts/ui-budget.ts)
// catch that in a browser; these rules catch it as the code is written. The rules:
//   perf/expensive-gate  a call that draws frames (`op('still' | 'export_frame' | 'cut_still' | 'sheet' | 'preview' | 'render' | 'look')`)
//                        says on the line above, or the one before, what bounds it: `// perf: once per <key>` (a cache
//                        that asks each key once), `// perf: at rest` (only once the hand has let go: working(), a
//                        rest timer), `// perf: background` (the background queue, studio/background.ts later/ask, one
//                        at a time while the Studio is quiet) or `// perf: on click` (a person's own action, once).
//                        A new call either has a gate or names it, which a review can check
//   perf/move-network    a handler of an event that fires many times a second (pointer, mouse or touch moves, wheel,
//                        scroll, resize, drag over, layout) calls no `fetch` or `op` itself: it keeps the value and asks
//                        once the hand rests or lets go
import fs from 'node:fs';
import path from 'node:path';

export type PerfFinding = { rule: string; file: string; line?: number; message: string; fix: string };
type File = { rel: string; text: string };

/** Operations that draw frames with a stage: each one is a whole page painted, and its picture kept. */
export const EXPENSIVE = ['still', 'export_frame', 'cut_still', 'sheet', 'preview', 'render', 'look'];
/** The gates a perf comment may name. */
export const GATES = ['once per', 'at rest', 'background', 'on click'];

const lineOf = (s: string, i: number) => s.slice(0, i).split('\n').length;

export function checkExpensiveGates(files: File[]): PerfFinding[] {
  const call = new RegExp(`\\b(?:op|rpc)(?:<[^>()]*(?:<[^>()]*>[^>()]*)*>)?\\(\\s*['"](${EXPENSIVE.join('|')})['"]`, 'g');
  const out: PerfFinding[] = [];
  for (const f of files) {
    const lines = f.text.split('\n');
    for (let m; (m = call.exec(f.text));) {
      const line = lineOf(f.text, m.index);
      // the call's own line and the two above it
      const near = lines.slice(Math.max(0, line - 3), line).join('\n');
      const tag = /\/\/\s*perf:\s*(.*)/.exec(near)?.[1] ?? null;
      if (tag && GATES.some((g) => tag.startsWith(g))) continue;
      out.push({
        rule: 'perf/expensive-gate',
        file: f.rel,
        line,
        message: tag ? `'${m[1]}' names no known gate ("perf: ${tag.trim()}")` : `'${m[1]}' draws frames with nothing saying what bounds it`,
        fix: `Ask it through a gate and name it on the line above: // perf: ${GATES.join(' | ')} (scripts/perf-lint.ts).`,
      });
    }
  }
  return out;
}

/** The text from the `(` or `{` at `open` to its match. */
function span(s: string, open: number): string {
  let depth = 0;
  for (let j = open; j < s.length; j++) {
    if (s[j] === '(' || s[j] === '{') depth++;
    else if ((s[j] === ')' || s[j] === '}') && --depth === 0) return s.slice(open, j + 1);
  }
  return s.slice(open);
}

const MOVES =
  /\bon(?:(?:Pointer|Mouse|Touch)Move|Wheel|Scroll|Layout|DragOver|Drag)\s*=\s*\{|addEventListener\??\.?\(\s*['"](?:pointermove|mousemove|touchmove|wheel|scroll|resize|dragover|drag)['"]\s*,/g;

export function checkMoveHandlers(files: File[]): PerfFinding[] {
  const out: PerfFinding[] = [];
  for (const f of files) {
    MOVES.lastIndex = 0;
    for (let m; (m = MOVES.exec(f.text));) {
      // the JSX attribute's braces, or the whole addEventListener(…) call
      const handler = span(f.text, m[0].endsWith('{') ? m.index + m[0].length - 1 : m.index + m[0].indexOf('('));
      if (!/\bfetch\(|\b(?:op|rpc)(?:<[^>()]*>)?\(/.test(handler)) continue;
      out.push({
        rule: 'perf/move-network',
        file: f.rel,
        line: lineOf(f.text, m.index),
        message: 'a handler of an event that fires many times a second calls the network',
        fix: 'Keep the value as it moves and ask once the hand rests or lets go (a rest timer, pointerup).',
      });
    }
  }
  return out;
}

const UI_DIRS = ['studio', 'web/src'];

export function checkPerf(repo: string): PerfFinding[] {
  const code: File[] = [];
  const walk = (d: string) => {
    if (!fs.existsSync(path.join(repo, d))) return;
    for (const e of fs.readdirSync(path.join(repo, d), { withFileTypes: true })) {
      const rel = path.posix.join(d, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && !['node_modules', 'dist', 'test'].includes(e.name)) walk(rel);
      } else if (/\.(m?js|tsx?)$/.test(e.name) && !/\.test\./.test(e.name)) code.push({ rel, text: fs.readFileSync(path.join(repo, rel), 'utf8') });
    }
  };
  UI_DIRS.forEach(walk);
  return [...checkExpensiveGates(code), ...checkMoveHandlers(code)];
}
