// Design lint, cost/*: what MOGA runs on Cloudflare is billed per request, so a bug that repeats a request costs money
// at the speed of a loop. On 2026-12-08 a tab without its service worker sent each failed analytics report as a new
// report: 61.5M Worker requests in ten hours (#828, #831). The rules:
//   cost/worker-first  a Worker with static assets runs first only on the paths it answers (`run_worker_first` is a list):
//                      `true` bills every script, picture and font of the page as a Worker request, where assets are free
//   cost/retry-loop    a loop that calls the network (`fetch`, `op`) waits between turns (sleep, setTimeout, a backoff),
//                      so a request that keeps failing is not sent again at once, forever; a loop that runs until the
//                      window goes (a reconnect) waits longer after each failure, never a fixed second
//   cost/reconnect-forever  a reconnect (a loop or a timer that opens the link again) gives up after a while of failures
//                      and leaves the next try to the person, so a link that cannot open stops costing anything
//   cost/report-loop   what the page says it never caught (`error`, `unhandledrejection`) goes to noteError, which keeps it
//                      and reports it at most once a minute per kind (studio/log.ts mayReport), never straight to the network
import fs from 'node:fs';
import path from 'node:path';

export type CostFinding = { rule: string; file: string; line?: number; message: string; fix: string };
type File = { rel: string; text: string };

/** Wrangler configs that may run their Worker before every asset, and why. */
export const WORKER_FIRST: Record<string, string> = {
  'web/wrangler.uat.jsonc': 'UAT marks every answer noindex and with its deploy sha; it takes no outside traffic',
};

export function checkWorkerFirst(configs: File[]): CostFinding[] {
  return configs.flatMap((f) => {
    const m = /"run_worker_first"\s*:\s*true/.exec(f.text);
    if (!m || WORKER_FIRST[f.rel]) return [];
    return [
      {
        rule: 'cost/worker-first',
        file: f.rel,
        line: f.text.slice(0, m.index).split('\n').length,
        message: 'run_worker_first: true makes every asset a billed Worker request',
        fix: 'List only the paths the Worker answers ("run_worker_first": ["/api/*", …]); assets are served free.',
      },
    ];
  });
}

