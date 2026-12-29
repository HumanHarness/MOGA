#!/usr/bin/env node
// Design lint: checks the code against design/axioms.json and the Studio's style rules.
//   node scripts/design-lint.ts          check (part of `pnpm lint`, exit 1 on any error)
//   node scripts/design-lint.ts --write  regenerate docs/design.md from design/axioms.json
// Rules (see AGENTS.md):
//   axiom/*  FRs free of technology names, matrix lower-triangular, every source file owned by one DP,
//            every import declared and pointing down the matrix, no import cycles, every operation has an FR,
//            scoped packages (e.g. effect) imported only by the DPs, or the modules, allowed to use them; the two ends of a protocol
//            (messages over a socket, which no import shows) in one DP, both taking their messages from its
//            contract, and a model that checks them together (axiom/protocol)
//   size/*   no source file over the line limit in design/max-lines.json; files already over it are listed there
//            with their length and may only shrink (`pnpm design` lowers the recorded lengths)
//   style/*  the Studio (studio/) separates regions and shows states with tonal colour blocks, never lines:
//            no borders, rings, outlines or dividers, and no colour literals; a tooltip is an element (<Hint>), as words
//            alone are not shown; a value is dragged through studio/ui/scrub.tsx
//            (a line handle, a number field a drag steps), never nsh/base's round-thumbed Slider; nested corners are
//            concentric (inner radius = outer radius - padding, scripts/concentric.ts; the ones from before the rule
//            are counted in design/concentric.json and may only go down)
//   effect/* no React effect hooks outside the player adapters, and no new NSH effect() (scripts/effects.ts; the ones
//            from before the rule are counted in design/effects.json and may only go down)
//   held/*   a value is written when the hand lets go, never while it moves: a held control's onChange (a slider, a
//            number field, a colour picker, a text field) or a move handler may not reach an operation that mutates the
//            project; it holds the value through the held-value module (studio/features/held-stage.ts), which draws it
//            and writes it once as it ends, and only that module tunes the stage (held/stage; scripts/held-writes.ts).
//            The overlay and the stage show it together: no timer before a hold (held/late), and a finished drawing
//            stays until the stage has drawn its write (held/handoff)
//   state/*  a value that moves through states (a union told apart by `s`) keeps a table of where each may go and
//            moves through machine() (core/machine.ts) alone (scripts/state-tables.ts)
//   progress/* a progress indicator in a list (a row of a job, a card of a download) lives on while the list changes:
//            the list is a keyed <Each>, never a .map() in JSX, which makes every row anew on each step and makes the
//            bar jump instead of glide (scripts/progress-lists.ts)
//   cost/*   a request that repeats costs money on Cloudflare: assets are not run through a Worker, a loop that calls
//            the network waits between turns, and an uncaught error is reported through noteError's cap (scripts/cost-loops.ts)
//   perf/*   what draws frames is asked a bounded number of times: each call to still, cut_still, sheet, preview,
//            render or look names its gate (once per key, at rest, background, on click), and no pointer-move, wheel,
//            scroll or resize handler calls the network itself (scripts/perf-lint.ts)
//   sched/*  memory, cores, video memory and cache disk come from an account: starting a worker or thread, reading the
//            machine's cores or memory, a semaphore, running several at once, an engine or ffmpeg process and naming a
//            budget happen in an account module or under `// sched: <class> via <account>` (scripts/sched-lint.ts; the
//            ones from before the rule are counted in design/sched.json and may only go down)
//   layout/preview-steady  nothing comes and goes between the preview's header and its frame: a passing state (media
//            downloading, a refresh) is a chip in the header, so the frame never shifts (scripts/preview-steady.ts)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCorners, tightenCorners, type KnownCorners } from './concentric.ts';
import { checkEffects, tightenEffects, type KnownEffects } from './effects.ts';
import { checkHeldWrites } from './held-writes.ts';
import { checkStateTables } from './state-tables.ts';
import { checkProgressLists } from './progress-lists.ts';
import { checkPreviewSteady } from './preview-steady.ts';
import { checkCost } from './cost-loops.ts';
import { checkPerf } from './perf-lint.ts';
import { checkSched, schedFiles, tightenSched, type KnownSched } from './sched-lint.ts';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIRS = ['core', 'runtime', 'ops', 'cli', 'mcp', 'server', 'agent', 'studio', 'tokens', 'hub', 'web'];
// the line limit also holds for the tooling that checks the design
const SIZE_DIRS = [...SOURCE_DIRS, 'scripts', 'test'];
// effects are checked wherever UI code runs, the packages and examples MOGA ships included
const EFFECT_DIRS = [...SOURCE_DIRS, 'packages', 'examples'];
const CODE_EXT = /\.(m?js|tsx?)$/;
const SOURCE_EXT = /\.(m?js|tsx?|html|json)$/;

