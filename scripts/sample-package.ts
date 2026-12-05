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
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';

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

  for (const s of SAMPLES) {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sample-'));
    fs.cpSync(path.join(REPO, s.dir), copy, { recursive: true, filter: (f) => !f.includes(`${path.sep}out`) && !f.includes(`${path.sep}golden`) });
    const ctx = createContext(copy);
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
