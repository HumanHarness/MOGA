// Design lint, sched/*: memory, cores, video memory and cache disk are taken from an account, never sized by the part
// that uses them (docs/decisions/resources.md, #2100). Before this rule each part that decoded, baked, transcribed or
// cached sized itself from the whole machine: the engine's decoding turns, its rayon pool, libav per clip and particles
// per frame each took every core, each agent's MCP server counted on the whole memory budget, and each cache kept its own
// share of the disk. A new feature that does the same goes unseen until two of them run at once. So:
//   sched/account  in TypeScript (the kernel, the Studio, the web version) and in the engine's Rust (engine/src,
//                  engine/format/src, the Studio's native extension), starting a worker or a thread, reading the
//                  machine's cores or memory, making a semaphore or running more than one at a time, starting an engine
//                  or ffmpeg process, and naming a budget (a constant named BUDGET, AHEAD, GIB or MIB, or
//                  in Rust KEEP, or ending in one of them after an underscore) happen
//                  in an account module (ACCOUNT_MODULES) or under a note on the line itself or one of the two above:
//                    // sched: <class> via <account>   the work's class (CLASSES) and the account it takes from (ACCOUNTS)
//                    // sched: exempt <why>            holds nothing worth counting (a thread that only waits on a pipe)
//                  What was there before the rule is counted per file in design/sched.json and may only go down
//                  (`pnpm design` lowers the counts).
import fs from 'node:fs';
import path from 'node:path';

/** Priority classes, highest first: a higher class may make a lower one give back, never the other way round. */
export const CLASSES = ['now', 'ahead', 'asked', 'later', 'upkeep'] as const;

/** The accounts a part may take from, by the name a note gives them, and the module that keeps each. */
export const ACCOUNTS: Record<string, string> = {
  memory: 'ops/memory-lease.ts',
  jobs: 'ops/proxy-jobs.ts',
  disk: 'ops/disk-budget.ts',
  turns: 'engine/src/media/ahead.rs',
  places: 'engine/src/media/places.rs',
  cores: 'engine/src/media/cpu.rs',
  ledger: 'engine/src/memory.rs',
};

/** Modules that are accounts, or decide them: what they size is the account itself. */
export const ACCOUNT_MODULES = new Set([
  'ops/memory.ts',
  'ops/memory-lease.ts',
  'ops/memory-ledger.ts',
  'ops/cores.ts',
  'ops/disk-budget.ts',
  'ops/proxy-jobs.ts',
  'engine/src/parallel.rs',
  'engine/src/media/cpu.rs',
  'engine/src/media/ahead.rs',
  'engine/src/media/places.rs',
  'engine/src/memory.rs',
]);

export const TS_DIRS = ['core', 'runtime', 'ops', 'cli', 'mcp', 'server', 'agent', 'studio', 'hub', 'web'];
export const RUST_DIRS = ['engine/src', 'engine/format/src', 'studio/ext/moga-native/src'];

type Pattern = { what: string; re: RegExp };
/** A budget's name: the whole name ends in what it bounds (`AHEAD_BYTES`, `PAGE_BUDGET`, `KEEP`, `PROXY_GIB`). */
const budgetName = (ends: string) => String.raw`(?:[A-Z][A-Z0-9_]*_)?(?:${ends})`;

