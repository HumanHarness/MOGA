// The showcase look for the Studio's demo project: the Tobs teaser remade with live footage, textures and glows
// (examples/showcase). The footage comes from Mixkit, whose licence does not allow passing the files on, so it is fetched
// here, cut and kept in a cache (~/.moga/cache/showcase) rather than committed.
//   node scripts/showcase.ts <project dir>   adds the footage and textures to <dir>/media and makes its teaser the remade one
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const HERE = path.join(REPO, 'examples/showcase');

type Clip = { file: string; mixkit: number; from: number; dur: number };

/** Puts the showcase footage, textures and words in the project; `showcaseFilm` then puts the film there. */
export async function showcase(dir: string): Promise<void> {
  const media = path.join(dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  const cache = path.join(os.homedir(), '.moga', 'cache', 'showcase');
  fs.mkdirSync(cache, { recursive: true });
  const { clips } = JSON.parse(fs.readFileSync(path.join(HERE, 'media.json'), 'utf8')) as { clips: Clip[] };
  for (const c of clips) {
    const cut = path.join(cache, c.file);
    if (!fs.existsSync(cut)) {
      const raw = path.join(cache, `${c.mixkit}.mp4`);
      if (!fs.existsSync(raw)) {
        const res = await fetch(`https://assets.mixkit.co/videos/${c.mixkit}/${c.mixkit}-720.mp4`);
        if (!res.ok) throw new Error(`Mixkit clip ${c.mixkit}: HTTP ${res.status}`);
        fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
      }
      const cutArgs = ['-nostdin', '-v', 'error', '-y', '-ss', String(c.from), '-i', raw, '-t', String(c.dur), '-an'];
      const encode = ['-vf', 'scale=1280:720', '-c:v', 'libx264', '-crf', '24', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
      execFileSync('ffmpeg', [...cutArgs, ...encode, cut]);
    }
    fs.copyFileSync(cut, path.join(media, c.file));
  }
  // its new lines in English, next to the example's own
  const en = path.join(dir, 'locales', 'en.json');
  if (fs.existsSync(en)) {
    const words = { ...JSON.parse(fs.readFileSync(en, 'utf8')), ...JSON.parse(fs.readFileSync(path.join(HERE, 'en.json'), 'utf8')) };
    fs.writeFileSync(en, JSON.stringify(words, null, 2) + '\n');
  }
  for (const f of fs.readdirSync(path.join(HERE, 'textures'))) fs.copyFileSync(path.join(HERE, 'textures', f), path.join(media, f));
}

/** Writes the remade teaser over the project's own. */
export function showcaseFilm(dir: string): void {
  const to = path.join(dir, 'compositions');
  fs.rmSync(path.join(to, 'teaser'), { recursive: true, force: true });
  fs.cpSync(path.join(HERE, 'compositions'), to, { recursive: true });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = path.resolve(process.argv[2] ?? '.');
  await showcase(dir);
  showcaseFilm(dir);
  console.log(path.join(dir, 'compositions/teaser.tsx'));
}
