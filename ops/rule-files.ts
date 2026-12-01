// Rule files (DP1.6): the Markdown a project settles on besides its skills, written and edited by people.
//   <project>/TASTE.md          the taste (taste.ts reads it), named TASTE here
//   <project>/rules/<name>.md   anything else the project has settled on: the brand's voice, copy rules, what to never
//                               show. Front matter "title" and "description" are optional; the first heading and the
//                               first paragraph stand in for them.
// MOGA does not interpret rules/*.md: the agent reads them before working and follows them, and the judge reads them
// with the taste. History keeps both, so a change to one can be seen and taken back.
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';

export const TASTE = 'TASTE';
const DIR = 'rules';

export type RuleFile = {
  /** TASTE for TASTE.md, else the file's name in rules/ without .md. */
  name: string;
  /** Relative to the project. */
  file: string;
  title: string;
  description: string;
  bytes: number;
  modified: string;
};

/** A name a person can type and a file system keeps: letters of any script, digits, - and _; never TASTE in rules/. */
export function checkRuleName(name: string): string {
  const n = name.trim().replace(/\.md$/i, '');
  if (n === TASTE) return n;
  if (!/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,63}$/u.test(n))
    throw new Error(`"${name}" is not a rule file name: letters, digits, - and _ (up to 64), starting with a letter or digit`);
  if (n.toUpperCase() === TASTE) throw new Error(`"${name}" is the taste: use the name TASTE`);
  return n;
}

const fileOf = (name: string) => (name === TASTE ? 'TASTE.md' : `${DIR}/${name}.md`);

function describe(text: string, fallback: string): { title: string; description: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  let head: { title?: unknown; description?: unknown } = {};
  try {
    head = (m && parseYaml(m[1])) || {};
  } catch {
    head = {};
  }
  const body = (m ? m[2] : text).trim();
  const heading = /^#{1,3}\s+(.+)$/m.exec(body)?.[1]?.trim();
  const para = body
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .find((p) => p && !p.startsWith('#'));
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return {
    title: str(head.title) || heading || fallback,
    description: (str(head.description) || para || '').replace(/\s+/g, ' ').slice(0, 160),
  };
}

function info(dir: string, name: string): RuleFile {
  const file = fileOf(name);
  const abs = path.join(dir, file);
  const st = fs.statSync(abs);
  const d = describe(fs.readFileSync(abs, 'utf8'), name === TASTE ? '品味' : name);
  return { name, file, ...d, bytes: st.size, modified: st.mtime.toISOString() };
}

/** The project's rule files: TASTE.md first (when there is one), then rules/*.md by name. */
export function listRuleFiles(dir: string): RuleFile[] {
  const own = path.join(dir, DIR);
  const names = fs.existsSync(own)
    ? fs
        .readdirSync(own)
        .filter((f) => f.endsWith('.md') && fs.statSync(path.join(own, f)).isFile())
        .map((f) => f.slice(0, -3))
        .sort((a, b) => a.localeCompare(b))
    : [];
  return [...(fs.existsSync(path.join(dir, 'TASTE.md')) ? [TASTE] : []), ...names].map((n) => info(dir, n));
}

export function readRuleFile(dir: string, name: string): RuleFile & { text: string } {
  const n = checkRuleName(name);
  const abs = path.join(dir, fileOf(n));
  if (!fs.existsSync(abs)) throw new Error(`rule file "${n}" not found (${fileOf(n)})`);
  return { ...info(dir, n), text: fs.readFileSync(abs, 'utf8') };
}

/** Write a rule file whole (made when it is new). Text ends with one newline. */
export function writeRuleFile(dir: string, name: string, text: string): RuleFile {
  const n = checkRuleName(name);
  const abs = path.join(dir, fileOf(n));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text.replace(/\s*$/, '') + '\n');
  return info(dir, n);
}

export function deleteRuleFile(dir: string, name: string): { name: string; file: string } {
  const n = checkRuleName(name);
  const abs = path.join(dir, fileOf(n));
  if (!fs.existsSync(abs)) throw new Error(`rule file "${n}" not found (${fileOf(n)})`);
  fs.rmSync(abs);
  return { name: n, file: fileOf(n) };
}

/** The rule files in rules/, as the words a prompt carries (TASTE.md reaches prompts through the taste). */
export function rulesProse(dir: string): string {
  return listRuleFiles(dir)
    .filter((r) => r.name !== TASTE)
    .map((r) => `### ${r.title} (rules/${r.name}.md)\n\n${fs.readFileSync(path.join(dir, r.file), 'utf8').trim()}`)
    .join('\n\n');
}
