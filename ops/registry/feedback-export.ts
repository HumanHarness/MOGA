// A beta tester's feedback, packed for the MOGA team (FR7): one zip with the project as it is (project.moga: its
// compositions, the history of every change, the conversations that made them, and every piece of feedback with the
// still, clip and frames it was given on), each composition's feedback as a trail (what the person said, what each fix
// changed, their verdict), the models the project's conversations used, and the log of the same days. The person sees
// the file and decides whether to send it; nothing is uploaded. Feedback ids in it are the `feedback_id` usage
// analytics sends, so the two can be read together. Part of the operation registry (DP6): ops/registry.ts lists these
// in OPERATIONS at their place.
import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';
import type { Entry } from '../../core/log.ts';
import type { Operation } from '../operation.ts';
import { packProject } from '../projects.ts';
import { Library } from '../library.ts';
import { trail } from '../trail.ts';
import { readUsage } from '../usage.ts';
import { logBundle } from '../log-store.ts';

const README = `# MOGA feedback export

What a beta tester gave on one project, to see what the screen showed, what they said and where the agent went wrong.

- manifest.json: when, which MOGA, how much feedback of each verdict, and the models the project's conversations used
- project.moga: the whole project (open it in MOGA with "Open a project file"): compositions, history/, chats/ and
  library/ (every piece of feedback with its still, clip and frame strip)
- feedback/<composition>.json: each composition's feedback as a trail: what was said, each fix field by field, the
  person's verdict on it
- feedback/assets-and-references.json: feedback on assets and reference videos
- usage.json: each model call the project's conversations made (engine, model, tokens, cost)
- log.json: MOGA's steps of the same days (the app's own too), with secrets and the home folder taken out

Feedback ids match \`feedback_id\` on the feedback events in usage analytics.
`;

/** Bytes as base64, where there is no Buffer (the web version runs in the tab). */
function base64(b: Uint8Array) {
  let s = '';
  for (let k = 0; k < b.length; k += 0x8000) s += String.fromCharCode(...b.subarray(k, k + 0x8000));
  return btoa(s);
}
const json = (v: unknown) => new TextEncoder().encode(JSON.stringify(v, null, 2));

export const FEEDBACK_EXPORT_OPERATIONS: Operation[] = [
  {
    name: 'export_feedback',
    writes: true,
    fr: 'FR7',
    description:
      "Pack this project's feedback for the MOGA team, for a beta tester to send: one zip with the whole project (project.moga: compositions, history, conversations, every piece of feedback with its still and clip), each composition's feedback as a trail (what was said, each fix, the verdict on it), the model calls of its conversations and the log of the last days (secrets and the home folder taken out). Nothing is uploaded. Returns the file's path, its URL under /files/ for the default destination, its size and how much feedback it holds; with inline, its bytes as base64 too.",
    input: {
      type: 'object',
      properties: {
        hours: { type: 'number', minimum: 1, maximum: 168, default: 168, description: 'How many hours of the log to include' },
        version: { type: 'string', description: "The app's version, as the app knows it" },
        entries: { type: 'array', items: { type: 'object' }, maxItems: 5000, description: "The app's own log entries" },
        to: { type: 'string', minLength: 1, description: 'Destination folder for the export' },
        inline: { type: 'boolean', default: false, description: "Also return the file's bytes, base64 (the web app saves them as a download)" },
      },
    },
    run: (ctx, i) => {
      const p = ctx.project;
      const all = new Library(p).examples({ all: true });
      const verdicts = { good: 0, bad: 0, none: 0 };
      for (const e of all) verdicts[e.verdict ?? 'none']++;
      const files: Record<string, Uint8Array> = {};
      for (const c of new Set(all.map((e) => e.composition).filter((c): c is string => !!c)))
        try {
          files[`feedback/${c}.json`] = json(trail(p, c));
        } catch {
          // a composition deleted since: its feedback is still in project.moga's library
        }
      const others = all.filter((e) => e.scope === 'asset' || e.scope === 'reference' || !e.composition);
      if (others.length) files['feedback/assets-and-references.json'] = json(others);
      const usage = readUsage().filter((r) => r.project === p.name);
      files['usage.json'] = json(usage);
      const exportedAt = new Date().toISOString();
      files['log.json'] = json(logBundle({ hours: i.hours ?? 168, level: 'debug', version: i.version, extra: i.entries as Entry[] | undefined }));
      files['manifest.json'] = json({
        format: 1,
        kind: 'moga-feedback',
        exportedAt,
        ...(i.version ? { version: i.version } : {}),
        project: p.name,
        feedback: { total: all.length, ...verdicts, framed: all.filter((e) => e.region).length },
        feedbackIds: all.map((e) => e.id),
        models: [...new Set(usage.map((r) => `${r.engine} ${r.provider}/${r.model}`))],
      });
      files['README.md'] = new TextEncoder().encode(README);
      files['project.moga'] = packProject(p.dir);
      const bytes = zipSync(files, { level: 6, mtime: new Date(1980, 0, 2) });
      const name = `moga-feedback-${p.name.replace(/[\\/:*?"<>|\s]/g, '-')}-${exportedAt.replace(/[:.]/g, '-')}.zip`;
      const dir = i.to ? path.resolve(p.dir, i.to) : path.join(ctx.outDir, 'feedback');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, name);
      fs.writeFileSync(file, bytes);
      return {
        path: file,
        ...(!i.to ? { url: `/files/feedback/${name}` } : {}),
        bytes: bytes.length,
        feedback: all.length,
        ...(i.inline ? { content: base64(bytes) } : {}),
      };
    },
  },
];
