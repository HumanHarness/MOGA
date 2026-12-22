// Writes the catalogue of what an agent's tour can point at (ops/registry/guide-targets.json): every control the Studio
// gives a testID, with the panel it is drawn in, the words a person sees on it, and the file that draws it. The
// studio_map operation answers from it and show_in_studio checks a tour's steps against it, so an agent writing a
// tour on the spot names real places. It is read from the source, not guessed: a panel is what registerPanel names,
// and a control belongs to a panel when the file drawing it is reached from that panel's view through the Studio's own
// imports and from no other panel's. A testID built at run time (`item-${kind}-${name}`) is kept as a pattern with `*`.
//
//   node scripts/guide-targets.ts           write it
//   node scripts/guide-targets.ts --check   fail when the file is stale (pnpm lint)
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

const ROOT = path.resolve(import.meta.dirname, '..');
const STUDIO = path.join(ROOT, 'studio');
const OUT = path.join(ROOT, 'ops', 'registry', 'guide-targets.json');
const MAP = path.join(STUDIO, 'onboarding', 'features.yml');
const UNDESCRIBED = path.join(ROOT, 'ops', 'registry', 'guide-undescribed.json');

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return ['test', 'node_modules', 'ext', 'engine'].includes(e.name) ? [] : walk(p);
    return /\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts') ? [p] : [];
  });
const files = walk(STUDIO);
const src = new Map(files.map((f) => [f, fs.readFileSync(f, 'utf8')]));
const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join('/');

// ---- the Studio's words, by key (English and Chinese: what an agent writes a tour in)
const words = new Map<string, { en?: string; zh?: string }>();
for (const f of fs.readdirSync(path.join(STUDIO, 'locales'))) {
  const y = parse(fs.readFileSync(path.join(STUDIO, 'locales', f), 'utf8')) as Record<string, { en?: string; zh?: string }>;
  for (const [k, v] of Object.entries(y)) if (v && typeof v === 'object') words.set(k, { en: v.en, zh: v.zh });
}

