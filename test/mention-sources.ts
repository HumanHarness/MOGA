// Synthetic sources for the HTTP and Studio mention tests. Run against a throwaway project before opening the Studio:
// node test/mention-sources.ts <project folder> <empty code folder>
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { saveSite } from '../ops/sites.ts';

export async function seedMentionSources(project: string, folder: string) {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'Badge.tsx'), 'export const Badge = () => null;\n');
  const ctx = createContext(project);
  try {
    await registry.run('link_codebase', { path: folder, name: 'fixture-code' }, ctx);
  } finally {
    await ctx.renderer.close();
  }
  const dir = path.join(project, 'sites', 'fixture-site');
  fs.mkdirSync(dir, { recursive: true });
  return saveSite(project, 'fixture-site', {
    title: 'Local specimen',
    url: 'http://fixture.invalid/',
    shots: {},
    style: { description: '', colors: [], vars: {}, fonts: [], radii: [], headings: [], buttons: [] },
    full: { w: 800, h: 600 },
  });
}

if (import.meta.main) await seedMentionSources(process.argv[2]!, process.argv[3]!);
