// The example projects in TSX import MOGA's components as any project does, from a copy in packages/@moga/<pack>/. The
// components are written in engine/library/<pack>/, so after a change there this copies them into the examples again:
//   node scripts/example-packages.ts          brings every example's copies up to date
// `behind` names the copies that are not the library's; test/example-packages.test.ts holds it to none, so scene CI
// (scripts/scene-ci.ts) draws the components as they are.
import fs from 'node:fs';
import path from 'node:path';
import { Project, REPO } from '../ops/project.ts';
import { libraryPackage } from '../ops/registry/convert-project.ts';
import { importSource, sourceHash, sourceRecords } from '../ops/source-packages.ts';

const EXAMPLES = path.join(REPO, 'examples');

/** Each example's copies that differ from the library, with the package to bring in. */
export function behind(): { project: Project; name: string; bytes: Uint8Array }[] {
  const out: ReturnType<typeof behind> = [];
  for (const e of fs.readdirSync(EXAMPLES)) {
    const dir = path.join(EXAMPLES, e);
    if (!fs.existsSync(path.join(dir, 'moga.json'))) continue;
    const project = new Project(dir);
    for (const name of Object.keys(sourceRecords(project)).filter((n) => n.startsWith('@moga/'))) {
      const { bytes, manifest } = libraryPackage(name.slice('@moga/'.length));
      if (sourceHash(dir, name) !== manifest.hash) out.push({ project, name, bytes });
    }
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`)
  for (const { project, name, bytes } of behind()) {
    importSource(project, bytes, { replace: true });
    console.log(`${path.relative(REPO, project.dir)}: ${name} brought up to date`);
  }
