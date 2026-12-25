// A large project made from a seed (#2049): what cold opens, resumed transfers and reference checks are measured and
// tested on. Nothing in it comes from a real project: names, words and bytes are drawn from the seed, so the same seed
// and scale make the same files, byte for byte, on any machine (the commits its notes and branches add carry times).
//
// What it holds, at every scale:
//   compositions/   TSX compositions nested several levels deep (each imports the next ones down), each with many
//                   elements (shapes, text, pictures, clips, sounds, placed components) and keyframes
//   components/     TSX components with parameters, placed in the compositions
//   media/          pictures, sounds and clips of several sizes, a few large clips (several Hub chunks each), an exact
//                   copy of one clip under another name, and, when the large clips are past one chunk, a cut of one
//                   that shares its first chunk: bytes two references share
//   fonts/          font files and the sheet that names them
//   locales/        a translation per language, of every text in the compositions
//   chats/          conversations with agent replies, one replaying a comparison of the four branches' pins
//   library/        review notes, left through the `note` operation as a person leaves them
//   .branches/      four project branches forked from one snapshot, each edited a few times; `pins` names the version
//                   of each the comparison asks for, and what it set
// Media bytes are random (AES-CTR from the seed), as compressed media are: no chunk compresses or repeats by chance.
//
//   node test/large-project.ts <dir> [small|medium|large] [seed]     writes one and prints what it holds
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FORMAT } from '../core/format-version.ts';
import { CHUNK } from '../ops/cloud.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';

export type Scale = {
  /** compositions, and how deep they nest (a composition imports up to two of the next level) */
  compositions: number;
  depth: number;
  /** drawn elements per composition, and keyframes on each animated attribute */
  elements: number;
  keyframes: number;
  components: number;
  /** media counts and sizes in bytes ([min, max] drawn per file) */
  pictures: number;
  pictureBytes: [number, number];
  sounds: number;
  soundBytes: [number, number];
  clips: number;
  clipBytes: [number, number];
  /** large clips, each this many bytes (more than CHUNK spans several chunks) */
  large: number;
  largeBytes: number;
  fonts: number;
  locales: number;
  notes: number;
  chats: number;
  /** edits per branch after its fork: each a version the branch keeps */
  branchEdits: number;
};

const KB = 1024;
const MB = 1024 * 1024;
export const SCALES = {
  // the fast test list: a second or two to make and to move
  small: {
    compositions: 6,
    depth: 3,
    elements: 20,
    keyframes: 3,
    components: 2,
    pictures: 8,
    pictureBytes: [4 * KB, 64 * KB],
    sounds: 3,
    soundBytes: [32 * KB, 128 * KB],
    clips: 3,
    clipBytes: [64 * KB, 512 * KB],
    large: 1,
    largeBytes: 2 * MB,
    fonts: 2,
    locales: 2,
    notes: 6,
    chats: 3,
    branchEdits: 2,
  },
  // a long film's project: hundreds of files and a few hundred MB, the large clips several chunks each
  medium: {
    compositions: 40,
    depth: 5,
    elements: 80,
    keyframes: 4,
    components: 10,
    pictures: 160,
    pictureBytes: [40 * KB, 1.5 * MB],
    sounds: 40,
    soundBytes: [200 * KB, 4 * MB],
    clips: 30,
    clipBytes: [1 * MB, 8 * MB],
    large: 2,
    largeBytes: 80 * MB,
    fonts: 6,
    locales: 4,
    notes: 40,
    chats: 12,
    branchEdits: 3,
  },
  // by hand only: about 3.3 GB, 1,508 files
  large: {
    compositions: 120,
    depth: 6,
    elements: 120,
    keyframes: 5,
    components: 24,
    pictures: 600,
    pictureBytes: [40 * KB, 3 * MB],
    sounds: 120,
    soundBytes: [200 * KB, 8 * MB],
    clips: 120,
    clipBytes: [2 * MB, 16 * MB],
    large: 4,
    largeBytes: 200 * MB,
    fonts: 12,
    locales: 8,
    notes: 120,
    chats: 40,
    branchEdits: 4,
  },
} satisfies Record<string, Scale>;
export type ScaleName = keyof typeof SCALES;

export const BRANCHES = ['A', 'B', 'C', 'D'];
/** The composition the branches edit and the element they move. */
export const BRANCHED = 'compositions/c0.tsx';
export const BRANCHED_ELEMENT = 'e0';
export const PIN_CHAT = 'cpins';

