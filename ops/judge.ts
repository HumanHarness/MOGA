// The judge (DP5.1): a vision model reviews the stills of a composition before a person does, following
// judge/judge.md, against the project's taste (its style package's STYLE.md and its TASTE.md). It sees the contact
// sheets (light and dark), the lint report and the storyboard, and answers with a verdict, scores and timed notes.
// It cannot see motion: the motion rules audit that from the document's numbers. Notes are saved as feedback (feedback.ts) with author "judge", where agents and people already read them.
// The judge never edits the document beyond its own notes.
import fs from 'node:fs';
import { fromCompletion, recordUsage } from './usage.ts';
import path from 'node:path';
import type { Compiled, Layer, Note } from '../core/types.ts';
import { docLayers, groupAtTime, groupOf, layerOf } from '../core/core.ts';
import { asNote, notesOf, statusOf } from './feedback.ts';
import { REPO } from './project.ts';
import { contactSheet } from './render.ts';
import { isMark, Library, type Example } from './library.ts';
import { check, keyFrames, type VerifyContext } from './verify.ts';
import { relPath } from './rel.ts';

// read at call time, so a test (or a caller) can point the judge elsewhere
export const judgeModel = () => ({
  url: process.env.MOGA_JUDGE_URL || 'https://opencode.ai/inference/go/v1',
  // the newest DeepSeek model with vision on OpenCode Go
  model: process.env.MOGA_JUDGE_MODEL || 'deepseek-v4.1-flash',
});
const CRITERIA = ['legibility', 'hierarchy', 'composition', 'taste', 'copy'] as const;
export type Verdict = {
  verdict: 'pass' | 'revise';
  scores: Record<(typeof CRITERIA)[number], number>;
  /** A finding is the model's view of a moment: bad (to fix) or good (worth keeping). People agree or disagree. */
  notes: { t: number; layer?: string; text: string; verdict: 'good' | 'bad' }[];
  summary?: string;
};
export type JudgeResult = Verdict & { model: string; sheets: string[]; saved: Note[] };

// What the model reads instead of the JSON: the shots in order (each group, and the composition's own elements), with
// their time, transition and the words on screen.
function storyboard(c: Compiled) {
  const assets = c.doc.assets || {};
  const raw = new Map(docLayers(c.doc).map((x) => [x.layer.id, x.layer]));
  return c.groups
    .filter((g) => g.layers.length || g.parent !== null)
    .map((g) => ({
      ...(g.id ? { group: g.id } : {}),
      start: +g.start.toFixed(3),
      end: +g.end.toFixed(3),
      ...(g.parent !== null ? { transition: g.transition?.type ?? 'cut' } : {}),
      layers: g.layers.map((cl) => {
        const l: Layer = raw.get(cl.id) ?? { id: cl.id };
        const a = l.use ? assets[l.use] : undefined;
        const props = { ...a?.props, ...l.props } as Record<string, unknown>;
        const attrs = props.attrs as Record<string, unknown> | undefined;
        return {
          layer: l.id,
          type: l.type || a?.type,
          ...(cl.start !== g.start || cl.end !== g.end ? { start: +cl.start.toFixed(3), end: +cl.end.toFixed(3) } : {}),
          ...(props.text ? { text: props.text } : {}),
          ...(props.tag ? { component: props.tag, label: attrs?.label } : {}),
          motion: (l.motion || a?.motion || []).map((m) => m.use),
          ...(l.anim?.length || a?.anim?.length
            ? { handKeyed: [...(a?.anim || []), ...(l.anim || [])].map((x) => x.prop).filter((p, k, all) => all.indexOf(p) === k) }
            : {}),
        };
      }),
      fps: c.meta.fps,
    }));
}

function parse(text: string, duration: number): Verdict {
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  const v = JSON.parse(json) as Partial<Verdict>;
  if (v.verdict !== 'pass' && v.verdict !== 'revise') throw new Error(`judge: verdict must be pass or revise, got ${JSON.stringify(v.verdict)}`);
  const scores = Object.fromEntries(CRITERIA.map((k) => [k, Math.max(1, Math.min(5, Math.round(Number(v.scores?.[k]) || 1)))])) as Verdict['scores'];
  const notes = (Array.isArray(v.notes) ? v.notes : [])
    .filter((n) => n && typeof n.text === 'string' && n.text.trim())
    .map((n) => ({
      t: Math.max(0, Math.min(duration, Number(n.t) || 0)),
      ...(n.layer ? { layer: String(n.layer) } : {}),
      text: n.text.trim(),
      verdict: n.verdict === 'good' ? ('good' as const) : ('bad' as const),
    }));
  return { verdict: v.verdict, scores, notes, ...(v.summary ? { summary: String(v.summary) } : {}) };
}

