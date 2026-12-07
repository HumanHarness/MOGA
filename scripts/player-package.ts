// Builds @moga/player (packages/player/) into the files a registry item ships (packages/player/dist/), and the motion
// tokens it carries (packages/player/motion-tokens.json):
//   node scripts/player-package.ts           write them
//   node scripts/player-package.ts --check   fail when a committed file is not what the sources build (test/registry.test.ts)
// It also builds what else the Hub serves for use outside MOGA: motioncn, the CLI (packages/cli/dist), and the motion
// component spec for its MCP server (dist/spec.gen.ts).
// The player is the mechanism only: the springs and curves a component moves with are in it, its colours, shapes and
// type are not. Those are the theme preset (dist/theme.js), M3 Expressive's default scheme, which a page swaps for its own.
// The Hub serves dist/ through dist/files.gen.ts (hub/registry.ts), so it needs no build of its own.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as esbuild from 'esbuild';
import { DEFAULT_SEED, DEFAULT_VARIANT, flattenTokens, mergeTokens } from '../core/core.ts';
import type { TokenTree } from '../core/types.ts';
import kit from '../tokens/m3e.json' with { type: 'json' };
import video from '../tokens/tokens.json' with { type: 'json' };
import pkg from '../package.json' with { type: 'json' };

const REPO = path.resolve(import.meta.dirname, '..');
const SRC = path.join(REPO, 'packages/player');
const DIST = path.join(SRC, 'dist');
const check = process.argv.includes('--check');

/** Version of the player's API (the ctx it hands renderAt and the mount options), not of MOGA. */
export const PLAYER_VERSION = '0.2.0';
const BANNER = `// @moga/player ${PLAYER_VERSION}: plays a MOGA component outside MOGA (https://trymoga.app). MIT License, (c) 2026 HumanHarness.
// Built from packages/player/player.ts in github.com/humanharness/moga; the spec it follows is docs/motion-spec.md there.`;

// ---------------------------------------------------------------- tokens: motion into the player, the rest into the preset
const flat = flattenTokens(mergeTokens(kit as TokenTree, video as TokenTree), {
  seed: DEFAULT_SEED,
  variant: DEFAULT_VARIANT,
});
const isMotion = (p: string, t: { type?: string; value: unknown }) =>
  t.type === 'spring' ||
  t.type === 'transition' ||
  p.includes('.motion.') ||
  (t.value !== null && typeof t.value === 'object' && 'curve' in (t.value as object));
const sorted = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
const motion = sorted(Object.fromEntries(Object.entries(flat).filter(([p, t]) => isMotion(p, t))));
const look = sorted(Object.fromEntries(Object.entries(flat).filter(([p, t]) => !isMotion(p, t))));

// the stylesheet's :root block (type scale, typefaces, spacing, state layers: what is not a token in m3e.json), without
// its colour scheme, which the preset's tokens set on the host
const css = fs.readFileSync(path.join(REPO, 'runtime/m3e.css'), 'utf8').replace(/@font-face\s*{[^}]*}/g, '');
const root = /(?:^|\n):root\s*{([^}]*)}/.exec(css)?.[1] ?? '';
const rootVars = root
  .split(';')
  .map((l) => l.trim())
  .filter((l) => l.startsWith('--md-sys-') && !l.startsWith('--md-sys-color-'))
  .map((l) => l.replace(/'Google Sans Flex Variable'/g, "'Google Sans Flex Variable', 'Google Sans Flex'"));
const presetCss = `:root {\n${rootVars.map((l) => `  ${l};`).join('\n')}\n}\n`;

// ---------------------------------------------------------------- files
const files: Record<string, string> = {};
files['../motion-tokens.json'] = JSON.stringify(motion, null, 2) + '\n';
if (!check) fs.writeFileSync(path.join(SRC, 'motion-tokens.json'), files['../motion-tokens.json']);