export type FR = { id: string; fr: string; dp: string; level?: number; modules?: string[]; dependsOn?: string[]; children?: FR[] };
export type Design = {
  customerNeed: string;
  fr0: string;
  constraints: { id: string; text: string }[];
  frs: (FR & { level: number })[];
  tooling?: { modules: string[] };
  packages?: Record<string, string[] | string>;
  bannedInFR?: string[];
  /** messages between two parts that no import shows: name, the file the messages are typed in, both ends, the model */
  protocols?: { name: string; contract: string; ends: [string, string]; model: string; $comment?: string }[];
};
export type Finding = { rule: string; message: string; fix: string; file?: string; line?: number };
export type SourceFile = { rel: string; text: string };

// ------------------------------------------------------------------ axioms
export function checkDesign(design: Design, operations: { name: string; fr?: string }[] = []): Finding[] {
  const out: Finding[] = [];
  const err = (rule: string, message: string, fix: string) => out.push({ rule, message, fix });
  const frs = design.frs || [];
  const byDp = new Map(frs.map((f) => [dpId(f), f]));
  const banned = (design.bannedInFR || []).map((w) => new RegExp(`\\b${w}s?\\b`, 'i'));
  const walk = (f: FR): FR[] => [f, ...(f.children || []).flatMap(walk)];
  const all = frs.flatMap(walk);
  const ids = new Set<string>();
  for (const f of all) {
    if (ids.has(f.id)) err('axiom/duplicate', `${f.id} is defined twice`, 'Give every FR a unique id.');
    ids.add(f.id);
    for (const re of banned)
      if (re.test(f.fr))
        err(
          'axiom/fr-names-technology',
          `${f.id} "${f.fr}" names a technology (${re.source.replace(/\\b|s\?/g, '')})`,
          'State what is needed, not how; the how belongs in the DP.',
        );
    if (!f.dp) err('axiom/missing-dp', `${f.id} has no design parameter`, 'Map every FR to exactly one DP.');
  }
  for (const f of frs) {
    for (const d of f.dependsOn || []) {
      const g = byDp.get(d);
      if (!g) err('axiom/unknown-dp', `${dpId(f)} depends on unknown ${d}`, 'Use a DP id from design/axioms.json.');
      else if (g.level >= f.level)
        err(
          'axiom/coupled',
          `${dpId(f)} (level ${f.level}) depends on ${d} (level ${g.level}): the design matrix is no longer lower-triangular`,
          'Move the shared part down a level or split the DP so dependencies only point to lower levels.',
        );
    }
  }
  for (const o of operations) {
    if (!o.fr) err('axiom/op-without-fr', `operation "${o.name}" has no fr`, 'Add fr: "FRn" naming the requirement it serves.');
    else if (!ids.has(o.fr)) err('axiom/op-without-fr', `operation "${o.name}" names unknown ${o.fr}`, 'Use an FR id from design/axioms.json.');
  }
  return out;
}
const dpId = (f: { id: string }) => f.id.replace(/^FR/, 'DP');