const NETWORK = /\bfetch\(|\b(?:op|rpc)(?:<[^>()]*>)?\(/;
const WAITS = /\bsleep\(|setTimeout|\bwait|\bdelay|backoff|helloWait/i;
/** A loop that only ends when the window goes (a reconnect loop) waits longer after each failure, not a fixed time:
 * a fixed second is 3,600 billed requests an hour for as long as a tab stays open. */
const FOREVER = /^(for\s*\(\s*;\s*;\s*\)|while\s*\(\s*(true|!\s*[\w.]*(aborted|stopped|closed|done))\s*\))/;
const GROWS = /backoff|retryWait|helloWait|\*\*|Math\.min\(|\* ?2\b/;
/** ... and stops after a while (a deadline or a number of tries), leaving the next try to the person. */
const GIVES_UP = /givesUp|GIVE_UP|giveUp|deadline|MAX_TRIES|maxTries|tries\s*>=|attempts\s*>=/;
/** A reconnect scheduled on a timer: `setTimeout(() => this.open(), wait)` and the like. */
const RECONNECT = /setTimeout\(\s*\(\)\s*=>[^;]*?\b(open|connect|reconnect|listen)\(\)/g;

/** The body of the block opening at `open` (a `{`), or null. */
function block(s: string, open: number): string | null {
  if (s[open] !== '{') return null;
  let depth = 0;
  for (let j = open; j < s.length; j++) {
    if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return s.slice(open, j + 1);
  }
  return null;
}
function afterParens(s: string, from: number): number {
  let depth = 0;
  for (let j = from; j < s.length; j++) {
    if (s[j] === '(') depth++;
    else if (s[j] === ')' && --depth === 0) {
      j++;
      while (/\s/.test(s[j] ?? '')) j++;
      return j;
    }
  }
  return -1;
}

export function checkRetryLoops(files: File[]): CostFinding[] {
  const out: CostFinding[] = [];
  for (const f of files) {
    const re = /\bwhile\s*\(|\bfor\s*\(\s*;\s*;\s*\)|\bdo\s*\{/g;
    for (let m; (m = re.exec(f.text));) {
      const open = m[0].startsWith('do') ? m.index + m[0].length - 1 : afterParens(f.text, f.text.indexOf('(', m.index));
      const body = open < 0 ? null : block(f.text, open);
      if (!body || !NETWORK.test(body)) continue;
      const head = f.text.slice(m.index, open);
      if (FOREVER.test(head.trim()) && GROWS.test(body) && !GIVES_UP.test(body)) {
        out.push({
          rule: 'cost/reconnect-forever',
          file: f.rel,
          line: f.text.slice(0, m.index).split('\n').length,
          message: 'a reconnect loop never gives up',
          fix: 'Stop after a while of failures (GIVE_UP_MS) and let the person reconnect from the UI.',
        });
        continue;
      }
      if (FOREVER.test(head.trim()) && !GROWS.test(body)) {
        out.push({
          rule: 'cost/retry-loop',
          file: f.rel,
          line: f.text.slice(0, m.index).split('\n').length,
          message: 'a loop that runs until the window goes calls the network with a wait that never grows',
          fix: 'Wait longer after each failure (a backoff up to a few minutes) and go back to the short wait only once a call succeeds.',
        });
        continue;
      }
      if (WAITS.test(body)) continue;
      out.push({
        rule: 'cost/retry-loop',
        file: f.rel,
        line: f.text.slice(0, m.index).split('\n').length,
        message: 'a loop calls the network with no wait between turns',
        fix: 'Wait between turns (await sleep(…), a backoff that grows) and stop after a few failures.',
      });
    }
  }
  return out;
}

/** Reconnects whose giving up lives in the file that runs them: that file must give up. */
export const GIVES_UP_IN: Record<string, string> = {
  'ops/live-copy.ts': 'ops/live-sync.ts', // pauses a link offline for LINK_GIVE_UP_MS; live_sync_reconnect starts it
};

/** A reconnect on a timer (not a loop) in a file that never gives up. */
export function checkReconnects(files: File[]): CostFinding[] {
  const text = (rel: string) => files.find((f) => f.rel === rel)?.text ?? '';
  return files.flatMap((f) =>
    [...f.text.matchAll(RECONNECT)]
      .filter(() => !GIVES_UP.test(f.text) && !(GIVES_UP_IN[f.rel] && GIVES_UP.test(text(GIVES_UP_IN[f.rel]!))))
      .map((m) => ({
        rule: 'cost/reconnect-forever',
        file: f.rel,
        line: f.text.slice(0, m.index).split('\n').length,
        message: 'a reconnect is scheduled again and again with no point where it gives up',
        fix: 'Stop after a while of failures (GIVE_UP_MS) and let the person reconnect from the UI.',
      })),
  );
}

export function checkReportLoops(files: File[]): CostFinding[] {
  const out: CostFinding[] = [];
  for (const f of files) {
    const re = /addEventListener\??\.?\(\s*['"](error|unhandledrejection)['"]\s*,/g;
    for (let m; (m = re.exec(f.text));) {
      // the handler: up to the end of this call
      const end = afterParens(f.text, f.text.indexOf('(', m.index));
      const handler = f.text.slice(m.index, end < 0 ? undefined : end);
      if (!/\bfetch\(|\btrack\(|\breport\??\.?\(|sendBeacon/.test(handler)) continue;
      out.push({
        rule: 'cost/report-loop',
        file: f.rel,
        line: f.text.slice(0, m.index).split('\n').length,
        message: `an '${m[1]}' handler reports straight to the network`,
        fix: 'Hand it to noteError (studio/log.ts), which keeps every error and reports each kind at most once a minute.',
      });
    }
  }
  return out;
}

const CODE_DIRS = ['studio', 'web/src', 'ops', 'hub', 'core', 'agent', 'server', 'cli', 'mcp', 'runtime'];

export function checkCost(repo: string): CostFinding[] {
  const code: File[] = [];
  const walk = (d: string) => {
    if (!fs.existsSync(path.join(repo, d))) return;
    for (const e of fs.readdirSync(path.join(repo, d), { withFileTypes: true })) {
      const rel = path.posix.join(d, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && !['node_modules', 'dist', 'target'].includes(e.name)) walk(rel);
      } else if (/\.(m?js|tsx?)$/.test(e.name) && !/\.test\./.test(e.name)) code.push({ rel, text: fs.readFileSync(path.join(repo, rel), 'utf8') });
    }
  };
  CODE_DIRS.forEach(walk);
  const configs = ['web', 'hub', '.']
    .flatMap((d) =>
      fs.existsSync(path.join(repo, d))
        ? fs
            .readdirSync(path.join(repo, d))
            .filter((n) => /^wrangler.*\.jsonc?$/.test(n))
            .map((n) => path.posix.join(d, n))
        : [],
    )
    .map((rel) => ({ rel: rel.replace(/^\.\//, ''), text: fs.readFileSync(path.join(repo, rel), 'utf8') }));
  return [...checkWorkerFirst(configs), ...checkRetryLoops(code), ...checkReconnects(code), ...checkReportLoops(code)];
}