const built = await esbuild.build({
  entryPoints: [path.join(SRC, 'player.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  write: false,
  legalComments: 'none',
  banner: { js: BANNER },
  // in --check, the motion tokens as they would be written, so a stale file is caught rather than built in
  plugins: [
    {
      name: 'motion',
      setup: (b) =>
        b.onLoad({ filter: /motion-tokens\.json$/ }, () => ({
          contents: files['../motion-tokens.json'],
          loader: 'json',
        })),
    },
  ],
});
files['player.js'] = built.outputFiles[0].text;

// the glue for each host, each its own file beside player.js: it imports the player (and react, remotion) as it is
for (const glue of ['hyperframes', 'react', 'remotion']) {
  const out = await esbuild.build({
    entryPoints: [path.join(SRC, `${glue}.ts`)],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
    legalComments: 'none',
    banner: { js: BANNER.replace('@moga/player', `@moga/player/${glue}`) },
    external: ['react', 'remotion'],
    plugins: [
      {
        name: 'siblings',
        setup: (b) => b.onResolve({ filter: /^\.\/(player|react)\.ts$/ }, (a) => ({ path: a.path.replace(/\.ts$/, '.js'), external: true })),
      },
    ],
  });
  files[`${glue}.js`] = out.outputFiles[0].text;
}
files['hyperframes.d.ts'] = `import type { Player } from './player.js';
/** Draws the player at the HyperFrames composition's time from start (seconds) on. Returns a function that stops following. */
export declare function follow(player: Player, o?: { start?: number }): () => void;
`;
files['react.d.ts'] = `import type { CSSProperties, ReactElement } from 'react';
import type { MountOptions, Player, Schema } from './player.js';
export type MotionDef = { tag: string; schema: Schema; mount(host: HTMLElement, o?: MountOptions): Player };
export type MotionProps = MountOptions & {
  motion: MotionDef; time?: number; frame?: number; playing?: boolean;
  onPlayer?: (p: Player | null) => void; className?: string; style?: CSSProperties;
};
export declare function Motion(p: MotionProps): ReactElement;
`;
files['remotion.d.ts'] = `import type { ReactElement } from 'react';
import type { MotionProps } from './react.js';
export type MotionClipProps = Omit<MotionProps, 'time' | 'frame' | 'playing' | 'width' | 'height' | 'fps'>;
export declare function MotionClip(p: MotionClipProps): ReactElement;
`;
files['player.d.ts'] = `${BANNER}
export type Theme = 'light' | 'dark';
export type Token = { type?: string; value: unknown; dark?: unknown };
export type ThemePreset = { name: string; tokens: Record<string, Token>; css?: string };
export type Schema = { title?: string; description?: string; properties: Record<string, { type?: string; default?: unknown }> };
export type Ctx = {
  theme: Theme; fps: number; frame: number; width: number; height: number; duration: number; seed: number;
  random: (i: number) => number; colors: Record<string, string>;
  ease: (ease: unknown, s: number, dur?: number) => number;
  tween: (a: unknown, b: unknown, ease: unknown, s: number, dur?: number) => unknown;
  token: (name: string) => unknown;
  wait: (w: Promise<unknown>) => void;
};
export type ComponentClass = CustomElementConstructor;
export type MountOptions = {
  props?: Record<string, unknown>; width?: number; height?: number; duration?: number; fps?: number;
  theme?: Theme; preset?: ThemePreset; seed?: number; loop?: boolean; fit?: boolean;
};
export type Player = {
  readonly element: HTMLElement;
  seek(t: number): void; frame(n: number): void; play(): void; pause(): void;
  set(o: Pick<MountOptions, 'props' | 'theme' | 'preset' | 'duration' | 'fit'>): void;
  readonly time: number; ready(): Promise<void>; destroy(): void;
};
export declare function defineMotion(tag: string, component: ComponentClass, schema: Schema): {
  tag: string; schema: Schema; mount(host: HTMLElement, o?: MountOptions): Player;
};
export declare function mount(host: HTMLElement, tag: string, component: ComponentClass, schema: Schema, o?: MountOptions): Player;
`;
const presetName = `m3-expressive/${DEFAULT_SEED}`;
files['theme.js'] = `// The theme preset @moga/player draws MOGA's components in: M3 Expressive's ${DEFAULT_SEED} scheme (${DEFAULT_VARIANT}), light
// and dark, from tokens/m3e.json in github.com/humanharness/moga. Pass another preset to mount() to draw them in your own
// colours, corners and type. Its type is Google Sans Flex: load it from Google Fonts, or set --md-sys-typeface-* to yours.
export default ${JSON.stringify({ name: presetName, tokens: look, css: presetCss })};
`;
files['theme.d.ts'] = `import type { ThemePreset } from './player.js';\ndeclare const preset: ThemePreset;\nexport default preset;\n`;
files['files.gen.ts'] = `// Generated by scripts/player-package.ts: the files of @moga/player a registry item ships (hub/registry.ts). Do not edit.
export const PLAYER_VERSION = ${JSON.stringify(PLAYER_VERSION)};
export const MOGA_VERSION = ${JSON.stringify(pkg.version)};
export const PLAYER_FILES: Record<string, string> = ${JSON.stringify(
  Object.fromEntries(
    ['player.js', 'player.d.ts', 'theme.js', 'theme.d.ts', 'hyperframes.js', 'hyperframes.d.ts', 'react.js', 'react.d.ts', 'remotion.js', 'remotion.d.ts'].map(
      (f) => [f, files[f]],
    ),
  ),
  null,
  1,
)};
`;

// the motion component spec, which the Hub's MCP server hands an agent (hub/mcp.ts read_spec)
files['spec.gen.ts'] = `// Generated by scripts/player-package.ts from docs/motion-spec.md. Do not edit.\nexport const MOTION_SPEC = ${JSON.stringify(
  fs.readFileSync(path.join(REPO, 'docs/motion-spec.md'), 'utf8'),
)};\n`;

// ---------------------------------------------------------------- motioncn, the CLI (packages/cli): one file, and the
// tarball npx runs it from (npx -y <hub>/cli.tgz), which the Hub serves
const CLI = path.join(REPO, 'packages/cli');
const cliJs = (
  await esbuild.build({
    entryPoints: [path.join(CLI, 'cli.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node18',
    write: false,
    legalComments: 'none',
  })
).outputFiles[0].text;
// npm refuses the bare name motioncn as too close to motion; the command the package installs is still motioncn
export const CLI_PACKAGE = 'motioncn-cli';
const cliPkg = JSON.stringify(
  {
    name: CLI_PACKAGE,
    version: PLAYER_VERSION,
    description: "MOGA Hub's motion components and design tokens from any terminal: search, show, add, tokens.",
    type: 'module',
    bin: { motioncn: 'cli.js' },
    engines: { node: '>=18' },
    license: 'MIT',
    homepage: 'https://motioncn.dev',
    // npm provenance checks that the package names the repository its workflow ran in
    repository: { type: 'git', url: 'git+https://github.com/HumanHarness/MOGA.git', directory: 'packages/cli' },
    keywords: ['motion', 'animation', 'components', 'shadcn', 'remotion', 'hyperframes', 'mcp'],
    files: ['cli.js', 'README.md'],
  },
  null,
  2,
);
const cliReadme = `# motioncn

Motion components your agent can install: animated titles, transitions, charts, callouts and backgrounds as plain web
code that plays the same in a page, React, Remotion and HyperFrames. Free, no account. Browse them at
[motioncn.dev](https://motioncn.dev).

\`\`\`sh
npx ${CLI_PACKAGE} add moga/launch/name-reveal [--react | --remotion]
\`\`\`

Installed (\`npm i -g ${CLI_PACKAGE}\`), the command is \`motioncn\`:

\`\`\`sh
motioncn search title          # find components
motioncn show moga/launch/name-reveal
motioncn add moga/launch/name-reveal [--react | --remotion]
motioncn tokens --format css   # the design tokens they are drawn in (css, tailwind, json)
\`\`\`

\`add\` writes a component's source and the player into your components folder (\`components.json\`'s alias when there is
one). Every component is also a shadcn registry item (\`npx shadcn@latest add https://motioncn.dev/r/<name>.json\`), and
agents can use the MCP server at \`https://motioncn.dev/mcp\`.
`;
// The tarball's gzip bytes depend on the zlib Node was built with (its deflate differs between arm64 and x64), so the
// committed one stays while it unpacks to the same tarball: the file is the same on every machine, and --check holds.
const tarball = tar({ 'package/package.json': cliPkg + '\n', 'package/cli.js': cliJs, 'package/README.md': cliReadme });
const cliTgz = (() => {
  const at = path.join(CLI, 'dist/files.gen.ts');
  const was = fs.existsSync(at) ? /\nexport const CLI_TGZ = (".*");\n/.exec(fs.readFileSync(at, 'utf8'))?.[1] : undefined;
  if (was) {
    const b64 = JSON.parse(was) as string;
    try {
      if (zlib.gunzipSync(Buffer.from(b64, 'base64')).equals(tarball)) return b64;
    } catch {}
  }
  return zlib.gzipSync(tarball, { level: 9 }).toString('base64');
})();
const cliFiles: Record<string, string> = {
  'dist/cli.js': cliJs,
  // packages/cli/dist is the package npm publishes (.github/workflows/motioncn-release.yml)
  'dist/package.json': cliPkg + '\n',
  'dist/README.md': cliReadme,
  'dist/files.gen.ts': `// Generated by scripts/player-package.ts: motioncn as the Hub serves it (/cli.js, /cli.tgz). Do not edit.
export const CLI_JS = ${JSON.stringify(cliJs)};
export const CLI_TGZ = ${JSON.stringify(cliTgz)};
`,
};

/** A ustar archive of these files, every byte fixed (no times, no owners), so the same sources make the same tarball. */
function tar(entries: Record<string, string>): Buffer {
  const blocks: Buffer[] = [];
  for (const [name, text] of Object.entries(entries)) {
    const body = Buffer.from(text);
    const h = Buffer.alloc(512);
    h.write(name, 0, 100);
    h.write((name.endsWith('.js') ? '0000755' : '0000644') + '\0', 100);
    h.write('0000000\0', 108);
    h.write('0000000\0', 116);
    h.write(body.length.toString(8).padStart(11, '0') + '\0', 124);
    h.write('00000000000\0', 136);
    h.write('        ', 148);
    h.write('0', 156);
    h.write('ustar\0' + '00', 257);
    let sum = 0;
    for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    blocks.push(h, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

const stale: string[] = [];
for (const [f, text] of Object.entries(cliFiles)) {
  const at = path.join(CLI, f);
  if (check) {
    if (!fs.existsSync(at) || fs.readFileSync(at, 'utf8') !== text) stale.push(path.relative(REPO, at));
  } else {
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
  }
}
fs.mkdirSync(DIST, { recursive: true });
for (const [f, text] of Object.entries(files)) {
  const at = path.join(DIST, f);
  if (check) {
    if (!fs.existsSync(at) || fs.readFileSync(at, 'utf8') !== text) stale.push(path.relative(REPO, at));
  } else fs.writeFileSync(at, text);
}
if (stale.length) {
  console.error(`stale: ${stale.join(', ')}. Run node scripts/player-package.ts`);
  process.exit(1);
}
console.log(check ? 'player files are current' : `wrote ${Object.keys(files).length} files; player.js ${(files['player.js'].length / 1024).toFixed(1)} KB`);
