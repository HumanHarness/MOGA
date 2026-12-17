// Publishes one reviewed PR screenshot or recording to Cloudflare R2, where PR bodies embed it, never to Git.
//   pnpm evidence:publish --file out/pr/after-light.png --source-sha <full sha the picture was taken from> --reviewed [--remove-local]
// The key is content-addressed (pr/<source sha12>/<sha256>.<ext>) on Tobs' media bucket, served at media.botharness.ai.
// A PNG goes up as lossless WebP when that is smaller (the same pixels, checked by decoding it back): 36–64% fewer bytes
// on Studio screenshots (#1785). The upload runs Wrangler with the machine's own Cloudflare login (or CLOUDFLARE_API_TOKEN), then reads the public
// URL back and checks its type, size and SHA-256 before it writes <file>.r2.json and prints the receipt.
// Ported from BotHarness/DeepSeekBot scripts/pr-evidence.mjs; see docs/agents/pr-visual-evidence.md.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, posix, resolve, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { decodeWebp, encodeWebpLossless } from '../ops/webp.ts';

export const ACCOUNT = '332e72d480d7cb3e60ee671d3ca0cad0';
export const BUCKET = 'botharness-media';
export const PUBLIC_BASE = 'https://media.botharness.ai';
export const MAX_BYTES = 100 * 1024 * 1024;
const WRANGLER = 'wrangler@4.95.0';
const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

export type Receipt = { version: 1; bucket: string; key: string; url: string; sourceSha: string; sha256: string; bytes: number; contentType: string };
export type Options = { filename: string; sourceSha?: string; reviewed?: boolean; removeLocal?: boolean };

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export function evidenceObject(o: { filename: string; bytes: Uint8Array; sourceSha?: string; reviewed?: boolean }): Receipt {
  if (!o.reviewed) throw new Error('Confirm privacy review with --reviewed before public upload');
  if (!/^[a-f0-9]{40}$/.test(o.sourceSha ?? '')) throw new Error('--source-sha must identify the full, frozen source commit');
  const extension = extname(o.filename).toLowerCase();
  const contentType = TYPES[extension];
  if (!contentType) throw new Error('Unsupported evidence type; publish a reviewed image or recording');
  if (o.bytes.length === 0 || o.bytes.length > MAX_BYTES) throw new Error('Evidence must be nonempty and at most 100 MiB; trim larger recordings');
  const digest = sha256(o.bytes);
  const sourceSha = o.sourceSha as string;
  const key = `pr/${sourceSha.slice(0, 12)}/${digest}${extension}`;
  return { version: 1, bucket: BUCKET, key, url: `${PUBLIC_BASE}/${key}`, sourceSha, sha256: digest, bytes: o.bytes.length, contentType };
}

export async function verifyEvidence(receipt: Receipt, fetcher: typeof fetch = fetch) {
  const response = await fetcher(receipt.url, { redirect: 'error', signal: AbortSignal.timeout(120_000), cache: 'no-store' });
  if (!response.ok || !response.body) throw new Error('Public R2 readback failed');
  if (response.headers.get('content-type')?.split(';')[0] !== receipt.contentType) {
    await response.body.cancel();
    throw new Error('Public R2 content type does not match');
  }
  const digest = createHash('sha256');
  let length = 0;
  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    length += chunk.length;
    if (length > receipt.bytes) throw new Error('Public R2 size does not match');
    digest.update(chunk);
  }
  if (length !== receipt.bytes || digest.digest('hex') !== receipt.sha256) throw new Error('Public R2 SHA-256 or size does not match');
}

/** How to run `npx <args>` without a shell. A shell joins the arguments into one line, and cmd.exe splits
 * `public, max-age=…` apart, so npm's own npx-cli.js runs on this Node; only where it is not found does it go
 * through the shell, every argument quoted for it. */
