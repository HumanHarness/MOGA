// The monkey's film as it is now, rendered in a second project from an empty cache: the oracle both
// test/monkey-pixels.test.ts and formal/bake-cache/check.mjs compare keys against.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { frameRange } from '../../core/core.ts';
import { createContext } from '../../ops/context.ts';
import { registry } from '../../ops/registry.ts';
import { ROOT } from './catalogue.ts';
import type { monkeyProject } from './project.ts';

type Project = Awaited<ReturnType<typeof monkeyProject>>;

/** A cold project beside `p`: `render(label)` copies what the film reads into it and renders every frame. */
export function coldProject(p: Project) {
  const coldDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-cold-'));
  fs.writeFileSync(path.join(coldDir, 'moga.json'), JSON.stringify({ name: 'monkey cold' }));
  fs.mkdirSync(path.join(coldDir, 'compositions'));
  const cold = createContext(coldDir);
  return {
    cold,
    /** Every frame of the film from an empty cache: the PNGs, their RGBA digests, and `bytes`, a digest of the files
     * under media/, the kept sites and the linked video (a preview frame's key names no file stamp, core/bake-key.ts, so it is held to
     * one picture only while these bytes stay the same). */
    async render(label: string) {
      // The media files as they are now, and the media table: the project names a file by its id once it has read a
      // document naming it by path (ops/media-ids.ts), and without the table the cold project would draw no picture.
      fs.rmSync(path.join(coldDir, 'media'), { recursive: true, force: true });
      fs.cpSync(path.join(p.dir, 'media'), path.join(coldDir, 'media'), { recursive: true });
      // moga.json (the file of the project's own tokens, the videos it links) and those tokens; none when it names none
      // now, though it did before (a restore to before they were brought in)
      const config = JSON.parse(fs.readFileSync(path.join(p.dir, 'moga.json'), 'utf8')) as { tokens?: string };
      for (const f of fs.readdirSync(coldDir)) if (/^tokens.*\.json$/.test(f)) fs.rmSync(path.join(coldDir, f));
      if (config.tokens) fs.copyFileSync(path.join(p.dir, config.tokens), path.join(coldDir, config.tokens));
      fs.writeFileSync(path.join(coldDir, 'moga.json'), JSON.stringify({ ...config, name: 'monkey cold' }));
      // The project's components and kept sites, as they are now.
      for (const d of ['components', 'sites', 'assets']) {
        fs.rmSync(path.join(coldDir, d), { recursive: true, force: true });
        fs.cpSync(path.join(p.dir, d), path.join(coldDir, d), { recursive: true, preserveTimestamps: true });
      }
      // the taste, whose colours and motion presets a frame reads (a rule accepted into it, row 13)
      fs.rmSync(path.join(coldDir, 'TASTE.md'), { force: true });
      if (fs.existsSync(path.join(p.dir, 'TASTE.md'))) fs.copyFileSync(path.join(p.dir, 'TASTE.md'), path.join(coldDir, 'TASTE.md'));
      fs.mkdirSync(path.join(coldDir, 'library'), { recursive: true });
      fs.copyFileSync(path.join(p.dir, 'library', 'media.json'), path.join(coldDir, 'library', 'media.json'));
      const under = (d: string) =>
        (fs.readdirSync(path.join(p.dir, d), { recursive: true }) as string[]).map((f) => `${d}/${f}`).filter((f) => fs.statSync(path.join(p.dir, f)).isFile());
      const bytes = createHash('sha256')
        .update(
          [...p.mediaFiles(), ...under('sites'), ...p.linked.filter((f) => fs.existsSync(f))]
            .sort()
            .map(
              (f) =>
                f +
                '=' +
                createHash('sha256')
                  .update(fs.readFileSync(path.resolve(p.dir, f)))
                  .digest('hex'),
            )
            .join('\n'),
        )
        .digest('hex');
      // The same compositions: one deleted or renamed goes, and the nested ones come before the film, which names them.
      const names = p.names();
      for (const name of cold.project.list('compositions')) if (!names.includes(name)) await registry.run('delete_composition', { name }, cold);
      for (const name of [...names.filter((n) => n !== ROOT), ROOT])
        await registry.run('put_composition', { name, composition: JSON.parse(p.read(name)) }, cold);
      fs.rmSync(cold.renderer.cacheDir(), { recursive: true, force: true });
      const target = { composition: ROOT };
      const out = await cold.renderer
        .run(cold.renderer.renderToCache(target, { range: frameRange(cold.project.compiled(target)), scale: 1, quality: 97, alpha: true, workers: 1 }))
        .catch((e: unknown) => {
          if (process.env.MONKEY_OUT) {
            fs.mkdirSync(process.env.MONKEY_OUT, { recursive: true });
            for (const name of names)
              fs.copyFileSync(path.join(cold.project.dir, 'compositions', name + '.json'), path.join(process.env.MONKEY_OUT, name + '.json'));
          }
          throw new Error(`rendering the film after ${label} failed: ${(e as Error).message}`, { cause: e });
        });
      const pngs = out.files.map((f) => PNG.sync.read(fs.readFileSync(f)));
      const pixels = pngs.map((png) => createHash('sha256').update(png.data).digest('hex'));
      return { cached: out.cached, pngs, pixels, bytes };
    },
    async close() {
      await cold.renderer.close();
      fs.rmSync(coldDir, { recursive: true, force: true });
    },
  };
}