// ---- imports between the Studio's own files
const resolveImport = (from: string, spec: string): string | null => {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), spec);
  for (const c of [base, `${base}.tsx`, `${base}.ts`, path.join(base, 'index.tsx'), path.join(base, 'index.ts')]) if (src.has(c)) return c;
  return null;
};
const imports = new Map<string, string[]>();
for (const [f, s] of src) {
  const out: string[] = [];
  for (const m of s.matchAll(/(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/g)) {
    const r = resolveImport(f, m[1]!);
    if (r) out.push(r);
  }
  imports.set(f, out);
}

// ---- the panels: registerPanel({ id, render: () => <View /> }), the view's file is the panel's root
const constants = new Map<string, string>();
for (const s of src.values()) for (const m of s.matchAll(/export const ([A-Z_]+) = '([a-z-]+)'/g)) constants.set(m[1]!, m[2]!);
type Panel = { id: string; title: { en?: string; zh?: string }; place?: string; root: string };
const panels: Panel[] = [];
for (const [f, s] of src) {
  for (const m of s.matchAll(/registerPanel\(\{([\s\S]*?)\n\s*\}\)/g)) {
    const body = m[1]!;
    const idm = body.match(/\bid:\s*(?:'([a-z-]+)'|([A-Z_]+))/);
    const view = body.match(/render:\s*\(\)\s*=>\s*<([A-Z]\w+)/)?.[1];
    const id = idm?.[1] ?? constants.get(idm?.[2] ?? '');
    if (!id || !view) continue;
    // the view is defined here or imported
    const from = s.match(new RegExp(`import\\s*\\{[^}]*\\b${view}\\b[^}]*\\}\\s*from\\s*['"]([^'"]+)['"]`))?.[1];
    const root = from ? resolveImport(f, from) : f;
    if (!root) continue;
    const titleKey = body.match(/tr\('(panel\.[\w.]+)'\)/)?.[1];
    panels.push({ id, title: (titleKey && words.get(titleKey)) || {}, place: body.match(/place:\s*'(\w+)'/)?.[1], root });
  }
}
panels.sort((a, b) => a.id.localeCompare(b.id));
const roots = new Set(panels.map((p) => p.root));
/** Files reached from a panel's root, not going on through another panel's root (a panel that opens another). */
const reach = (root: string) => {
  const seen = new Set([root]);
  const todo = [root];
  while (todo.length) {
    for (const n of imports.get(todo.pop()!) ?? []) {
      if (seen.has(n) || (roots.has(n) && n !== root)) continue;
      seen.add(n);
      todo.push(n);
    }
  }
  return seen;
};
const owners = new Map<string, string[]>();
for (const p of panels) for (const f of reach(p.root)) owners.set(f, [...(owners.get(f) ?? []), p.id]);

// ---- the controls: testID="…" (or a template), with the words on the same element
type Target = {
  id: string;
  panel: string | null;
  /** More than one panel draws it, or none does (the rail, Settings, the start screen, a dialog). */
  panels?: string[];
  kind: string;
  label?: { en?: string; zh?: string };
  file: string;
};
/** The words a person sees on the element: a `label`, `title`, `placeholder` or `hint` in its own opening tag, else the
 * text it starts with. */
const said = (attrs: string, after: string) => {
  for (const k of ['label', 'title', 'placeholder', 'hint']) {
    // the first of its words when it says one of several (`label={on() ? tr('a') : tr('b')}`)
    const m = attrs.match(new RegExp(`\\b${k}=\\{[^}]*?\\btr\\('([\\w.]+)'`));
    if (m && words.has(m[1]!)) return words.get(m[1]!);
    const lit = attrs.match(new RegExp(`\\b${k}="([^"]+)"`));
    if (lit) return { en: lit[1], zh: lit[1] };
  }
  const child = after.match(/^\s*\{tr\('([\w.]+)'/);
  return child ? words.get(child[1]!) : undefined;
};
/** Where the opening tag that starts at `open` ends: its `>` outside braces and quotes (an arrow's `=>` is inside braces). */
const tagEnd = (s: string, open: number) => {
  let depth = 0;
  let quote = '';
  for (let k = open + 1; k < s.length; k++) {
    const c = s[k]!;
    if (quote) {
      if (c === quote && s[k - 1] !== '\\') quote = '';
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return k;
  }
  return s.length;
};
const found = new Map<string, Target>();
for (const [f, s] of src) {
  // the guide's own card and stepper are what a tour draws, never a place it points at
  if (!f.endsWith('.tsx') || f.endsWith(path.join('features', 'guide.tsx'))) continue;
  for (const m of s.matchAll(/testID=(?:"([a-z0-9-]+)"|\{`([^`]+)`\})/g)) {
    const id = m[1] ?? m[2]!.replace(/\$\{[^}]+\}/g, '*');
    // an id that is almost all filled in at run time (`${a}-${b}`) says nothing about where it is
    if (!/^[a-z0-9*-]+$/.test(id) || id.replace(/[*-]/g, '').length < 3) continue;
    // the element the testID is on: back to its opening tag, on to the end of that tag (or a little of its children)
    // the element the testID is on: the last tag opened before it, to the end of that tag
    let open = -1;
    for (const o of s.slice(0, m.index).matchAll(/<([A-Z][\w.]*|[a-z]+)[\s/>]/g)) open = o.index;
    const tag = s.slice(open + 1).match(/^([A-Z][\w.]*|[a-z]+)/)?.[1] ?? '';
    const close = tagEnd(s, open);
    const attrs = s.slice(open, close + 1);
    const after = s.slice(close + 1, close + 120);
    const own = owners.get(f) ?? [];
    const t: Target = {
      id,
      panel: own.length === 1 ? own[0]! : null,
      ...(own.length > 1 ? { panels: own } : {}),
      kind: tag,
      ...(said(attrs, after) ? { label: said(attrs, after) } : {}),
      file: rel(f),
    };
    const had = found.get(id);
    // one testID drawn in several places: keep the first, widen its panels
    if (had) {
      const all = [...new Set([...(had.panels ?? (had.panel ? [had.panel] : [])), ...(t.panels ?? (t.panel ? [t.panel] : []))])];
      if (all.length > 1) Object.assign(had, { panel: null, panels: all });
      had.label ??= t.label;
    } else found.set(id, t);
  }
}
const targets = [...found.values()].sort((a, b) => (a.panel ?? '~').localeCompare(b.panel ?? '~') || a.id.localeCompare(b.id));

// ---- the map (studio/onboarding/features.yml): what each panel is for, and each feature with the controls that do it
type Words = { title: string; what: string };
type Feature = { id: string; panel?: string; en: Words; zh: Words; controls: string[]; keywords?: string[] };
const map = parse(fs.readFileSync(MAP, 'utf8')) as { panels: Record<string, { en: string; zh: string }>; features: Feature[] };
const problems: string[] = [];
const patternOf = (id: string) =>
  targets.find((t) => t.id === id) ??
  targets.find(
    (t) =>
      t.id.includes('*') &&
      new RegExp(
        `^${t.id
          .split('*')
          .map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
          .join('[^]+')}$`,
      ).test(id),
  );
for (const p of panels)
  if (!map.panels?.[p.id]?.en || !map.panels[p.id]!.zh) problems.push(`panel "${p.id}" does not say what it is for (panels.${p.id} en and zh)`);
for (const k of Object.keys(map.panels ?? {})) if (!panels.some((p) => p.id === k)) problems.push(`panels.${k}: the Studio has no panel "${k}"`);
const ids = new Set<string>();
/** Each control's features, by the catalogue's id (a pattern's, for a control named by its filled-in id). */
const featuresOf = new Map<string, string[]>();
for (const f of map.features ?? []) {
  if (ids.has(f.id)) problems.push(`feature "${f.id}" twice`);
  ids.add(f.id);
  if (!f.en?.title || !f.en.what || !f.zh?.title || !f.zh.what) problems.push(`feature "${f.id}": title and what in en and zh`);
  if (f.panel && !panels.some((p) => p.id === f.panel)) problems.push(`feature "${f.id}": no panel "${f.panel}"`);
  if (!f.controls?.length) problems.push(`feature "${f.id}": name the controls that do it`);
  for (const c of f.controls ?? []) {
    const t = patternOf(c);
    if (!t) problems.push(`feature "${f.id}": the Studio has no control "${c}" (renamed or removed?)`);
    else featuresOf.set(t.id, [...(featuresOf.get(t.id) ?? []), f.id]);
  }
}
// a control a person sees words on is a feature's, or waits in the list of those not described yet, which only shrinks
const undescribed = targets.filter((t) => t.label && !featuresOf.has(t.id)).map((t) => t.id);
const before: string[] = fs.existsSync(UNDESCRIBED) ? JSON.parse(fs.readFileSync(UNDESCRIBED, 'utf8')).controls : undescribed;
const waiting = new Set(before);
const fresh = undescribed.filter((id) => !waiting.has(id));
for (const id of fresh) {
  const t = targets.find((x) => x.id === id)!;
  problems.push(
    `new control "${id}" (${t.label?.zh ?? t.label?.en}, ${t.file}) is in no feature: add it to a feature's controls in studio/onboarding/features.yml`,
  );
}
const shrunk = before.filter((id) => undescribed.includes(id));

const json = `${JSON.stringify(
  {
    note: 'Written by scripts/guide-targets.ts from the Studio source and studio/onboarding/features.yml; do not edit. What the Studio can do and where (studio_map), and what a tour (show_in_studio { tour }) can point at.',
    panels: panels.map((p) => ({ id: p.id, title: p.title, what: map.panels?.[p.id] ?? {}, place: p.place, file: rel(p.root) })),
    features: (map.features ?? []).map((f) => ({
      id: f.id,
      panel: f.panel ?? null,
      en: f.en,
      zh: f.zh,
      controls: f.controls,
      ...(f.keywords ? { keywords: f.keywords } : {}),
    })),
    targets: targets.map((t) => ({ ...t, ...(featuresOf.has(t.id) ? { features: featuresOf.get(t.id) } : {}) })),
  },
  null,
  1,
)}\n`;
const undescribedJson = `${JSON.stringify({ note: 'Controls with words on them that no feature in studio/onboarding/features.yml names yet. It may only shrink: describe them there.', controls: shrunk }, null, 1)}\n`;
const same = (file: string, text: string) =>
  fs.existsSync(file) && JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8'))) === JSON.stringify(JSON.parse(text));
if (process.argv.includes('--check')) {
  // the content, not the bytes: the formatter lays the files out its own way
  if (!same(OUT, json)) problems.push('ops/registry/guide-targets.json is stale: run node scripts/guide-targets.ts');
  if (!same(UNDESCRIBED, undescribedJson)) problems.push('ops/registry/guide-undescribed.json can shrink: run node scripts/guide-targets.ts');
  if (problems.length) {
    console.error(`studio map:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
} else {
  if (problems.length) {
    console.error(`studio map:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  fs.writeFileSync(OUT, json);
  fs.writeFileSync(UNDESCRIBED, undescribedJson);
  const by = new Map<string, number>();
  for (const t of targets) by.set(t.panel ?? '(window)', (by.get(t.panel ?? '(window)') ?? 0) + 1);
  console.log(`${targets.length} targets, ${panels.length} panels: ${[...by].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(`${map.features.length} features; ${shrunk.length} controls with words not in a feature yet`);
}
