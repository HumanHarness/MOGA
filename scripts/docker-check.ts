// The Docker image (Dockerfile) as an agent uses it: `doctor` finds nothing missing, and a still of two texts has both.
//   node scripts/docker-check.ts <image>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { blankHalves, TEXT_FILM } from './engine-build.ts';

const image = process.argv[2];
if (!image) throw new Error('name the image: node scripts/docker-check.ts <image>');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-docker-'));
fs.mkdirSync(path.join(dir, 'compositions'));
fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'text', lang: 'en' }));
fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), TEXT_FILM);
// the image starts the MCP server; the same program is the CLI
const moga = (...args: string[]) =>
  execFileSync('docker', ['run', '--rm', '-v', `${dir}:/project`, '--entrypoint', 'node', image, 'node_modules/moga-studio/dist/moga.js', ...args], {
    encoding: 'utf8',
  });
console.log(moga('doctor'));
const [still] = JSON.parse(moga('still', 'film', '0', '--project', '/project', '--json')) as { file: string }[];
const png = PNG.sync.read(fs.readFileSync(path.join(dir, still!.file)));
const missing = blankHalves(
  Uint8Array.from({ length: png.width * png.height }, (_, i) => png.data[i * 4]!),
  png.width,
);
if (missing.length) throw new Error(`${image} drew a still without its ${missing.join(' and ')} text`);
console.log('✓ it draws a still with its text');
