// Design lint, layout/preview-steady: the preview's frame never moves because something came and went above it. A
// note that shows for a while (media still downloading, a refresh, a sync) and sits between the preview panel's header
// and its body pushes the frame down as it appears and pulls it back up as it goes, so the picture jumps under the
// person's eye (the media download note did). Such a state is a chip or an icon in the panel's header instead
// (StageRefresh, MediaChip), where it takes no height of its own. The check: in a <Panel id={PREVIEW}>, the panel's own
// children are its header (Toolbar), its body (a View) and the notes listed in STEADY, each there for as long as what
// the preview shows stays the same; anything else, a component or a conditional, is flagged.
import { parseSync } from 'vite';

/** The preview panel's own children that may stand between its header and its body, and why each never comes and goes
 * while the preview shows one thing. */
export const STEADY: Record<string, string> = {
  Toolbar: "the panel's header",
  View: "the panel's body",
  CopyNote: 'a composition copied from another project says so for as long as it is open, not for a while',
};

export type SteadyFinding = { rule: string; file: string; line: number; message: string; fix: string };
type Node = { type: string; start: number; end: number; [k: string]: unknown };

const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).type === 'string';
function walk(n: Node, f: (n: Node) => void) {
  f(n);
  for (const [k, v] of Object.entries(n)) {
    if (k === 'parent') continue;
    for (const x of Array.isArray(v) ? v : [v]) if (isNode(x)) walk(x, f);
  }
}
const nameOf = (n: unknown): string | null => (isNode(n) && (n.type === 'Identifier' || n.type === 'JSXIdentifier') ? String(n.name) : null);

/** Whether a JSX opening element is <Panel id={PREVIEW}>. */
function previewPanel(open: Node): boolean {
  if (nameOf(open.name) !== 'Panel') return false;
  return (open.attributes as Node[]).some(
    (a) =>
      a.type === 'JSXAttribute' &&
      nameOf(a.name) === 'id' &&
      isNode(a.value) &&
      a.value.type === 'JSXExpressionContainer' &&
      nameOf((a.value as Node).expression) === 'PREVIEW',
  );
}

export function checkPreviewSteady(files: { rel: string; text: string }[]): SteadyFinding[] {
  const out: SteadyFinding[] = [];
  for (const f of files) {
    if (!f.rel.startsWith('studio/') || !f.rel.endsWith('.tsx') || !f.text.includes('PREVIEW')) continue;
    const root = parseSync(f.rel, f.text, { lang: 'tsx' }).program as unknown as Node;
    const line = (i: number) => f.text.slice(0, i).split('\n').length;
    walk(root, (n) => {
      if (n.type !== 'JSXElement' || !previewPanel(n.openingElement as Node)) return;
      for (const c of n.children as Node[]) {
        if (c.type === 'JSXText' || (c.type === 'JSXExpressionContainer' && (c.expression as Node).type === 'JSXEmptyExpression')) continue;
        const name = c.type === 'JSXElement' ? nameOf((c.openingElement as Node).name) : null;
        if (name && name in STEADY) continue;
        out.push({
          rule: 'layout/preview-steady',
          file: f.rel,
          line: line(c.start),
          message: `${name ? `<${name}>` : 'a conditional child'} stands between the preview's header and its frame, which moves as it comes and goes`,
          fix: "Show the state as a chip or an icon in the preview's header (Toolbar in studio/features/preview.tsx, as StageRefresh and MediaChip do), or, if it stays for as long as the preview shows one thing, list it in STEADY (scripts/preview-steady.ts) with why.",
        });
      }
    });
  }
  return out;
}
