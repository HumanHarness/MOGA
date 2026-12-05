// Project packages: the whole project packed for MOGA Hub's market (kind "project"), which hub_publish { project }
// publishes and hub_import or open_pack open as a new project. Part of the operation registry (DP6), listed with the
// other package operations (packages.ts).
import fs from 'node:fs';
import path from 'node:path';
import type { Operation } from '../operation.ts';
import { PACKAGE_TAGS } from './library-filing.ts';
import { fileName, LICENSES } from '../package-format.ts';
import { compositionCover } from '../item-covers.ts';
import { packProjectPackage, projectContents, type ProjectPackOptions } from '../project-package.ts';

export const PROJECT_PACKAGE_OPERATIONS: Operation[] = [
  {
    name: 'pack_project_package',
    writes: true,
    fr: 'FR1',
    description:
      "Pack the whole project into one package for MOGA Hub's market (kind project, a .mogapkg), at out/packages/<name>-<version>.mogapkg (or in `to`): its compositions and what they need, moga.json (without this computer's paths), TASTE.md, its tokens, assets, locales, its own components, skills, code rules and colour looks, how its library files them, and the media its compositions use (each at most 256 MB, 1 GB together; everything else up to 32 MB and 500 files). It leaves out renders, chats, the version history, golden frames, documents, feedback and judgements, media no composition uses and files a package cannot hold, and lists them in skipped with why. Its cover is its cover composition (composition, default the first) in light and dark. name defaults to the project's name in lowercase, title to the project's name, license to MIT. Whoever imports it (hub_import, open_pack) gets a new project of their own. Publish it with hub_publish { whole_project: true }.",
    input: {
      type: 'object',
      required: ['version'],
      properties: {
        version: { type: 'string', description: 'e.g. 1.0.0' },
        name: { type: 'string', description: 'Package name, e.g. @acme/launch-film' },
        title: { type: 'string' },
        description: { type: 'string' },
        license: { type: 'string', default: 'MIT', enum: [...LICENSES], description: 'SPDX id. The Hub takes open licences only' },
        tags: PACKAGE_TAGS,
        composition: { type: 'string', description: 'The composition its cover shows, listed first (default the first)' },
        to: { type: 'string', description: 'The folder to write it in (default out/packages)' },
        preview: { type: 'boolean', default: true, description: 'Put light and dark covers in it' },
      },
    },
    positional: ['version'],
    run: async (ctx, i) => {
      const warnings: string[] = [];
      const cover = projectContents(ctx.project, i.composition).compositions[0];
      const previews = i.preview !== false ? await compositionCover(ctx, cover, warnings) : undefined;
      const { bytes, manifest, skipped } = packProjectPackage(ctx.project, { ...(i as ProjectPackOptions), previews });
      const dir = i.to ? path.resolve(ctx.project.dir, i.to) : path.join(ctx.outDir, 'packages');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, fileName(manifest));
      fs.writeFileSync(file, bytes);
      const { files, ...m } = manifest;
      return {
        file,
        bytes: bytes.length,
        ...m,
        files: Object.keys(files),
        previews: Object.keys(previews ?? {}),
        ...(skipped.length ? { skipped } : {}),
        ...(warnings.length ? { warnings } : {}),
      };
    },
  },
];