export async function judge(ctx: VerifyContext, i: { composition: string; lang?: string; save?: boolean }): Promise<JudgeResult> {
  const JUDGE = judgeModel();
  const key = process.env.OPENCODE_GO_API_KEY;
  if (!key) throw new Error('judge: set OPENCODE_GO_API_KEY (the judge runs on OpenCode Go)');
  const tg = { composition: i.composition, ...(i.lang ? { lang: i.lang } : {}) };
  const c = ctx.project.compiled(tg);
  const duration = c.frames / c.meta.fps;
  const name = i.composition + (i.lang ? '-' + i.lang : '');
  const dir = path.join(ctx.outDir, 'judge', name);
  const sheets: string[] = [];
  for (const theme of ['light', 'dark'] as const) {
    const files = await ctx.renderer.stills(tg, keyFrames(c, 3), { theme, outDir: path.join(dir, 'frames') });
    sheets.push(contactSheet(files, path.join(dir, `sheet-${theme}.png`)));
  }
  const report = await check(ctx, { ...tg, render: true });
  const examples = new Library(ctx.project).examples();
  const openNotes = notesOf(ctx.project, i.composition).filter((n) => !n.mark && n.status !== 'resolved' && n.author !== 'judge');
  // what people said about the judge's earlier findings, across the project: rejected ones it must not raise again
  const answered = ctx.project.list('compositions').flatMap((name) =>
    notesOf(ctx.project, name)
      .filter((n) => n.author === 'judge' && n.answer)
      .map((n) => ({ ...n, composition: name })),
  );
  const how = fs.readFileSync(path.join(REPO, 'judge/judge.md'), 'utf8');
  const taste = ctx.project.taste();

  const system = `${how}

## The style: ${taste.style.name} (v${taste.style.version})

${taste.style.description}

${taste.prose.style}

## The project's TASTE.md

${taste.prose.project || '(none: the style alone applies)'}

Answer with JSON only:
{"verdict":"pass"|"revise","summary":"one sentence","scores":{${CRITERIA.map((k) => `"${k}":1-5`).join(',')}},"notes":[{"t":seconds,"layer":"element or group id, or omit","verdict":"bad"|"good","text":"bad: what to change and why; good: what works and should be kept, in one or two sentences"}]}
Scores are the five criteria above. Give a bad note for every score below 4, at the moment it shows, and a good note for a moment that clearly works (people agree or disagree with each, so say what you see, not only what is wrong). Contact sheet tiles are labelled with their time and frame. Use the element and group ids from the storyboard. Write notes in the language of the on-screen copy.`;
  const user = [
    {
      type: 'text',
      text: `Composition "${i.composition}"${i.lang ? ` in ${i.lang}` : ''}: ${duration.toFixed(2)} s at ${c.meta.fps} fps, ${c.meta.width}×${c.meta.height}.

Storyboard:
${JSON.stringify(storyboard(c), null, 1)}

Lint (${report.errors} errors, ${report.warnings} warnings):
${JSON.stringify(report.issues.map((x) => ({ rule: x.rule, layer: x.layer, message: x.message })))}

Bad examples people marked in this project (failures; flag anything that repeats one):
${JSON.stringify(examples.filter((e) => e.verdict === 'bad').map((e) => ({ scope: e.scope, scene: e.scene, layer: e.layer ?? e.track, note: e.note, tags: e.tags })))}

Good examples people marked (the bar to meet):
${JSON.stringify(examples.filter((e) => e.verdict === 'good').map((e) => ({ scope: e.scope, note: e.note, tags: e.tags })))}

Findings of yours people disagreed with (your view was wrong; do not say it again, here or anywhere alike):
${JSON.stringify(answered.filter((n) => n.answer === 'disagreed').map((n) => ({ composition: n.composition, scene: n.scene, layer: n.layer, verdict: n.verdict ?? 'bad', text: n.text, why: n.why })))}

Findings of yours people agreed with (keep seeing these):
${JSON.stringify(answered.filter((n) => n.answer === 'agreed').map((n) => ({ composition: n.composition, scene: n.scene, layer: n.layer, verdict: n.verdict ?? 'bad', text: n.text, why: n.why })))}

Open review notes from people:
${JSON.stringify(openNotes.map((n) => ({ t: n.t, scene: n.scene, text: n.text })))}

The two images are contact sheets of the key frames, light theme then dark theme.`,
    },
    ...sheets.map((f) => ({ type: 'image_url', image_url: { url: 'data:image/png;base64,' + fs.readFileSync(f).toString('base64') } })),
  ];

  const res = await fetch(JUDGE.url.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-opencode-session': `moga-judge-${name}` },
    body: JSON.stringify({
      model: JUDGE.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
    usage?: unknown;
    model?: string;
  };
  const used = fromCompletion(/opencode\.ai/.test(JUDGE.url) ? 'opencode-go' : new URL(JUDGE.url).hostname, body.model || JUDGE.model, body.usage);
  if (used) recordUsage({ ...used, engine: 'judge', purpose: 'judge', billing: used.billing ?? 'key', project: ctx.project.name });
  if (!res.ok) throw new Error(`judge: ${JUDGE.model} answered ${res.status}: ${body.error?.message || JSON.stringify(body).slice(0, 300)}`);
  const v = parse(body.choices?.[0]?.message?.content || '', duration);

  // the judge's notes replace its earlier open ones, so a re-run does not pile up duplicates
  let saved: Note[] = [];
  if (i.save !== false) {
    const lib = new Library(ctx.project);
    const stamp = Date.now().toString(36);
    for (const e of lib.examples({ composition: i.composition, all: true }))
      if (e.author === 'judge' && statusOf(e) !== 'resolved' && !e.answer && !isMark(e)) lib.remove(e.id);
    saved = v.notes.map((n, k) => {
      // the nested composition it sits in, as add_note keeps it
      const own = n.layer ? (layerOf(c, n.layer)?.group ?? groupOf(c, n.layer)?.id) : groupAtTime(c, n.t).id;
      const e: Example = {
        id: `j${stamp}${k}`,
        scope: 'frame',
        composition: i.composition,
        ...(own ? { scene: own } : {}),
        t: +n.t.toFixed(3),
        ...(n.layer ? { layer: n.layer } : {}),
        note: n.text,
        verdict: n.verdict,
        author: 'judge',
        status: 'open',
        tags: [],
        createdAt: new Date().toISOString(),
      };
      lib.save(e);
      return asNote(e);
    });
  }
  return { ...v, model: JUDGE.model, sheets: sheets.map((f) => relPath(ctx.project.dir, f)), saved };
}
