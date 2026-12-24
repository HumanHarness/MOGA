// File tools for the engines MOGA runs itself (DP8): read, write, edit, ls, find and grep over `node:fs`, and bash where
// there is a shell. The desktop engines (`api`, `deepseek`) and the web version's engine get the same tools, names and
// schemas: in a tab `node:fs` is the project kept in browser storage (web/src/node/fs.ts) and there is no shell, so bash
// is left out. Every call goes ahead without asking the person: what it changes in the project is a version they can go
// back to.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { Tool, Tools } from './api-chat.ts';
import type { FileChange, TurnInput, WriteChecks } from './turn.ts';
import { around, exclusive, exclusiveDir } from '../ops/history.ts';
import { nameChanges } from '../ops/history-names.ts';
import { logError } from '../core/log.ts';
import type { Project } from '../ops/project.ts';
import { denseTree, excerpts, overview } from './tsx-read.ts';
import { FILE_MAX } from './results.ts';
import { tsxClaimRefusal, tsxCompositionOf, tsxFileOf, tsxRefusal } from './tsx-guard.ts';

const WRITES = new Set(['write', 'edit']);
const MAX_LINES = 2000;
const MAX_BYTES = 50_000;
const MAX_HITS = 200;
const SKIP = new Set(['.git', 'node_modules', 'out', '.moga']);

/** A path as the tools take it: relative to the project, absolute, or from the home folder (~/…). */
const resolve = (cwd: string, p: unknown) => {
  const s = typeof p === 'string' && p ? p : '.';
  return path.resolve(cwd, s === '~' || s.startsWith('~/') ? path.join(os.homedir(), s.slice(1)) : s);
};
const within = (dir: string, p: string) => {
  const r = path.relative(dir, p);
  return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
};
// commands that only read and print; each word of a command line must start with one of these
const READ_COMMANDS = new Set(
  'ls find cat head tail grep egrep rg wc file stat du pwd echo printf tree sort uniq cut basename dirname realpath which true'.split(' '),
);
// what turns one of them into a writer or a runner of other commands
const WRITES_IN_FIND = new Set(['-delete', '-exec', '-execdir', '-ok', '-okdir', '-fprint', '-fprint0', '-fprintf', '-fls']);
/** Whether a shell command only reads inside the project: every command in it (split at ; && || |) is one that only
 * reads, nothing is redirected into a file or substituted, and no path leaves the project (absolute, ~ or ..). */