export type Pin = { branch: string; version: string; head: string; x: number };
export type LargeProject = {
  dir: string;
  scale: Scale;
  seed: number;
  /** what it holds, for the record */
  stats: {
    files: number;
    bytes: number;
    compositions: number;
    elements: number;
    keyframes: number;
    media: number;
    mediaBytes: number;
    largest: number;
    /** Hub chunks its files make, and how many distinct ones (shared bytes) */
    chunks: number;
    distinctChunks: number;
    commits: number;
    /** review notes and their replies' threads, as library/examples/ keeps them */
    notes: number;
    chats: number;
    branchVersions: number;
  };
  /** each branch's pinned version (an edit before its head) and the x it set there */
  pins: Pin[];
  /** pairs of media files that share bytes: the same file twice, or a cut sharing its first chunk */
  shared: { a: string; b: string; how: 'same' | 'first-chunk' }[];
  /** every composition's name, the outermost first */
  compositionNames: string[];
  remove(): void;
};

/** A stream of the seed's random numbers in [0, 1) (mulberry32). */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Writes `size` random bytes named by (seed, name) to abs, a MB at a time: the same bytes for the same names. head:
 * the file's first bytes (its kind's magic). from: start with the first `shareBytes` bytes of another name's stream. */
function writeRandom(abs: string, size: number, seed: number, name: string, head: Buffer, from?: { name: string; bytes: number }) {
  const cipher = (n: string) => {
    const key = crypto.createHash('sha256').update(`${seed}:${n}`).digest();
    return crypto.createCipheriv('aes-256-ctr', key, Buffer.alloc(16));
  };
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const fd = fs.openSync(abs, 'w');
  const zeros = Buffer.alloc(MB);
  try {
    let at = 0;
    const pour = (c: crypto.Cipheriv, until: number) => {
      while (at < until) {
        const n = Math.min(MB, until - at);
        const b = c.update(zeros.subarray(0, n));
        // the magic only at the very start of the file
        if (at === 0) head.copy(b, 0, 0, Math.min(head.length, n));
        fs.writeSync(fd, b, 0, n, at);
        at += n;
      }
    };
    if (from) pour(cipher(from.name), Math.min(size, from.bytes));
    pour(cipher(name), size);
  } finally {
    fs.closeSync(fd);
  }
}

const MAGIC = {
  png: Buffer.from('89504e470d0a1a0a', 'hex'),
  jpg: Buffer.from('ffd8ffe0', 'hex'),
  wav: Buffer.from('RIFF\0\0\0\0WAVEfmt ', 'latin1'),
  mp3: Buffer.from('ID3\x04\0\0', 'latin1'),
  mp4: Buffer.from('\0\0\0\x20ftypisom', 'latin1'),
  mov: Buffer.from('\0\0\0\x14ftypqt  ', 'latin1'),
  ttf: Buffer.from('0001000000', 'hex'),
};

const SYLLABLES = ['ka', 'lo', 'mi', 'nu', 'ra', 'se', 'ti', 'vo', 'ze', 'an', 'el', 'or', 'ush', 'ya', 'qi', 'bo'];
const COLORS = ['{md.sys.color.primary}', '{md.sys.color.secondary}', '{md.sys.color.tertiary}', '{md.sys.color.on-surface}', '{md.sys.color.surface}'];

