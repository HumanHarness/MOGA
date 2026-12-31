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

/** The programs, by the file each is in dist/: the CLI, the process a
 * transcription runs in (ops/speech-job.ts speechProgram()), the one an extension's panel runs in (ops/panel/guest.ts
 * guestProgram()) and the serve's thread that keeps the device's memory account (ops/broker.ts brokerProgram()). */
export const PROGRAMS = {
  moga: 'cli/packaged.ts',
  transcribe: 'ops/speech/process.ts',
  'panel-guest': 'ops/panel/process.ts',
  broker: 'ops/broker/process.ts',
};
/** What the npm package has besides: the plug-in DeepSeek Harness loads. */
const DSH = { dsh: 'integrations/dsh/plugin.ts' };

/** Who carries the programs, and what of their packages comes inside. */
const CARRIERS = {
  // the npm package: they are its dependencies
  npm: { packages: 'external' },
  // the desktop app: all but what is loaded from where it is installed
  app: {
    // @jsquash/webp: ops/webp.ts reads its .wasm from the installed package; hash-wasm: the frame decoders' worker
    // threads load it from where it is installed (ops/frame-decode.ts)
    external: ['@anthropic-ai/claude-agent-sdk', 'esbuild', '@jsquash/webp', 'hash-wasm', 'onnxruntime-web'],
    // packages written for CommonJS call require (and read __dirname) inside the ES module
    banner: {
      js: "import { createRequire as __mogaRequire } from 'node:module'; import { fileURLToPath as __mogaPath } from 'node:url'; import { dirname as __mogaDir } from 'node:path'; const require = __mogaRequire(import.meta.url); const __filename = __mogaPath(import.meta.url); const __dirname = __mogaDir(__filename);",
    },
  },
} satisfies Record<string, BuildOptions>;

/** `code` with every character past ASCII in its regular expressions written as an escape, which matches the same.
 * Anything else past ASCII is an error: esbuild escapes strings, and leaves out comments (below). */
export function asciiSource(code: string, name: string): string {
  const past = /[^\0-\x7f]/;
  if (!past.test(code)) return code;
  const { program, errors } = parseSync(name, code);
  if (errors.length) throw new Error(`${name}: ${errors[0]!.message}`);
  let out = '';
  let from = 0;
  new Visitor({
    Literal(node) {
      if (!('regex' in node)) return;
      // a backslash before such a character (\é) says nothing more, and goes: kept, it would escape the escape's own
      const escaped = code.slice(node.start, node.end).replace(/\\([^])|[^\0-\x7f]/g, (all, after?: string) => {
        const c = after ?? all;
        return c > '\x7f' ? '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0') : all;
      });
      out += code.slice(from, node.start) + escaped;
      from = node.end;
    },
  }).visit(program);
  out += code.slice(from);
  const left = out.search(past);
  if (left >= 0) throw new Error(`${name}: not ASCII at "${out.slice(Math.max(0, left - 40), left + 20)}"`);
  return out;
}

/** Bundles the programs into `dist`, which holds nothing else afterwards, and answers what each was made of. */
export async function bundlePrograms(dist: string, carrier: keyof typeof CARRIERS): Promise<Metafile[]> {
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist, { recursive: true });
  return Promise.all(
    Object.entries(carrier === 'npm' ? { ...PROGRAMS, ...DSH } : PROGRAMS).map(async ([program, entry]) => {
      const r = await build({
        ...CARRIERS[carrier],
        absWorkingDir: ROOT,
        entryPoints: { [program]: entry },
        outdir: dist,
        // the CLI is what `moga serve` runs; the others end with their work, and transcribe.js starts itself again as a
        // worker by its own address
        splitting: program === 'moga',
        chunkNames: `${program}-[name]-[hash]`,
        // smaller, with no comments, and the identifiers kept for error reports
        minifySyntax: true,
        minifyWhitespace: true,
        // the packages' licences, beside the code instead of in it
        legalComments: 'external',
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node24',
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