export function readsOnly(command: string): boolean {
  // output thrown away (2>/dev/null, >/dev/null, 2>&1) writes nothing
  command = command.replace(/\d?>\s*\/dev\/null|2>&1/g, ' ');
  // redirections, substitutions, variables and a command sent to the background
  if (/[<>`$]|\\\n|(^|[^&])&([^&]|$)/.test(command)) return false;
  const parts = command.split(/&&|\|\||;|\||\n/).map((s) => s.trim());
  return parts.every((part) => {
    if (!part) return true;
    const words = part.match(/'[^']*'|"[^"]*"|\S+/g) ?? [];
    const [cmd, ...args] = words;
    if (!cmd || !READ_COMMANDS.has(cmd)) return false;
    if (cmd === 'find' && args.some((a) => WRITES_IN_FIND.has(a))) return false;
    // options that write a file or run another program
    if (cmd === 'sort' && args.some((a) => /^(-o|--output|--compress-program)/.test(a))) return false;
    if (cmd === 'tree' && args.some((a) => a.startsWith('-o'))) return false;
    if (cmd === 'rg' && args.some((a) => a.startsWith('--pre'))) return false;
    if (cmd === 'file' && args.some((a) => /^(-C|--compile)/.test(a))) return false;
    return args.every((a) => {
      const bare = a.replace(/^['"]|['"]$/g, '');
      return !bare.startsWith('/') && !bare.startsWith('~') && !bare.split('/').includes('..');
    });
  });
}

const str = (d: string) => ({ type: 'string', description: d });
const num = (d: string) => ({ type: 'number', description: d });
const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object', properties, required });
const PATH = 'A path relative to the project folder, or absolute';
const ids = (d: string) => ({ type: 'array', items: { type: 'string' }, description: d });
// a write in the project says what MOGA's own changes say, kept with it in the history (ops/registry.ts)
const CHANGE = {
  message: str('One line saying why, kept with the change in the history'),
  feedback: ids(
    'Ids of the feedback (notes and marks) this change answers. When the person keeps the change it joins the record of that feedback; when they take it back, the feedback opens again.',
  ),
  basis: ids(
    'Only when a ref a tool answer gave you shaped the change: rule:<id>, taste, feedback:<id>, commit:<id>, asset:, template:, skill:…; leave it out otherwise. A ref that names nothing fails the write.',
  ),
};

const DETAILS = ['overview', 'graph', 'properties', 'keyframes', 'full'];

export const FILE_TOOLS: Tool[] = [
  {
    name: 'read',
    description:
      'Read source. Complex TSX and filters show the timeline. Select elements for graph, properties or keyframes. For an edit try {"path":"compositions/main.tsx","elements":["badge/dot"],"attrs":["x"],"localAt":2.5}. Use returned oldText directly. Omit localAt for static attributes. full gives numbered source.',
    inputSchema: obj(
      {
        path: str(PATH),
        elements: ids('Layer or media element ids or paths, including descendants'),
        track: str('Track id'),
        from: num('Start seconds inclusive'),
        to: num('End seconds exclusive'),
        detail: { type: 'string', enum: DETAILS },
        attrs: ids(
          'Only these attributes, e.g. x, start or param:look. With from/to and no elements find all having these attributes. Overrides detail and paging.',
        ),
        localAt: num('Show nearby keys in seconds from each layer start, including on its nodes'),
        offset: num('First source line (1-based)'),
        column: num('First column at offset (1-based)'),
        limit: num('Number of source lines'),
      },
      ['path'],
    ),
  },
  {
    name: 'write',
    description: 'Write a whole file, creating it and its folders if needed, replacing what was there.',
    inputSchema: obj({ path: str(PATH), content: str('The whole new content'), ...CHANGE }, ['path', 'content']),
  },
  {
    name: 'edit',
    description:
      'Change a file by exact replacement. Each oldText must appear exactly once in the file (include enough around it to be unique); the edits apply in order, all or none. Read the file first.',
    inputSchema: obj(
      {
        path: str(PATH),
        edits: {
          type: 'array',
          items: obj({ oldText: str('Exact text to replace, whitespace included'), newText: str('What replaces it') }, ['oldText', 'newText']),
        },
        ...CHANGE,
      },
      ['path', 'edits'],
    ),
  },
  {
    name: 'ls',
    description: 'List a folder; folders end with /.',
    inputSchema: obj({ path: str(`${PATH}; the project folder by default`) }, []),
  },
  {
    name: 'find',
    description: `Find files by glob (\`**/*.json\`, \`compositions/*\`), up to ${MAX_HITS}. Skips .git, node_modules and out.`,
    inputSchema: obj({ pattern: str('Glob, relative to path'), path: str(`Folder to search; the project folder by default`) }, ['pattern']),
  },
  {
    name: 'grep',
    description: `Search file contents with a regular expression; answers path:line: text, up to ${MAX_HITS} lines.`,
    inputSchema: obj(
      {
        pattern: str('Regular expression (JavaScript syntax), or plain text with literal'),
        path: str('File or folder to search; the project folder by default'),
        glob: str('Only files whose path matches this glob, e.g. **/*.json'),
        ignoreCase: { type: 'boolean' },
        literal: { type: 'boolean', description: 'Treat pattern as plain text' },
      },
      ['pattern'],
    ),
  },
];
export const BASH_TOOL: Tool = {
  name: 'bash',
  description: 'Run a shell command in the project folder; answers its output (stdout and stderr) and exit code.',
  inputSchema: obj({ command: str('The command'), timeout: num('Seconds before it is stopped (default 120)') }, ['command']),
};

/** A glob as a regular expression over a path with forward slashes. */
export function globRegex(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      const slash = glob[i + 2] === '/';
      re += slash ? '(?:.*/)?' : '.*';
      i += slash ? 2 : 1;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '{') {
      const end = glob.indexOf('}', i);
      re += `(?:${glob
        .slice(i + 1, end)
        .split(',')
        .map(escape)
        .join('|')})`;
      i = end;
    } else re += escape(c);
  }
  return new RegExp(`^${re}$`);
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** grep's pattern as a JavaScript RegExp, taking the PCRE and ripgrep spellings models write: a leading (?i), \x{4e00}. */
export function grepRegex(src: string, literal: boolean, ignoreCase: boolean): RegExp {
  if (literal) return new RegExp(escape(src), ignoreCase ? 'iu' : 'u');
  let s = src;
  let i = ignoreCase;
  if (s.startsWith('(?i)')) {
    s = s.slice(4);
    i = true;
  }
  s = s.replace(/\\x\{([0-9a-fA-F]{1,6})\}/g, '\\u{$1}');
  try {
    return new RegExp(s, i ? 'iu' : 'u');
  } catch {
    // a pattern that is valid without the unicode flag (an escape like \- that u forbids)
    return new RegExp(s, i ? 'i' : '');
  }
}

function* walk(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => String(a.name).localeCompare(String(b.name)))) {
    const name = String(e.name);
    if (SKIP.has(name)) continue;
    const p = path.join(dir, name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile()) yield p;
  }
}
const rel = (root: string, p: string) => path.relative(root, p).split(path.sep).join('/') || '.';
const isText = (b: Uint8Array) => !b.subarray(0, 8000).includes(0);