/** A protocol couples its ends where the import check cannot see it: they must sit in one DP, both take their messages
 * from the contract, and a model must check them together. */
export function checkProtocols(design: Design, files: SourceFile[], exists = (rel: string) => fs.existsSync(path.join(REPO, rel))): Finding[] {
  const out: Finding[] = [];
  const text = new Map(files.map((f) => [f.rel, f.text]));
  for (const p of design.protocols || []) {
    const err = (message: string, fix: string, file?: string) => out.push({ rule: 'axiom/protocol', message: `${p.name}: ${message}`, fix, file });
    const [a, b] = p.ends.map((e) => owner(design, e));
    if (!a || !b) err(`an end belongs to no DP (${p.ends.join(', ')})`, 'Name files a DP owns as its ends.');
    else if (a !== b)
      err(
        `its ends are in ${a} and ${b}: each relies on how the other answers, which no import shows, so neither level is below the other`,
        'Put both ends in one DP.',
      );
    for (const e of p.ends) {
      const t = text.get(e);
      if (t === undefined) err(`its end ${e} does not exist`, 'Name the files that send and answer its messages.', e);
      else if (!importsOf(e, t).files.includes(p.contract))
        err(`${e} does not take its messages from ${p.contract}`, 'Type both ends from the one contract, so a message changes in one place.', e);
    }
    if (!exists(p.model)) err(`its model ${p.model} does not exist`, 'Check both ends together in a model (formal/), or name the one that does.');
  }
  return out;
}

// which DP owns a repo-relative path (longest module prefix wins)
export function owner(design: Design, rel: string): string | null {
  let best: string | null = null,
    len = -1;
  const consider = (dp: string, m: string) => {
    if ((m.endsWith('/') ? rel.startsWith(m) : rel === m) && m.length > len) {
      best = dp;
      len = m.length;
    }
  };
  for (const f of design.frs) for (const m of f.modules || []) consider(dpId(f), m);
  for (const m of design.tooling?.modules || []) consider('tooling', m);
  return best;
}

