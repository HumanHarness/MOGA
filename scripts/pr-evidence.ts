// Publishes one reviewed PR screenshot or recording to Cloudflare R2, where PR bodies embed it, never to Git.
//   pnpm evidence:publish --file out/pr/after-light.png --source-sha <full sha the picture was taken from> --reviewed [--remove-local]
// The key is content-addressed (pr/<source sha12>/<sha256>.<ext>) on Tobs' media bucket, served at media.botharness.ai.
// The upload runs Wrangler with the machine's own Cloudflare login (or CLOUDFLARE_API_TOKEN), then reads the public
// URL back and checks its type, size and SHA-256 before it writes <file>.r2.json and prints the receipt.
// Ported from BotHarness/DeepSeekBot scripts/pr-evidence.mjs; see docs/agents/pr-visual-evidence.md.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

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

export async function uploadEvidence(receipt: Receipt, bytes: Uint8Array) {
  const args = ['--yes', WRANGLER, 'r2', 'object', 'put', `${BUCKET}/${receipt.key}`, '--remote', '--pipe'];
  args.push('--content-type', receipt.contentType, '--cache-control', 'public, max-age=31536000, immutable');
  try {
    execFileSync('npx', args, {
      input: bytes,
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 1024 * 1024,
      timeout: 300_000,
      env: { ...process.env, CI: 'true', CLOUDFLARE_ACCOUNT_ID: ACCOUNT, WRANGLER_SEND_METRICS: 'false' },
      shell: process.platform === 'win32',
      windowsHide: true,
    });
  } catch {
    throw new Error('R2 upload failed; check Wrangler and Cloudflare account access privately');
  }
}

export async function publishEvidence(options: Options, io = { upload: uploadEvidence, verify: verifyEvidence }) {
  const filename = resolve(options.filename);
  const stat = lstatSync(filename);
  if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Evidence must be a regular file of at most 100 MiB');
  const bytes = readFileSync(filename);
  const receipt = evidenceObject({ ...options, filename, bytes });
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
    if (sha256(readFileSync(filename)) !== receipt.sha256) throw new Error('Local evidence changed; retaining it instead of deleting');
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