/** A file of a film written in TSX is written only as text the engine reads, and not over an element another open
 * assignment owns (tsx-guard.ts). */
function refuseBroken(cwd: string, file: string, text: string, chat?: string) {
  const rel = tsxFileOf(cwd, file);
  const why = rel ? tsxRefusal(rel, text) || tsxClaimRefusal(cwd, chat, file, text) : '';
  if (why) throw new Error(why);
}

// The model sees only FILE_MAX characters. Keep the continuation inside that limit even for
// one long line. Columns, like JS string offsets, count UTF-16 units in the original source.
function sourcePage(chunks: ReturnType<typeof excerpts>, a: { offset?: number; column?: number; limit?: number }): string {
  if (!chunks.length) return '[No matching elements]';
  const from = Math.max(1, Math.floor(Number(a.offset) || chunks[0]!.line));
  const column = Math.max(1, Math.floor(Number(a.column) || 1));
  const limit = Math.min(MAX_LINES, Math.max(1, Math.floor(Number(a.limit) || MAX_LINES)));
  const out: string[] = [];
  let remaining = FILE_MAX - 150;
  for (const chunk of chunks) {
    const lines = chunk.text.split('\n');
    for (let i = Math.max(0, from - chunk.line); i < lines.length; i++) {
      const n = chunk.line + i;
      const first = i === 0 ? chunk.column : 1;
      const col = n === from ? Math.max(first, column) : first;
      if (col > first && col >= first + lines[i]!.length) continue;
      const more = (c: number) => out.join('\n') + `\n[read on with offset ${n}${c === 1 ? '' : ', column ' + c}]`;
      if (out.length >= limit) return more(col);
      const prefix = String(n).padStart(6) + '\t';
      const line = lines[i]!.slice(col - first);
      if (out.length && prefix.length + line.length + 1 > remaining) return more(col);
      let take = remaining - prefix.length - 1;
      if (take < line.length && /[\uD800-\uDBFF]/.test(line[take - 1]!)) take--;
      out.push(prefix + line.slice(0, take));
      if (take < line.length) return more(col + take);
      remaining -= prefix.length + line.length + 1;
    }
  }
  return out.join('\n');
}

