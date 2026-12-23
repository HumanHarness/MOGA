// MOGA's programs bundled for Node, as the npm package (scripts/npm-package.ts) and the desktop app
// (scripts/engine-build.ts) carry them, made so a process that stays up all day holds little of them:
//   - V8 keeps the source of every module it loads, one byte a character while all of it is Latin-1, else two: a single
//     letter past that doubles the whole file. esbuild escapes strings but not regular expressions, so what it leaves
//     is escaped here and a bundle is plain ASCII.
//   - What is imported only when it is used (a PDF reader, the MCP server) is a file of its own beside the program, read
//     then, not a part of the one file read at start.
import fs from 'node:fs';
import path from 'node:path';
import { build, type BuildOptions, type Metafile } from 'esbuild';
import { parseSync, Visitor } from 'oxc-parser';

const ROOT = path.resolve(import.meta.dirname, '..');

/** The programs, by the file each is in dist/: the CLI, the converter (ops/engine-render.ts converter()), the process a
 * transcription runs in (ops/speech-job.ts speechProgram()) and the one an extension's panel runs in (ops/panel/guest.ts
 * guestProgram()). */
export const PROGRAMS = {
  moga: 'cli/moga.ts',
  convert: 'engine/convert.ts',
  transcribe: 'ops/speech/process.ts',
  'panel-guest': 'ops/panel/process.ts',
};

/** `code` with every character past ASCII in its regular expressions written as an escape, which matches the same. */
export function asciiSource(code: string, name: string): string {
  const past = /[^\0-\x7f]/g;
  if (!past.test(code)) return code;
  const { program, errors } = parseSync(name, code);
  if (errors.length) throw new Error(`${name}: ${errors[0]!.message}`);
  let out = '';
  let from = 0;
  new Visitor({
    Literal(node) {
      if (!('regex' in node)) return;
      const escaped = code.slice(node.start, node.end).replace(past, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
      out += code.slice(from, node.start) + escaped;
      from = node.end;
    },
  }).visit(program);
  out += code.slice(from);
  const left = out.search(past);
  if (left >= 0) throw new Error(`${name}: not ASCII at "${out.slice(Math.max(0, left - 40), left + 20)}"`);
  return out;
}

/** Bundles `programs` into `dist`, which holds nothing else afterwards, and answers what each was made of. */
export async function bundlePrograms(
  dist: string,
  options: Pick<BuildOptions, 'packages' | 'external' | 'banner' | 'minifySyntax' | 'minifyWhitespace'>,
  programs: (keyof typeof PROGRAMS)[] = Object.keys(PROGRAMS) as (keyof typeof PROGRAMS)[],
): Promise<Metafile[]> {
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist, { recursive: true });
  return Promise.all(
    programs.map(async (program) => {
      const r = await build({
        ...options,
        absWorkingDir: ROOT,
        entryPoints: { [program]: PROGRAMS[program] },
        outdir: dist,
        // the CLI is what `moga serve` runs; the others end with their work, and transcribe.js starts itself again as a
        // worker by its own address
        splitting: program === 'moga',
        chunkNames: `${program}-[name]-[hash]`,
        // the packages' licences, beside the code instead of in it
        legalComments: 'external',
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node26',
        metafile: true,
        write: false,
        logLevel: 'warning',
      });
      for (const f of r.outputFiles)
        fs.writeFileSync(f.path, f.path.endsWith('.js') ? asciiSource(f.text, path.basename(f.path)) : f.contents, {
          mode: path.basename(f.path) === `${program}.js` ? 0o755 : 0o644,
        });
      return r.metafile;
    }),
  );
}
