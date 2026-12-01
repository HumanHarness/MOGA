// CI for a PR that changes how the Studio looks or behaves: its body must embed light and dark screenshots from
// media.botharness.ai (pnpm evidence:publish), labelled Before and After, and answer `Design review:`. A UI change
// that renders nothing differently takes the `no-visual-change` label instead.
//   node scripts/check-pr-visual-evidence.ts --title <t> --author <login> --labels a,b --body-file body.md --paths-file paths.txt
// Ported from BotHarness/DeepSeekBot scripts/check-pr-visual-evidence.mjs; see docs/agents/pr-visual-evidence.md.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const UI_PATH = /^(?:studio\/.+\.(?:tsx|ts)|studio\/theme\.json|app\/src\/.+\.(?:tsx|ts|css))$/u;
const TEST_PATH = /(?:^|\/)(?:test|tests|__tests__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const EXEMPT_LABEL = 'no-visual-change';
const EXEMPT_TITLE = /^(?:chore\(release\)|Revert ")/u;
const MEDIA = /https:\/\/media\.botharness\.ai\/pr\/[\w./-]+?\.(?:png|jpe?g|gif|webp|mp4|webm|mov)\b/giu;
const HAS_MEDIA = /https:\/\/media\.botharness\.ai\/pr\//iu;
const HEADING = /^#{1,6}\s/u;
const TABLE_ROW = /^\s*\|/u;
const LIGHT = /\blight\b|浅色|亮色/iu;
const DARK = /\bdark\b|深色|暗色/iu;
const BEFORE = /\bbefore\b|改前|修改前|之前/iu;
const AFTER = /\bafter\b|改后|修改后|之后/iu;
const REVIEW_PLACEHOLDER = 'for UI PRs, answer';
const GUIDE = 'docs/agents/pr-visual-evidence.md';

/** The value of a `Label: value` line (or a `## Label` section) in a PR body, up to the next field. */
export function field(body: string, label: string) {
  const name = `(?:\\*\\*|__)?${label.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?:\\*\\*|__)?`;
  const start = new RegExp(`^\\s*(?:(?:[-*]\\s+)?${name}\\s*[:：.]\\s*(?:\\*\\*|__)?\\s*(.*)|#{2,6}\\s+${name}\\s*[:：.]?\\s*)$`, 'iu');
  const next = /^(?:#{1,6}\s|[-*]\s+(?:\*\*|__)?[A-Z][\w /-]{2,30}(?:\*\*|__)?\s*[:：.])/u;
  const lines = body.split(/\r?\n/u);
  const index = lines.findIndex((line) => start.test(line));
  if (index === -1) return undefined;
  const parts = [(start.exec(lines[index])?.[1] ?? '').trim()];
  for (const line of lines.slice(index + 1)) {
    if (next.test(line)) break;
    if (line.trim() === '' && parts.join('').trim() !== '') break;
    parts.push(line.trim());
  }
  return parts.join(' ').trim();
}

export const uiPaths = (paths: string[]) => [...new Set(paths)].filter((p) => UI_PATH.test(p) && !TEST_PATH.test(p));

/** The heading, table header and caption lines above a line: where a picture says light or dark. */
function context(lines: string[], index: number) {
  let head = '';
  for (let at = index - 1; at >= 0; at -= 1)
    if (HEADING.test(lines[at])) {
      head = lines[at];
      break;
    }
  let table = '';
  if (TABLE_ROW.test(lines[index])) {
    let at = index;
    while (at > 0 && TABLE_ROW.test(lines[at - 1])) at -= 1;
    if (at < index) table = lines[at];
  }
  const above: string[] = [];
  for (let at = index - 1; at >= 0 && above.length < 3; at -= 1) {
    const text = lines[at].trim();
    if (!text) continue;
    if (HAS_MEDIA.test(text) || HEADING.test(text)) break;
    above.unshift(text);
  }
  return [head, table, ...above, lines[index].replace(MEDIA, ' ')].join(' ');
}

export function evidenceImages(body: string) {
  const lines = body.split(/\r?\n/u);
  return lines.flatMap((line, index) => {
    const urls = [...line.matchAll(MEDIA)].map((m) => m[0]);
    if (!urls.length) return [];
    const around = context(lines, index);
    return urls.map((url) => ({ url, light: LIGHT.test(around), dark: DARK.test(around) }));
  });
}

export function problems(pr: { title?: string; body?: string; author?: string; labels?: string[]; paths?: string[] }) {
  const { title = '', body = '', author = '', labels = [], paths = [] } = pr;
  if (author.endsWith('[bot]') || EXEMPT_TITLE.test(title.trim()) || labels.includes(EXEMPT_LABEL)) return [];
  if (!uiPaths(paths).length) return [];
  const errors: string[] = [];
  const images = evidenceImages(body);
  if (!images.length)
    errors.push(
      `Embed light and dark Before/After screenshots from https://media.botharness.ai/ (pnpm evidence:publish), or add the \`${EXEMPT_LABEL}\` label when nothing renders differently.`,
    );
  else {
    if (!images.some((i) => i.light)) errors.push('Add a light-theme screenshot: put "Light" (or 浅色) in its heading, caption or alt text.');
    if (!images.some((i) => i.dark)) errors.push('Add a dark-theme screenshot: put "Dark" (or 深色) in its heading, caption or alt text.');
    if (!(BEFORE.test(body) && AFTER.test(body))) errors.push('Label the screenshots Before and After (改前/改后) so reviewers can compare them.');
  }
  const review = field(body, 'Design review');
  if (!review)
    errors.push('Add a `Design review:` line under "Special things to note": what a person sees and does now, and which themes and languages you checked.');
  else if (review.toLowerCase().startsWith(REVIEW_PLACEHOLDER.toLowerCase()))
    errors.push('Replace the template text after `Design review:` with your answers.');
  return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({
    options: {
      title: { type: 'string', default: '' },
      'body-file': { type: 'string' },
      'paths-file': { type: 'string' },
      author: { type: 'string', default: '' },
      labels: { type: 'string', default: '' },
    },
  });
  const read = (file?: string) => (file ? readFileSync(file, 'utf8') : '');
  const paths = read(values['paths-file']).split(/\r?\n/u).filter(Boolean);
  const labels = values.labels
    .split(',')
    .map((l) => l.trim())
    .filter(Boolean);
  const errors = problems({ title: values.title, body: read(values['body-file']), author: values.author, labels, paths });
  if (errors.length) {
    const touched = uiPaths(paths);
    console.error(`PR visual evidence (${GUIDE}). UI files changed: ${touched.slice(0, 5).join(', ')}${touched.length > 5 ? ', …' : ''}`);
    console.error(`  ${errors.join('\n  ')}\nEdit the PR description or labels; this check reruns on edit.`);
    process.exitCode = 1;
  } else console.log(uiPaths(paths).length && !labels.includes(EXEMPT_LABEL) ? 'PR visual evidence: present' : 'PR visual evidence: not required for this PR');
}