function run(name: string, a: Record<string, any>, cwd: string, chat?: string): string {
  const at = (p: unknown) => resolve(cwd, p);
  switch (name) {
    case 'read': {
      const file = at(a.path);
      if (fs.statSync(file).isDirectory()) throw new Error(`${a.path} is a folder; use ls`);
      const buf = fs.readFileSync(file);
      if (!isText(buf)) return `${a.path} is binary (${buf.length} bytes)`;
      const source = buf.toString('utf8');
      const filtered = ['elements', 'track', 'from', 'to'].some((k) => a[k] !== undefined);
      const paged = ['offset', 'limit', 'column'].some((k) => a[k] !== undefined);
      if (a.detail !== undefined && !DETAILS.includes(a.detail)) throw new Error('detail must be one of ' + DETAILS.join(', '));
      const focused = a.attrs !== undefined || a.localAt !== undefined;
      const summary = focused || (a.detail !== undefined && a.detail !== 'full');
      const composition = tsxCompositionOf(cwd, file);
      if ((filtered || summary) && !composition) throw new Error('Timeline filters require compositions/<name>.tsx');
      // The most specific request wins. Only source reads use line and column pagination.
      if (summary || (filtered && !paged && !a.detail)) return overview(source, a, FILE_MAX);
      const tree = composition && !a.detail && !paged && denseTree(source, undefined, true);
      if (tree) {
        try {
          return overview(source, a, FILE_MAX, tree);
        } catch {
          /* A broken composition must still be readable for repair. */
        }
      }
      const chunks = filtered ? excerpts(source, a) : [{ line: 1, column: 1, text: source }];
      return sourcePage(chunks, a);
    }
    case 'write': {
      const file = at(a.path);
      refuseBroken(cwd, file, String(a.content ?? ''), chat);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, String(a.content ?? ''));
      return `wrote ${a.path} (${String(a.content ?? '').length} characters)`;
    }
    case 'edit': {
      const file = at(a.path);
      let text = fs.readFileSync(file, 'utf8');
      const edits: { oldText: string; newText: string }[] = Array.isArray(a.edits) ? a.edits : [];
      if (!edits.length) throw new Error('no edits');
      edits.forEach((e, n) => {
        const old = String(e.oldText ?? '');
        const count = old ? text.split(old).length - 1 : 0;
        if (count !== 1)
          throw new Error(
            `edit ${n + 1}: oldText ${count ? `appears ${count} times; add more around it` : 'was not found; read the file again'}, nothing changed`,
          );
        text = text.replace(old, () => String(e.newText ?? ''));
      });
      refuseBroken(cwd, file, text, chat);
      fs.writeFileSync(file, text);
      return `edited ${a.path} (${edits.length} change${edits.length > 1 ? 's' : ''})`;
    }
    case 'ls': {
      const dir = at(a.path);
      const entries = fs.readdirSync(dir, { withFileTypes: true }).map((e) => String(e.name) + (e.isDirectory() ? '/' : ''));
      return entries.sort().join('\n') || '(empty)';
    }
    case 'find': {
      const root = at(a.path);
      const re = globRegex(String(a.pattern ?? '**/*'));
      const hits: string[] = [];
      for (const f of walk(root)) if (re.test(rel(root, f)) && hits.push(rel(root, f)) >= MAX_HITS) break;
      return hits.join('\n') || 'no files match';
    }
    case 'grep': {
      const root = at(a.path);
      const src = String(a.pattern ?? '');
      const re = grepRegex(src, !!a.literal, !!a.ignoreCase);
      const only = a.glob ? globRegex(String(a.glob)) : null;
      const files = fs.statSync(root).isDirectory() ? walk(root) : [root];
      const base = fs.statSync(root).isDirectory() ? root : path.dirname(root);
      const hits: string[] = [];
      for (const f of files) {
        if (only && !only.test(rel(base, f))) continue;
        const buf = fs.readFileSync(f);
        if (!isText(buf)) continue;
        const lines = buf.toString('utf8').split('\n');
        for (let n = 0; n < lines.length && hits.length < MAX_HITS; n++) {
          const line = lines[n]!;
          const match = re.exec(line);
          if (!match) continue;
          // A single line of baked keys can be longer than a whole read. Show the match itself.
          let start = match.index + match[0].length <= 300 ? 0 : Math.max(0, match.index - 100);
          if (start && /[\uDC00-\uDFFF]/.test(line[start]!)) start--;
          let end = start + 300;
          if (end < line.length && /[\uD800-\uDBFF]/.test(line[end - 1]!)) end--;
          hits.push(`${rel(base, f)}:${n + 1}: ${start ? '…' : ''}${line.slice(start, end)}${line.length > end ? '…' : ''}`);
        }
        if (hits.length >= MAX_HITS) break;
      }
      return hits.join('\n') || 'no matches';
    }
  }
  throw new Error(`no tool ${name}`);
}