export const TS_PATTERNS: Pattern[] = [
  { what: 'starts a worker', re: /\bnew\s+(?:Shared)?Worker\s*\(/g },
  { what: "reads the machine's cores or memory", re: /\b(?:availableParallelism|hardwareConcurrency|deviceMemory|totalmem|freemem)\b|\bos\.cpus\s*\(/g },
  { what: 'makes a semaphore', re: /\bSemaphore\.make(?:Unsafe)?\s*\(/g },
  { what: 'runs more than one at a time', re: /\bconcurrency\s*:\s*(?!1\b)[^\s,}]/g },
  {
    what: 'starts an engine or ffmpeg process',
    re: /\b(?:spawn|execFile|fork)\s*\(\s*(?:[\w.]*(?:ffmpeg|engineBinary|mogaGpu|engineBin)[\w.]*|['"`][^'"`]*(?:ffmpeg|moga-gpu|moga-baked|moga-media)['"`])/gi,
  },
  { what: 'names a budget', re: new RegExp(String.raw`\b(?:const|let)\s+(${budgetName('BUDGET|AHEAD|GIB|MIB')})\s*(?::[^=]+)?=`, 'g') },
];

export const RUST_PATTERNS: Pattern[] = [
  { what: 'starts a thread', re: /\bthread::(?:spawn|Builder|scope)\b/g },
  { what: 'makes a thread pool', re: /\bThreadPoolBuilder\b/g },
  { what: "reads the machine's cores", re: /\bavailable_parallelism\b|\bnum_cpus\b/g },
  { what: 'names a budget', re: new RegExp(String.raw`\b(?:const|static)\s+(${budgetName('BUDGET|KEEP|AHEAD|AHEAD_BYTES|GIB|MIB')})\s*:`, 'g') },
];

export type SchedFinding = { rule: string; file: string; line: number; message: string; fix: string };
export type KnownSched = Record<string, number>;
type File = { rel: string; text: string };

/** Code with comments blanked out (line breaks kept), so a word in a comment is not a use. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
}
const lineAt = (text: string, i: number) => text.slice(0, i).split('\n').length;

/** Rust tests live in a `#[cfg(test)] mod … {` at the end: what a test sizes is not the product's. One declared in
 * a file of its own (`mod testing;`) ends nothing. */
const productPart = (rel: string, text: string) => {
  if (!rel.endsWith('.rs')) return text;
  if (/_tests?\.rs$|\/tests\//.test(rel)) return '';
  const at = text.search(/^\s*#\[cfg\(test\)\]\s*\n\s*mod\s+\w+\s*\{/m);
  return at < 0 ? text : text.slice(0, at);
};

/** The note that answers for line `line` (1-based): on it, or on one of the two above. */
export function noteFor(lines: string[], line: number): { ok: true } | { ok: false; why: string } | null {
  for (let l = line; l >= Math.max(1, line - 2); l--) {
    const m = /\/\/\s*sched:\s*(.*)$/.exec(lines[l - 1] ?? '');
    if (!m) continue;
    const note = m[1]!.trim();
    const exempt = /^exempt\s+\S/.exec(note);
    if (exempt) return { ok: true };
    const via = /^(\w+)\s+via\s+(\w+)/.exec(note);
    if (!via) return { ok: false, why: `"sched: ${note}" is neither "<class> via <account>" nor "exempt <why>"` };
    if (!(CLASSES as readonly string[]).includes(via[1]!)) return { ok: false, why: `"${via[1]}" is not a class (${CLASSES.join(', ')})` };
    if (!ACCOUNTS[via[2]!]) return { ok: false, why: `"${via[2]}" is not an account (${Object.keys(ACCOUNTS).join(', ')})` };
    return { ok: true };
  }
  return null;
}

/** Every use in a file that no account module or note answers for, with its line. */
export function unaccounted(rel: string, text: string): { line: number; what: string; note?: string }[] {
  if (ACCOUNT_MODULES.has(rel)) return [];
  const patterns = rel.endsWith('.rs') ? RUST_PATTERNS : TS_PATTERNS;
  const src = code(productPart(rel, text));
  const lines = text.split('\n');
  const out: { line: number; what: string; note?: string }[] = [];
  const seen = new Set<number>();
  for (const { what, re } of patterns)
    for (const m of src.matchAll(re)) {
      const line = lineAt(src, m.index);
      if (seen.has(line)) continue;
      seen.add(line);
      const note = noteFor(lines, line);
      if (note?.ok) continue;
      out.push({ line, what: m[1] ? `${what} (${m[1]})` : what, ...(note && !note.ok ? { note: note.why } : {}) });
    }
  return out.sort((a, b) => a.line - b.line);
}

export function checkSched(files: File[], known: KnownSched): SchedFinding[] {
  const out: SchedFinding[] = [];
  for (const { rel, text } of files) {
    const found = unaccounted(rel, text);
    const may = known[rel] ?? 0;
    // a note that is wrong is always reported: the count is for code from before the rule, not for broken notes
    const broken = found.filter((f) => f.note);
    const report = found.length > may ? found : broken;
    for (const f of report)
      out.push({
        rule: 'sched/account',
        file: rel,
        line: f.line,
        message:
          f.note ??
          (may ? `${f.what} outside an account (this file may keep ${may} from before the rule, it has ${found.length})` : `${f.what} outside an account`),
        fix:
          'Take it from an account and say which on the line or the two above: `// sched: <class> via <account>` ' +
          `(classes ${CLASSES.join(', ')}; accounts ${Object.keys(ACCOUNTS).join(', ')}), or \`// sched: exempt <why>\` for one that holds nothing ` +
          'worth counting. If no account fits, grow one (docs/decisions/resources.md) rather than sizing it here.',
      });
  }
  return out;
}

/** The ratchet: lower every count to the file's current one and drop files with none. Never adds or raises one. */
export function tightenSched(files: File[], known: KnownSched): KnownSched {
  const now = new Map(files.map((f) => [f.rel, unaccounted(f.rel, f.text).length]));
  return Object.fromEntries(
    Object.entries(known)
      .map(([rel, n]) => [rel, Math.min(n, now.get(rel) ?? 0)] as const)
      .filter(([, n]) => n > 0)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}

/** The files the rule reads, from the repository at `repo`. */
export function schedFiles(repo: string): File[] {
  const out: File[] = [];
  const walk = (d: string, ext: RegExp) => {
    if (!fs.existsSync(path.join(repo, d))) return;
    for (const e of fs.readdirSync(path.join(repo, d), { withFileTypes: true })) {
      const rel = path.posix.join(d, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && !['target', 'node_modules', 'dist'].includes(e.name)) walk(rel, ext);
      } else if (ext.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name)) out.push({ rel, text: fs.readFileSync(path.join(repo, rel), 'utf8') });
    }
  };
  for (const d of TS_DIRS) walk(d, /\.(m?js|tsx?)$/);
  for (const d of RUST_DIRS) walk(d, /\.rs$/);
  // the Rust dirs sit under a TS dir (studio/ext): a file is read once
  return [...new Map(out.map((f) => [f.rel, f])).values()];
}