// relative imports resolved to repo paths, and bare package names
export function importsOf(rel: string, text: string): { files: string[]; packages: string[] } {
  const specs: string[] = [];
  const packages: string[] = [];
  const res = [
    /\bimport\s+(?:[^'"()]*?\sfrom\s+)?['"]([^'"]+)['"]/g,
    /\bexport\s+[^'"()]*?\sfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
    /<script[^>]*\ssrc=['"]([^'"]+)['"]/g,
    /<link[^>]*\shref=['"]([^'"]+)['"]/g,
  ];
  for (const re of res)
    for (const m of text.matchAll(re)) {
      if (m[1].startsWith('.')) specs.push(m[1]);
      else if (!m[1].startsWith('node:') && !m[1].startsWith('/'))
        packages.push(m[1].startsWith('@') ? m[1].split('/').slice(0, 2).join('/') : m[1].split('/')[0]);
    }
  const dir = path.posix.dirname(rel);
  return { files: specs.map((s) => resolveRel(path.posix.normalize(path.posix.join(dir, s)))), packages };
}
function resolveRel(p: string): string {
  for (const c of [p, p + '.ts', p + '.tsx', p + '.mjs', p + '.js', p + '/index.ts', p + '/index.tsx'])
    if (fs.existsSync(path.join(REPO, c)) && fs.statSync(path.join(REPO, c)).isFile()) return c;
  return p;
}

export function checkImports(design: Design, files: SourceFile[]): Finding[] {
  const out: Finding[] = [];
  const byDp = new Map(design.frs.map((f) => [dpId(f), f]));
  const level = (dp: string) => byDp.get(dp)!.level;
  const graph = new Map<string, string[]>();
  for (const { rel, text } of files) {
    const from = owner(design, rel);
    if (!from) {
      out.push({
        rule: 'axiom/orphan',
        file: rel,
        message: `${rel} belongs to no design parameter`,
        fix: 'Add it to the modules of the DP it implements in design/axioms.json.',
      });
      continue;
    }
    const imp = importsOf(rel, text);
    const deps = imp.files.filter((d) => !d.startsWith('node_modules/'));
    graph.set(rel, deps);
    if (from === 'tooling') continue;
    for (const pkg of new Set(imp.packages)) {
      // a DP may use it, or one module of a DP that may not (the kernel's I/O, decision 0011)
      const only = design.packages?.[pkg];
      if (Array.isArray(only) && !only.includes(from) && !only.includes(rel))
        out.push({
          rule: 'axiom/package-scope',
          file: rel,
          message: `${rel} (${from}) imports ${pkg}, which only ${only.join(', ')} may use`,
          fix: `Keep ${pkg} inside ${only.join(', ')}; call it through that DP's plain API instead.`,
        });
    }
    const allowed = new Set([from, ...(byDp.get(from)!.dependsOn || [])]);
    for (const d of deps) {
      const to = owner(design, d);
      if (!to || to === 'tooling') continue;
      if (!allowed.has(to))
        out.push({
          rule: level(to) > level(from) ? 'axiom/upward-import' : 'axiom/undeclared-import',
          file: rel,
          message: `${rel} (${from}) imports ${d} (${to}), which ${from} does not depend on in design/axioms.json`,
          fix:
            level(to) > level(from)
              ? `A lower level may not depend on a higher one. Move the code ${from} needs down, or move ${rel} up.`
              : `If the dependency is real, add "${to}" to ${from}.dependsOn; otherwise remove the import.`,
        });
    }
  }
  // file-level cycles
  const state = new Map<string, number>();
  const stack: string[] = [];
  const visit = (f: string) => {
    state.set(f, 1);
    stack.push(f);
    for (const d of graph.get(f) || []) {
      if (!graph.has(d)) continue;
      if (state.get(d) === 1)
        out.push({
          rule: 'axiom/cycle',
          file: f,
          message: `import cycle: ${[...stack.slice(stack.indexOf(d)), d].join(' → ')}`,
          fix: 'Break the cycle; a coupled design cannot be adjusted one part at a time.',
        });
      else if (!state.get(d)) visit(d);
    }
    stack.pop();
    state.set(f, 2);
  };
  for (const f of graph.keys()) if (!state.get(f)) visit(f);
  return out;
}

// ------------------------------------------------------------------ Studio styles
/** The desktop Studio's surface rules: regions and states are tonal colour blocks (surface-container roles), never
 * lines, which read as cuts and pull the eye; and colours come from the theme. */
/** The dashed edge of a placeholder for a file still arriving (studio/features/imports.tsx). */
const ARRIVING = 'border-2 border-dashed border-outline-variant';
export function checkStudioStyle(rel: string, text: string): Finding[] {
  const out: Finding[] = [];
  const add = (rule: string, i: number, message: string, fix: string) => out.push({ rule, file: rel, line: text.slice(0, i).split('\n').length, message, fix });
  const code = text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  // the one line allowed: a dashed edge around something not here yet (a file still arriving from another device), a
  // state no fill tells apart from a thing that is here (the person asked for it)
  const arriving = code.replaceAll(ARRIVING, ' '.repeat(ARRIVING.length));
  for (const m of code.matchAll(/(['"`])(?:(?!\1)[^\\\n]|\\.)*?(#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\()/g))
    add('style/raw-color', m.index, `colour literal ${m[2]}`, 'Use a theme colour class (studio/theme.json, generated by scripts/studio-theme.ts).');
  for (const m of arriving.matchAll(/(?<![\w-])(?:[a-z-]+:)*(border|ring|outline|divide)(?:-[\w/().[\]-]+)?(?![\w-])/g))
    add(
      'style/line',
      m.index,
      `${m[0]} draws a line`,
      'Separate with a tonal surface (bg-surface-container-low … -highest, a gap between blocks) and show a state with a fill (selected:bg-secondary-container, bg-primary/20).',
    );
  // every spacing, type size and corner comes from a token (studio/theme.json, from the M3 Expressive tokens)
  const V = '(?<![\\w(-])-?(?:[a-z-]+:)*';
  for (const m of code.matchAll(new RegExp(`${V}[a-z-]+-\\[[^\\]\\s]+\\]`, 'g')))
    add(
      'style/arbitrary',
      m.index,
      `${m[0]} is an arbitrary value`,
      'Use a token: a spacing (--space-*), type (--type-*) or corner (--radius-*) variable, or compute it in style={{ }} from a named constant.',
    );
  for (const m of code.matchAll(
    new RegExp(
      `${V}(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|inset|inset-x|inset-y|top|left|right|bottom)-(?:px|0\\.5|[1-9]\\d*(?:\\.5)?)(?![\\w.-])`,
      'g',
    ),
  ))
    add('style/space', m.index, `${m[0]} is a raw spacing step`, 'Use an M3 spacing token: p-(--space-3) is 8 px, gap-(--space-2) 4 px (studio/theme.json).');
  for (const m of code.matchAll(
    new RegExp(`${V}(?:text-(?:xs|sm|base|lg|[2-9]?xl)|leading-(?:\\d+|none|tight|snug|normal|relaxed|loose)|tracking-[a-z]+)(?![\\w-])`, 'g'),
  ))
    add('style/type', m.index, `${m[0]} is a raw type size`, 'Use an M3 type role: text-(length:--type-body-small) leading-(--type-body-small-line).');
  for (const m of code.matchAll(new RegExp(`${V}rounded(?:-[trblse]{1,2})?(?:-(?:none|xs|sm|md|lg|[2-4]?xl|full))?(?![\\w(-])`, 'g')))
    add('style/radius', m.index, `${m[0]} is a raw corner`, 'Use an M3 corner token: rounded-(--radius-sm) … rounded-(--radius-xl), rounded-(--radius-full).');
  // a value set by dragging looks and works one way: a thick track cut around a line handle, or a number field a drag
  // steps (studio/ui/scrub.tsx), never a round thumb
  if (rel !== 'studio/ui/scrub.tsx')
    for (const m of code.matchAll(/\bimport\s*\{[^}]*\bSlider\b[^}]*\}\s*from\s*['"]nsh\/base['"]/g))
      add(
        'style/slider',
        m.index,
        "nsh/base's Slider draws a thumb of its own",
        'Use Slider (a line handle on a thick track), NumberField (type, or drag sideways) or a chip with scrub from studio/ui/scrub.tsx and studio/ui/chip.tsx.',
      );
  // a dialog fits any window: its box is a share of the window at most (studio/ui/dialog.ts), never a fixed height
  for (const m of code.matchAll(/<Dialog\b/g))
    if (!/\bstyle=\{(?:\{\s*\.\.\.)?dialogBox\(/.test(openingTag(code, m.index)))
      add(
        'style/dialog-fit',
        m.index,
        'this Dialog is sized without dialogBox',
        'Use style={dialogBox(width)} (or style={{ ...dialogBox(width), … }}) from studio/ui/dialog.ts and put its body in <Scroll class="shrink">, so a short window (an iPad\'s browser) scrolls it instead of cutting it off.',
      );
  // NSH shows an element in a tooltip and nothing for words, and the type lets words through (#3137)
  for (const m of code.matchAll(/\btooltip=(?:(['"])|\{)/g)) {
    const brace = m.index + m[0].length - 1;
    // what makes one: a tag in it, or a bubble made beside the element (studio/ui/button.tsx, chip.tsx)
    if (m[1] || !/<[A-Z]|^\{\s*tip(?:\(\))?\s*\}$/.test(code.slice(brace, closing(code, brace) + 1)))
      add('style/tooltip', m.index, 'this tooltip is given words, which are not shown', 'Wrap them: tooltip={<Hint>{words}</Hint>} (studio/ui/button.tsx).');
  }
  // an element is drawn with its own icon wherever it shows (an @ mention, a chip, the search, a tab, a tool call): one
  // that elementLook (studio/features/labels.ts) gives from its type, never one written in place
  if (rel !== 'studio/features/labels.ts') {
    const ELEMENT_ICON = 'Take its icon from elementLook(id, composition), lookOfHit(hit) or refIcon(ref) (studio/features/labels.ts, draft.tsx).';
    for (const m of code.matchAll(/\bkind:\s*['"]layer['"]/g)) {
      // the object it is in, and the one around that (an option whose ref names the element)
      let at = m.index;
      for (let up = 0; up < 2 && at > 0; up++) {
        at = enclosing(code, at);
        if (at < 0) break;
        const body = code.slice(at, closing(code, at) + 1);
        if (/\bicon:\s*['"]/.test(body.replace(/\bref:\s*\{[^{}]*\}/g, ''))) {
          add('style/element-icon', m.index, 'an element is drawn with an icon written in place', ELEMENT_ICON);
          break;
        }
      }
    }
    for (const m of code.matchAll(/Record<[^>]*\bIconName>\s*=\s*\{[^}]*?\b(?:layer|element):\s*['"][\w-]+['"]/g))
      add('style/element-icon', m.index, 'an icon map gives elements one icon of their own', ELEMENT_ICON);
    for (const m of code.matchAll(/(?:\bicon[=:]\s*\{?|<Icon\s+name=\{)[^\n]*?\.(?:element|layer)!?\s*\?\s*['"][\w-]+['"]/g))
      add('style/element-icon', m.index, 'an element is drawn with an icon written in place', ELEMENT_ICON);
  }
  // a number that changes (a time, a frame, a count, a score) keeps its width as it changes, so nothing beside it moves
  for (const m of code.matchAll(/<(Text|Input)\b[\s\S]*?(?:<\/Text>|\/>)/g))
    if (NUMERIC.test(m[0]) && !/tabular-nums/.test(m[0]))
      add(
        'style/numbers',
        m.index,
        `this ${m[1]} shows a changing number in proportional figures`,
        'Add tabular-nums to its class, so its digits keep one width and the layout around it holds still as the number changes.',
      );
  return out;
}
/** Where the `{` around `i` opens (-1 for none). */
function enclosing(code: string, i: number): number {
  for (let depth = 0, k = i - 1; k >= 0; k--) {
    if (code[k] === '}') depth++;
    else if (code[k] === '{' && depth-- === 0) return k;
  }
  return -1;
}
/** Where the `{` at `i` closes. */
function closing(code: string, i: number): number {
  for (let depth = 0, k = i; k < code.length; k++) {
    if (code[k] === '{') depth++;
    else if (code[k] === '}' && --depth === 0) return k;
  }
  return code.length - 1;
}
/** A JSX element's opening tag from its `<`: up to the first `>` outside its `{ }` attribute values. */
function openingTag(code: string, start: number): string {
  let depth = 0;
  for (let i = start; i < code.length; i++) {
    const c = code[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return code.slice(start, i + 1);
  }
  return code.slice(start);
}
/** Expressions that put a changing number into text. */
const NUMERIC = /\.toFixed\(|\bfmt\(|\bstamp\(|\bspanText\(|\bsecs\(|\.length\b|Math\.round\(|\bplayhead\(\)|\bcount\b|\bscored\b|\bmean\b|\bduration\b/;

// ------------------------------------------------------------------ file size
export type MaxLines = { max: number; over: Record<string, number> };
export const lineCount = (text: string) => text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

/** A file holds one cohesive part: past `max` lines it is split into modules. A file already over the limit is listed
 * in `over` with its length and may only shrink, so giant files get smaller one change at a time. */
export function checkSize(limits: MaxLines, files: SourceFile[]): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const { rel, text } of files) {
    if (!CODE_EXT.test(rel)) continue;
    const n = lineCount(text);
    const was = limits.over[rel];
    if (was !== undefined) seen.add(rel);
    if (n > limits.max && (was === undefined || n > was))
      out.push({
        rule: 'size/max-lines',
        file: rel,
        message:
          was === undefined
            ? `${rel} has ${n} lines, over the limit of ${limits.max}`
            : `${rel} grew to ${n} lines; it is over the limit of ${limits.max} and may only shrink (was ${was})`,
        fix: 'Split it into cohesive modules (one concern each) inside the same DP; put new code in a new module, not this file.',
      });
    else if (was !== undefined && n <= limits.max)
      out.push({
        rule: 'size/stale-limit',
        file: rel,
        message: `${rel} is down to ${n} lines, within the limit; design/max-lines.json still lists it`,
        fix: 'Run `pnpm design` to drop it from the list.',
      });
  }
  for (const rel of Object.keys(limits.over))
    if (!seen.has(rel))
      out.push({ rule: 'size/stale-limit', file: rel, message: `${rel} is listed in design/max-lines.json but no longer exists`, fix: 'Run `pnpm design`.' });
  return out;
}

/** The ratchet: lower every recorded length to the file's current one and drop files back within the limit. Never adds
 * or raises an entry. */
export function tightenSize(limits: MaxLines, files: SourceFile[]): MaxLines {
  const now = new Map(files.map((f) => [f.rel, lineCount(f.text)]));
  const over: Record<string, number> = {};
  for (const [rel, was] of Object.entries(limits.over)) {
    const n = now.get(rel);
    if (n !== undefined && n > limits.max) over[rel] = Math.min(n, was);
  }
  return { ...limits, over };
}

// ------------------------------------------------------------------ matrix document
export function matrixDoc(design: Design): string {
  const frs = design.frs;
  const head = `| | ${frs.map((f) => dpId(f)).join(' | ')} |\n|---|${frs.map(() => ':-:').join('|')}|\n`;
  const rows = frs
    .map((f) => `| **${f.id}** | ${frs.map((g) => (g.id === f.id ? '**X**' : (f.dependsOn || []).includes(dpId(g)) ? 'X' : '')).join(' | ')} |`)
    .join('\n');
  const list = (f: FR, depth = 0): string =>
    [
      // one module per line, as in design/axioms.json: two changes that each add a module then merge as cleanly there as here
      `${'  '.repeat(depth)}- **${f.id}** ${f.fr}\n${'  '.repeat(depth)}  ${f.dp}${(f.modules || []).map((m) => `\n${'  '.repeat(depth)}  - \`${m}\``).join('')}`,
      ...(f.children || []).map((c) => list(c, depth + 1)),
    ].join('\n');
  return `<!-- Generated by \`pnpm design\` from design/axioms.json. Do not edit by hand. -->

# MOGA design matrix

Customer need: ${design.customerNeed}

**FR0** ${design.fr0}

## Constraints

${design.constraints.map((c) => `- **${c.id}** ${c.text}`).join('\n')}

## Requirements and design parameters

${frs.map((f) => list(f)).join('\n')}

## Design matrix

Row FRi, column DPj: X when DPj affects FRi. Every X sits on or below the diagonal, so the design is decoupled:
fix DPs in order DP1 → DP${frs.length} and each FR can be adjusted without breaking the ones before it.
\`pnpm lint\` fails on any import that would put an X above the diagonal.

${head}${rows}
`;
}

// ------------------------------------------------------------------ run
function sourceFiles(dirs = SOURCE_DIRS) {
  const out: SourceFile[] = [];
  const walk = (d: string) => {
    if (!fs.existsSync(path.join(REPO, d))) return;
    for (const e of fs.readdirSync(path.join(REPO, d), { withFileTypes: true })) {
      const rel = path.posix.join(d, e.name);
      // generated and built files (NSH's .nsh/ and target/) are nobody's source
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && !['target', 'node_modules', 'dist'].includes(e.name)) walk(rel);
      } else if (SOURCE_EXT.test(e.name) && e.name !== 'package.json') out.push({ rel, text: fs.readFileSync(path.join(REPO, rel), 'utf8') });
    }
  };
  dirs.forEach(walk);
  return out;
}

async function main() {
  const design: Design = JSON.parse(fs.readFileSync(path.join(REPO, 'design/axioms.json'), 'utf8'));
  const docPath = path.join(REPO, 'docs/design.md');
  const sizePath = path.join(REPO, 'design/max-lines.json');
  const limits: MaxLines = JSON.parse(fs.readFileSync(sizePath, 'utf8'));
  const cornersPath = path.join(REPO, 'design/concentric.json');
  const corners: KnownCorners = JSON.parse(fs.readFileSync(cornersPath, 'utf8'));
  const effectsPath = path.join(REPO, 'design/effects.json');
  const effects: KnownEffects = JSON.parse(fs.readFileSync(effectsPath, 'utf8'));
  const schedPath = path.join(REPO, 'design/sched.json');
  const sched: KnownSched = JSON.parse(fs.readFileSync(schedPath, 'utf8'));
  if (process.argv.includes('--write')) {
    fs.writeFileSync(docPath, matrixDoc(design));
    fs.writeFileSync(sizePath, JSON.stringify(tightenSize(limits, sourceFiles(SIZE_DIRS)), null, 2) + '\n');
    fs.writeFileSync(cornersPath, JSON.stringify(tightenCorners(sourceFiles(['studio']), corners), null, 2) + '\n');
    fs.writeFileSync(effectsPath, JSON.stringify(tightenEffects(sourceFiles(EFFECT_DIRS), effects), null, 2) + '\n');
    fs.writeFileSync(schedPath, JSON.stringify(tightenSched(schedFiles(REPO), sched), null, 2) + '\n');
    console.log('wrote docs/design.md, design/max-lines.json, design/concentric.json, design/effects.json and design/sched.json');
    return;
  }
  const { OPERATIONS } = await import('../ops/registry.ts');
  const files = sourceFiles();
  const issues = [
    ...checkDesign(design, OPERATIONS),
    ...checkImports(design, files),
    ...checkProtocols(design, files),
    ...checkSize(limits, sourceFiles(SIZE_DIRS)),
    ...files.filter((f) => f.rel.startsWith('studio/') && /\.tsx?$/.test(f.rel)).flatMap((f) => checkStudioStyle(f.rel, f.text)),
    ...checkCorners(files, corners),
    ...checkEffects(sourceFiles(EFFECT_DIRS), effects),
    ...checkHeldWrites(files, new Set(OPERATIONS.filter((o) => o.mutates).map((o) => o.name))),
    ...checkStateTables(files),
    ...checkProgressLists(files),
    ...checkPreviewSteady(files),
    ...checkCost(REPO),
    ...checkPerf(REPO),
    ...checkSched(schedFiles(REPO), sched),
  ];
  if (!fs.existsSync(docPath) || fs.readFileSync(docPath, 'utf8') !== matrixDoc(design))
    issues.push({ rule: 'axiom/stale-doc', message: 'docs/design.md does not match design/axioms.json', fix: 'Run `pnpm design`.' });
  for (const x of issues) console.log(`✖ ${x.rule}  ${x.file ? x.file + (x.line ? ':' + x.line : '') + '  ' : ''}${x.message}\n    fix: ${x.fix}`);
  console.log(
    issues.length
      ? `\ndesign lint: ${issues.length} problem(s)`
      : `design lint: ok (${design.frs.length} FR/DP pairs, ${files.length} files, ${OPERATIONS.length} operations)`,
  );
  process.exitCode = issues.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