function bash(command: string, cwd: string, timeout: number, signal?: AbortSignal): Promise<{ ok: boolean; text: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.platform === 'win32' ? 'cmd' : 'bash', process.platform === 'win32' ? ['/c', command] : ['-c', command], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const take = (d: Buffer) => (out = (out + d).slice(-MAX_BYTES * 2));
    child.stdout!.on('data', take);
    child.stderr!.on('data', take);
    const stop = () => child.kill('SIGTERM');
    const timer = setTimeout(stop, timeout * 1000);
    signal?.addEventListener('abort', stop, { once: true });
    child.on('error', (e) => resolve({ ok: false, text: e.message }));
    child.on('close', (code, sig) => {
      clearTimeout(timer);
      const tail = out.length > MAX_BYTES ? `[first part cut]\n${out.slice(-MAX_BYTES)}` : out;
      resolve({ ok: code === 0, text: `${tail.trimEnd()}\n[exit ${code ?? sig}]`.trimStart() });
    });
  });
}

/** A file error in words a model acts on: what was not there, and where paths start from. */
function explain(e: NodeJS.ErrnoException, a: Record<string, any>, projectDir: string): string {
  const p = String(a.path ?? '.');
  if (e.code === 'ENOENT') return `${p} does not exist (a relative path starts at the project folder, ${projectDir}; ls shows what is there)`;
  if (e.code === 'ENOTDIR') return `${p} is a file, not a folder; read it`;
  if (e.code === 'EISDIR') return `${p} is a folder; use ls`;
  if (e instanceof SyntaxError) return `pattern is not a valid regular expression (${e.message}); pass literal: true to search for the text as it is`;
  return e.message;
}

/** The message, feedback and basis a write gave, as lists of distinct ids. */
function said(a: Record<string, any>) {
  const list = (v: unknown) => (Array.isArray(v) && v.length ? [...new Set(v.map(String))] : undefined);
  const feedback = list(a.feedback);
  const basis = list(a.basis);
  return {
    ...(typeof a.message === 'string' && a.message ? { message: a.message } : {}),
    ...(feedback ? { feedback } : {}),
    ...(basis ? { basis } : {}),
  };
}

/** A write of a conversation's file tools as one change of its turn in the project's history (TurnInput.record), as
 * MOGA's own operations record theirs: the feedback it answers and the refs it follows are checked first, so a made-up
 * one fails the write before it lands. */
export function recordWrite<T>(project: Project, by: { chat: string; message: string }, check: WriteChecks['refs'], w: FileChange, write: () => T): Promise<T> {
  return exclusive(project, () => {
    check(w);
    const author = { kind: 'agent' as const, surface: 'mcp' as const, by };
    return around(project, { author, op: 'files', message: w.message || `改 ${w.path}`, feedback: w.feedback, basis: w.basis }, write);
  });
}

/** What a conversation turn's file tools record and answer with (TurnInput.record and compiled): each write a change of
 * the turn's, answering what the compiler refuses in it; nothing without checks (a test opening conversations alone). */
export function turnWrites(
  project: Project,
  checks: WriteChecks | undefined,
  by: { chat: string; message: string },
): Pick<TurnInput, 'record' | 'compiled' | 'affected' | 'wrote'> {
  return checks
    ? {
        affected: checks.affected ? (file) => checks.affected!(project.dir, file) : undefined,
        record: (w, write) => recordWrite(project, by, checks.refs, w, write),
        compiled: (p, before) => checks.compiled(project.dir, p, before),
        // the write stands whatever becomes of its name: one not taken stays as made outside
        wrote: (file) =>
          nameChanges(project, { kind: 'agent', surface: 'mcp', by }, [
            path.relative(project.dir, path.resolve(project.dir, file)).split(path.sep).join('/'),
          ]).then(
            () => {},
            (e) => void logError('agent.wrote', e),
          ),
      }
    : {};
}