/** Makes a large project in dir (a new temporary folder by default). */
export async function largeProject(o: { seed?: number; scale?: ScaleName | Scale; dir?: string } = {}): Promise<LargeProject> {
  const seed = o.seed ?? 1;
  const scale: Scale = typeof o.scale === 'object' ? o.scale : SCALES[o.scale ?? 'small'];
  const r = seeded(seed);
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const word = () => Array.from({ length: int(1, 3) }, () => pick(SYLLABLES)).join('');
  const sentence = (n = int(2, 6)) => {
    const s = Array.from({ length: n }, word).join(' ');
    return s[0]!.toUpperCase() + s.slice(1);
  };
  const dir = o.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'moga-large-'));
  fs.mkdirSync(dir, { recursive: true });
  const put = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  put('moga.json', JSON.stringify({ name: `Large ${seed}`, format: FORMAT, lang: 'zh' }, null, 2) + '\n');

  // media
  const pictures: string[] = [];
  const sounds: string[] = [];
  const clips: string[] = [];
  const shared: LargeProject['shared'] = [];
  for (let i = 0; i < scale.pictures; i++) {
    const ext = i % 3 ? 'png' : 'jpg';
    const rel = `media/pictures/p${i}.${ext}`;
    writeRandom(path.join(dir, rel), int(...scale.pictureBytes), seed, rel, MAGIC[ext]);
    pictures.push(rel);
  }
  for (let i = 0; i < scale.sounds; i++) {
    const ext = i % 2 ? 'mp3' : 'wav';
    const rel = `media/sounds/s${i}.${ext}`;
    writeRandom(path.join(dir, rel), int(...scale.soundBytes), seed, rel, MAGIC[ext]);
    sounds.push(rel);
  }
  for (let i = 0; i < scale.clips; i++) {
    const ext = i % 4 === 3 ? 'mov' : 'mp4';
    const rel = `media/clips/v${i}.${ext}`;
    writeRandom(path.join(dir, rel), int(...scale.clipBytes), seed, rel, MAGIC[ext]);
    clips.push(rel);
  }
  for (let i = 0; i < scale.large; i++) {
    const rel = `media/large/l${i}.mp4`;
    writeRandom(path.join(dir, rel), scale.largeBytes, seed, rel, MAGIC.mp4);
    clips.push(rel);
  }
  if (clips.length) {
    // the same clip imported twice under two names
    const a = clips[0]!;
    const b = `media/clips/v0-copy${path.extname(a)}`;
    fs.copyFileSync(path.join(dir, a), path.join(dir, b));
    clips.push(b);
    shared.push({ a, b, how: 'same' });
  }
  if (scale.large && scale.largeBytes > CHUNK) {
    // a cut of the first large clip: its first chunk is the same bytes
    const a = 'media/large/l0.mp4';
    const b = 'media/large/l0-cut.mp4';
    writeRandom(path.join(dir, b), CHUNK + Math.floor(scale.largeBytes / 4), seed, b, MAGIC.mp4, { name: a, bytes: CHUNK });
    clips.push(b);
    shared.push({ a, b, how: 'first-chunk' });
  }

  // fonts
  const families: string[] = [];
  const faces: string[] = [];
  for (let i = 0; i < scale.fonts; i++) {
    const rel = `fonts/f${i}.ttf`;
    writeRandom(path.join(dir, rel), int(40 * KB, 400 * KB), seed, rel, MAGIC.ttf);
    const family = `Face ${word()} ${i}`;
    families.push(family);
    faces.push(`@font-face { font-family: "${family}"; src: url("f${i}.ttf"); }`);
  }
  if (faces.length) put('fonts/fonts.css', faces.join('\n') + '\n');

  // components
  const components: string[] = [];
  for (let i = 0; i < scale.components; i++) {
    const name = `Part${i}`;
    put(
      `components/part${i}.tsx`,
      `export const params = {
  size: { type: 'number', default: ${int(40, 160)}, min: 0, max: 400, group: 'Shape' },
  color: { type: 'color', default: '${pick(COLORS)}', group: 'Look' },
  label: { type: 'string', default: '${sentence(2)}', group: 'Look' },
};

export default () => (
  <Group id="root">
    <Ellipse id="disc" w={size * 2} h={size * 2} fill="{md.sys.color.surface}" stroke={color} />
    <Rect id="bar" w={size * 3} h={size / 4} y={size * 1.2} fill={color} />
    <Text id="label" text={label} y={size * 1.6} size={size / 3} color={color} />
  </Group>
);
`,
    );
    components.push(name);
  }

  // compositions, the outermost first: level L holds the compositions at that depth, each importing up to two of the
  // next level down
  const n = Math.max(1, scale.compositions);
  const levels: number[][] = Array.from({ length: Math.max(1, scale.depth) }, () => []);
  for (let i = 0; i < n; i++) levels[i === 0 ? 0 : 1 + ((i - 1) % (levels.length - 1 || 1))]!.push(i);
  const levelOf = (i: number) => levels.findIndex((l) => l.includes(i));
  const texts = new Set<string>();
  let elements = 0;
  let keyframes = 0;
  const names = Array.from({ length: n }, (_, i) => `c${i}`);
  const keys = (lo: number, hi: number, dur: number) => {
    const at = Array.from({ length: scale.keyframes }, (_, k) => +((dur * k) / Math.max(1, scale.keyframes - 1)).toFixed(2));
    keyframes += at.length;
    return '[' + at.map((t) => `{ at: ${t}, value: ${int(lo, hi)} }`).join(', ') + ']';
  };
  for (let i = 0; i < n; i++) {
    const level = levelOf(i);
    const below = levels[level + 1] ?? [];
    const children = below.length ? [...new Set([below[i % below.length]!, below[(i * 7 + 1) % below.length]!])] : [];
    const dur = int(4, 20);
    const lines: string[] = [];
    const imports: string[] = [];
    for (const c of children) imports.push(`import C${c} from './c${c}.tsx';`);
    const used = new Set<number>();
    for (let e = 0; e < scale.elements; e++) {
      const id = `e${e}`;
      const x = keys(0, 1920, dur);
      const y = `{${int(0, 1080)}}`;
      const kind = e === 0 ? 0 : int(0, 7);
      elements++;
      if (kind === 0) lines.push(`    <Rect id="${id}" x={${x}} y=${y} w={${int(20, 600)}} h={${int(20, 400)}} fill="${pick(COLORS)}" />`);
      else if (kind === 1)
        lines.push(
          `    <Ellipse id="${id}" x={${int(0, 1920)}} y=${y} w={${int(20, 400)}} h={${int(20, 400)}} opacity={${keys(0, 1, dur)}} fill="${pick(COLORS)}" />`,
        );
      else if (kind === 2 || kind === 3) {
        const text = sentence();
        texts.add(text);
        const font = families.length && r() < 0.5 ? ` font="${pick(families)}"` : '';
        lines.push(`    <Text id="${id}" text="${text}" x={${x}} y=${y} size={${int(24, 120)}} color="${pick(COLORS)}"${font} />`);
      } else if (kind === 4 && pictures.length)
        lines.push(`    <Image id="${id}" src="${pick(pictures)}" x={${x}} y=${y} w={${int(100, 800)}} h={${int(100, 600)}} />`);
      else if (kind === 5 && clips.length)
        lines.push(
          `    <Video id="${id}" src="${pick(clips)}" start={${int(0, dur - 1)}} x={${int(0, 1920)}} y=${y} w={${int(320, 1280)}} h={${int(180, 720)}} />`,
        );
      else if (kind === 6 && sounds.length) lines.push(`    <Audio id="${id}" src="${pick(sounds)}" start={${int(0, dur - 1)}} />`);
      else if (components.length) {
        const c = int(0, components.length - 1);
        used.add(c);
        const label = sentence(2);
        texts.add(label);
        lines.push(`    <${components[c]} id="${id}" x={${x}} y=${y} size={${keys(20, 200, dur)}} label="${label}" />`);
      } else lines.push(`    <Rect id="${id}" x={${x}} y=${y} w={40} h={40} fill="${pick(COLORS)}" />`);
    }
    for (const c of used) imports.push(`import ${components[c]} from '../components/part${c}.tsx';`);
    for (const [k, c] of children.entries()) lines.push(`    <C${c} id="nest${k}" start={${int(0, Math.max(0, dur - 4))}} />`);
    put(
      `compositions/${names[i]}.tsx`,
      `${imports.join('\n')}${imports.length ? '\n\n' : ''}export const meta = { description: '${sentence()}' };

export default (
  <Composition id="${names[i]}" width={1920} height={1080} fps={30} duration={${dur}} background="{md.sys.color.surface}">
${lines.join('\n')}
  </Composition>
);
`,
    );
  }

  // translations of every text
  const langs = ['en', 'ja', 'fr', 'de', 'es', 'ko', 'it', 'pt'].slice(0, scale.locales);
  for (const lang of langs)
    put(`locales/${lang}.json`, JSON.stringify(Object.fromEntries([...texts].sort().map((t) => [t, `${lang}: ${sentence()}`])), null, 2) + '\n');

  // notes, through the operation a person's note goes through; branches from one snapshot
  const ctx = createContext(dir);
  const run = (op: string, args: Record<string, unknown>) => registry.run(op, args, ctx);
  for (let i = 0; i < scale.notes; i++) {
    const c = names[int(0, n - 1)]!;
    const made = (await run('note', { composition: c, t: +(r() * 3).toFixed(2), text: sentence(int(4, 12)), element: `e${int(0, scale.elements - 1)}` })) as {
      id?: string;
    };
    if (made.id && r() < 0.4) await run('note', { composition: c, id: made.id, text: sentence(int(3, 8)) });
  }
  const base = ((await run('snapshot', { name: 'Base' })) as { id: string }).id;
  const pins: Pin[] = [];
  let branchVersions = 0;
  for (const [b, branch] of BRANCHES.entries()) {
    let head = ((await run('fork_branch', { branch, base })) as { head: string }).head;
    branchVersions++;
    const versions: { version: string; x: number }[] = [];
    for (let k = 0; k < Math.max(1, scale.branchEdits); k++) {
      const x = 100 * (b + 1) + k;
      head = (
        (await run('set_branch_attr', { branch, expected: head, path: BRANCHED, element: BRANCHED_ELEMENT, attr: 'x', value: `{${x}}` })) as { head: string }
      ).head;
      versions.push({ version: head, x });
      branchVersions++;
    }
    // the pin is an earlier version when the branch has one: a cold copy must keep more than each head
    const pin = versions[Math.max(0, versions.length - 2)]!;
    pins.push({ branch, version: pin.version, head, x: pin.x });
  }

  // conversations; one replays a comparison of the pins
  const at = '2026-01-01T00:00:00.000Z';
  for (let i = 0; i < scale.chats; i++) {
    const id = i === 0 ? PIN_CHAT : `c${i}x${int(1000, 9999)}`;
    const messages = Array.from({ length: int(2, 12) }, (_, m) => ({
      id: `m${i}x${m}`,
      role: m % 2 ? 'agent' : 'user',
      at,
      status: 'done',
      text: sentence(int(6, 30)),
      tools: [] as unknown[],
    }));
    if (i === 0) {
      messages.push({
        id: `m${i}pins`,
        role: 'agent',
        at,
        status: 'done',
        text: 'Compare',
        tools: [
          {
            name: 'show_in_studio',
            input: { compare: pins.map((p) => ({ composition: 'c0', branch: p.branch, version: p.version })), t: 1.5 },
            ok: true,
            at: 0,
          },
        ],
      });
    }
    put(
      `chats/${id}.json`,
      JSON.stringify({ id, title: sentence(3), engine: 'codex', createdAt: at, composition: names[int(0, n - 1)], messages }, null, 2) + '\n',
    );
  }
  await ctx.renderer.close();

  const stats = measure(dir);
  return {
    dir,
    scale,
    seed,
    stats: {
      ...stats,
      compositions: n,
      elements,
      keyframes,
      media: pictures.length + sounds.length + clips.length,
      notes: fs.existsSync(path.join(dir, 'library/examples'))
        ? fs.readdirSync(path.join(dir, 'library/examples')).filter((f) => f.endsWith('.json')).length
        : 0,
      chats: scale.chats,
      branchVersions,
    },
    pins,
    shared,
    compositionNames: names,
    remove: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

/** Counts a project's files as a cloud save takes them (cloud.ts scan), and the Hub chunks they make. */
function measure(dir: string) {
  let files = 0;
  let bytes = 0;
  let mediaBytes = 0;
  let largest = 0;
  let chunks = 0;
  const distinct = new Set<string>();
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      const rel = path.relative(dir, abs).split(path.sep).join('/');
      if (e.isDirectory()) {
        if (rel !== 'out' && rel !== 'history/lock') walk(abs);
        continue;
      }
      const size = fs.statSync(abs).size;
      files++;
      bytes += size;
      largest = Math.max(largest, size);
      if (rel.startsWith('media/')) mediaBytes += size;
      const fd = fs.openSync(abs, 'r');
      try {
        for (let at = 0; at < size || (at === 0 && size === 0); at += CHUNK) {
          const b = Buffer.alloc(Math.min(CHUNK, size - at));
          fs.readSync(fd, b, 0, b.length, at);
          chunks++;
          distinct.add(crypto.createHash('sha256').update(b).digest('hex'));
          if (size === 0) break;
        }
      } finally {
        fs.closeSync(fd);
      }
    }
  };
  walk(dir);
  const commits = fs.existsSync(path.join(dir, 'history/commits.jsonl'))
    ? fs.readFileSync(path.join(dir, 'history/commits.jsonl'), 'utf8').split('\n').filter(Boolean).length
    : 0;
  return { files, bytes, mediaBytes, largest, chunks, distinctChunks: distinct.size, commits };
}

if (import.meta.main) {
  const [d, s = 'small', seed = '1'] = process.argv.slice(2);
  if (!d || !(s in SCALES)) {
    console.error('usage: node test/large-project.ts <dir> [small|medium|large] [seed]');
    process.exit(2);
  }
  const p = await largeProject({ dir: path.resolve(d), scale: s as ScaleName, seed: Number(seed) });
  console.log(JSON.stringify({ dir: p.dir, scale: s, seed: p.seed, stats: p.stats, pins: p.pins, shared: p.shared }, null, 2));
}