export function npxCall(
  args: string[],
  {
    platform = process.platform,
    execPath = process.execPath,
    exists = existsSync,
  }: { platform?: string; execPath?: string; exists?: (f: string) => boolean } = {},
): { command: string; args: string[]; shell: boolean } {
  const p = platform === 'win32' ? win32 : posix;
  const bin = p.dirname(execPath);
  // Windows installs npm beside node.exe; Unix one level up, under lib/
  const cli = [p.join(bin, 'node_modules', 'npm', 'bin', 'npx-cli.js'), p.join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js')].find(exists);
  if (cli) return { command: execPath, args: [cli, ...args], shell: false };
  if (platform !== 'win32') return { command: 'npx', args, shell: false };
  return { command: ['npx', ...args].map(cmdQuote).join(' '), args: [], shell: true };
}
/** One argument for cmd.exe: quoted when it holds a space or one of cmd's own characters. */
export const cmdQuote = (a: string) => (/^[\w@./:=+-]+$/.test(a) ? a : `"${a.replace(/"/g, '""')}"`);

export async function uploadEvidence(receipt: Receipt, bytes: Uint8Array) {
  const args = ['--yes', WRANGLER, 'r2', 'object', 'put', `${BUCKET}/${receipt.key}`, '--remote', '--pipe'];
  args.push('--content-type', receipt.contentType, '--cache-control', 'public, max-age=31536000, immutable');
  const call = npxCall(args);
  try {
    execFileSync(call.command, call.args, {
      input: bytes,
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 1024 * 1024,
      timeout: 300_000,
      env: { ...process.env, CI: 'true', CLOUDFLARE_ACCOUNT_ID: ACCOUNT, WRANGLER_SEND_METRICS: 'false' },
      shell: call.shell,
      windowsHide: true,
    });
  } catch {
    throw new Error('R2 upload failed; check Wrangler and Cloudflare account access privately');
  }
}

/** What goes up for a picture: a PNG as lossless WebP when that is smaller and decodes to the very same pixels, else the
 * file as it is. Evidence is for checking 1 px strokes and text, so it is never re-encoded lossily. */
export async function smallest(filename: string, bytes: Uint8Array): Promise<{ filename: string; bytes: Uint8Array }> {
  if (extname(filename).toLowerCase() !== '.png') return { filename, bytes };
  const png = PNG.sync.read(Buffer.from(bytes));
  const rgba = new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length);
  const webp = await encodeWebpLossless(rgba, png.width, png.height);
  if (webp.length >= bytes.length) return { filename, bytes };
  const back = await decodeWebp(webp);
  const same =
    back.width === png.width &&
    back.height === png.height &&
    Buffer.compare(Buffer.from(back.data.buffer, back.data.byteOffset, back.data.length), png.data) === 0;
  return same ? { filename: filename.replace(/\.png$/i, '.webp'), bytes: webp } : { filename, bytes };
}

export async function publishEvidence(options: Options, io = { upload: uploadEvidence, verify: verifyEvidence }) {
  const filename = resolve(options.filename);
  const stat = lstatSync(filename);
  if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Evidence must be a regular file of at most 100 MiB');
  const original = readFileSync(filename);
  const sent = await smallest(filename, original);
  const bytes = sent.bytes;
  const receipt = evidenceObject({ ...options, filename: sent.filename, bytes });
  await io.upload(receipt, bytes);
  await io.verify(receipt);
  const receiptPath = `${filename}.r2.json`;
  try {
    if (lstatSync(receiptPath).isSymbolicLink()) throw new Error('Refusing a symlink receipt');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o600 });
  if (options.removeLocal) {
    if (sha256(readFileSync(filename)) !== sha256(original)) throw new Error('Local evidence changed; retaining it instead of deleting');
    unlinkSync(filename);
  }
  return { ...receipt, localRemoved: Boolean(options.removeLocal) };
}

export function parseArgs(args: string[]): Options {
  const options: Partial<Options> = {};
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--reviewed') options.reviewed = true;
    else if (a === '--remove-local') options.removeLocal = true;
    else if (a === '--file' || a === '--source-sha') {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${a}`);
      if (a === '--file') options.filename = value;
      else options.sourceSha = value;
    } else throw new Error(`Unknown argument: ${a}`);
  }
  if (!options.filename) throw new Error('Provide --file, --source-sha and --reviewed');
  return options as Options;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.stdout.write(`${JSON.stringify(await publishEvidence(parseArgs(process.argv.slice(2))))}\n`);
  } catch (error) {
    process.stderr.write(`pr-evidence: ${(error as Error).message}\n`);
    process.exitCode = 1;
  }
}
