// MOGA's sample project, which MOGA no longer ships: the official project packages @moga/sample (Chinese, from
// examples/sample) and @moga/sample-en (any other language, from examples/sample-en) on MOGA Hub's Marketplace. The start
// screen's 发现项目 pins the one in the Studio's language first, and the onboarding tour opens it (studio/features/guide.tsx
// OFFICIAL_SAMPLE). This packs each from a copy (packing renders its covers into out/), and with --publish sends it to
// the Hub as MOGA (MOGA_HUB_TOKEN, MOGA's admin token; MOGA_HUB_URL for another Hub, `pnpm hub:local` while testing).
//   node scripts/sample-package.ts [--version 1.0.0] [--publish]
// The package keeps the sample's name as its title, so the copy a person opens is named as the tour looks for it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { layersOf } from '../core/core.ts';
import { buildError, readProjectComponents } from '../ops/components.ts';
import { createContext, type Context } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { actAsMoga } from '../ops/hub.ts';

/** Each official sample: where it is made, its package name, its title (the sample's name in its language) and the
 * composition its cover shows. */
export const SAMPLES = [
  {
    dir: 'examples/sample',
    name: '@moga/sample',
    title: 'MOGA 样例工程',
    composition: 'promo',
    tags: ['product-demo', 'promo'],
    description: 'MOGA 自己的宣传片：合成、组件、素材和音乐都在里面，跟着引导 6 步上手。',
  },
  {
    dir: 'examples/sample-en',
    name: '@moga/sample-en',
    title: 'MOGA sample project',
    composition: 'moga-promo',
    tags: ['product-demo', 'promo'],
    description: "MOGA's own promo film, with its compositions, components, footage and music: the 6-step tour starts here.",
  },
] as const;

/**
 * What keeps a sample from drawing all it shows: a component that does not load or build, and a layer, in any
 * composition or one nested in it, naming a component the project does not have (lint component/unknown) or that the
 * stage is not given (component/build), so it draws nothing. Packing refuses a sample with any, and
 * test/sample-package.test.ts opens each packed sample in a fresh MOGA home and asks.
 */
export function sampleProblems(ctx: Context): string[] {
  const out: string[] = [];
  const dir = ctx.project.dir;
  const { components, problems } = readProjectComponents(dir);
  for (const p of problems) out.push(`components/${p.tag}: ${p.error}`);
  for (const c of components) {
    const why = buildError(dir, c.tag);
    if (why) out.push(`components/${c.tag}: ${why}`);
  }
  const known = ctx.project.components();
  for (const name of ctx.project.list('compositions')) {
    const c = ctx.project.compiled({ composition: name });
    for (const l of [c, ...Object.values(c.nested ?? {})].flatMap(layersOf)) {
      if (l.type !== 'component') continue;
      const tag = String(l.props.tag ?? '');
      if (!known[tag]) out.push(`${name} ${l.id}: component/unknown <${tag}> is not one of the project's components`);
      else if (!c.doc.components?.[tag]) out.push(`${name} ${l.id}: component/build <${tag}> is not given to the stage`);
    }
  }
  return out;
}

// run as a script, not when another script reads SAMPLES (scripts/hub-local.ts)
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await main();

async function main() {
  const arg = (flag: string) => {
    const at = process.argv.indexOf(flag);
    return at > 0 ? process.argv[at + 1] : undefined;
  };
  const version = arg('--version') ?? '1.0.0';
  const publish = process.argv.includes('--publish');
  if (publish && !process.env.MOGA_HUB_TOKEN) throw new Error("publishing as @moga/ needs MOGA's admin token in MOGA_HUB_TOKEN");
  if (publish) actAsMoga();

  for (const s of SAMPLES) {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sample-'));
    fs.cpSync(path.join(REPO, s.dir), copy, { recursive: true, filter: (f) => !f.includes(`${path.sep}out`) && !f.includes(`${path.sep}golden`) });
    const ctx = createContext(copy);
    const problems = sampleProblems(ctx);
    if (problems.length) throw new Error(`${s.name} does not draw all it shows:\n  ${problems.join('\n  ')}`);
    const input = { whole_project: true, version, name: s.name, title: s.title, description: s.description, composition: s.composition, tags: [...s.tags] };
    const r = (await registry.run(publish ? 'hub_publish' : 'pack_project_package', input, ctx)) as {
      file: string;
      bytes?: number;
      warnings?: string[];
      skipped?: { path: string; why: string }[];
    };
    console.log(`${publish ? 'published' : 'packed'} ${s.name}@${version} (${r.file})`);
    for (const w of r.warnings ?? []) console.log(`  warning: ${w}`);
    for (const k of r.skipped ?? []) console.log(`  left out ${k.path}: ${k.why}`);
    // packing rendered its covers: the browser it started would keep this script running
    await ctx.renderer.close();
  }
}