/** The file tools rooted at the project, as a tool source for apiTurn; `shell` adds bash where there is one. */
export function fileTools(i: TurnInput, opts: { shell?: boolean } = {}): Tools {
  const tools = opts.shell ? [...FILE_TOOLS, BASH_TOOL] : FILE_TOOLS;
  return {
    list: async () => tools,
    async call(name, input) {
      if (!tools.some((t) => t.name === name)) return { ok: false, text: `no tool ${name}` };
      const args = input && typeof input === 'object' ? (input as Record<string, any>) : {};
      if (name === 'bash') {
        const command = String(args.command ?? '');
        const go = () => bash(command, i.projectDir, Number(args.timeout) || 120, i.signal);
        // a command that may write (sed -i, a script, a move) runs under the project's lock, as a write does; one that
        // only reads does not wait for it
        if (readsOnly(command)) return go();
        // MOGA runs it and holds the lock meanwhile, so what it changed is the turn's, as an operation's is
        return i.record ? i.record({ path: '', message: '运行了命令' }, go) : exclusiveDir(i.projectDir, go);
      }
      try {
        // a write in the project waits for its lock, as MOGA's own changes do, so it never lands over one made meanwhile,
        // and is a change of its own in the history where the turn keeps one (TurnInput.record)
        const target = resolve(i.projectDir, args.path);
        const rel = path.relative(i.projectDir, target).split(path.sep).join('/');
        const check = WRITES.has(name) && within(i.projectDir, target) && i.compiled && (rel.endsWith('.tsx') || rel === 'lint/rules.json');
        let before: string | undefined;
        const write = () => {
          if (check && fs.existsSync(path.join(i.projectDir, 'lint/rules.json')) && fs.existsSync(target)) before = fs.readFileSync(target, 'utf8');
          return run(name, args, i.projectDir, i.conversation);
        };
        const text =
          !WRITES.has(name) || !within(i.projectDir, target)
            ? write()
            : i.record
              ? await i.record({ path: rel, ...said(args) }, write)
              : await exclusiveDir(i.projectDir, write);
        // a composition written answers what the compiler refuses in it (tsx-guard.ts)
        if (!check || !i.compiled) return { ok: true, text };
        try {
          const note = await i.compiled(rel, before);
          if (!note && !tsxCompositionOf(i.projectDir, rel)) return { ok: true, text };
          return {
            ok: true,
            text: JSON.stringify({
              written: true,
              path: args.path,
              check: note ? (note.includes('\nResolved:') && !/\n(error|warn|review) /.test(note) ? 'resolved' : 'issues') : 'compiled',
              ...(note ? { diagnostics: note } : {}),
            }),
          };
        } catch (e) {
          return { ok: true, text: JSON.stringify({ written: true, path: args.path, check: 'failed', error: String(e) }) };
        }
      } catch (e) {
        return { ok: false, text: explain(e as NodeJS.ErrnoException, args, i.projectDir) };
      }
    },
    close() {},
  };
}

/** Two tool sources as one: MOGA's operations first, the file tools after. A name neither lists goes to `rest`: the
 * first unless told otherwise (MOGA's MCP server answers load_tools in a chat, which it does not list, so the source
 * that holds it is named when another goes first). */
export function joinTools(a: Tools, b: Tools, rest: Tools = a): Tools {
  let owner = new Map<string, Tools>();
  return {
    async list() {
      const [x, y] = await Promise.all([a.list(), b.list()]);
      owner = new Map([...y.map((t) => [t.name, b] as const), ...x.map((t) => [t.name, a] as const)]);
      const seen = new Set(x.map((t) => t.name));
      return [...x, ...y.filter((t) => !seen.has(t.name))];
    },
    call: (name, input) => (owner.get(name) ?? rest).call(name, input),
    close() {
      a.close();
      b.close();
    },
  };
}
