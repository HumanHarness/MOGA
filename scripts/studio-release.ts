// Releases the desktop Studio so installed copies update themselves (studio/features/update.tsx, nsh/updater).
//
// Downloads live on Cloudflare R2 behind https://download.trymoga.app (DOWNLOADS): every version's files stay under
// v<version>/, releases.json at the root lists the versions newest first with each platform's file, size and SHA-256
// (the website's download buttons read it), and latest.json + latest.json.sig at the root are the updater's signed
// manifest. The GitHub release v<version> gets the same files, and collects each OS's archives before publishing.
//
//   node scripts/studio-release.ts keys --github <owner/repo> | --url <https://…/latest.json>
//       Once: makes the key that signs update manifests (~/.config/moga/keys/update.secret, never committed) and
//       writes the source and the public key into studio/nsh.json "updater".
//   node scripts/studio-release.ts package [--sign "<Developer ID Application: …>"] [--notary-profile <profile>]
//       On each OS (macOS, then Windows and Linux): packages the Studio for this machine into out/release/ as the
//       archive the updater downloads (MOGA-<version>-<os>-<arch>.tar.gz / .zip; macOS gets one for Apple silicon and one for Intel). Windows
//       also gets the installer, MOGA-<version>-windows-x86_64-setup.exe (needs Inno Setup 6); the zip is the portable copy. Linux
//       also gets an AppImage, which updates itself from its own archive; the .tar.gz is the copy to unpack. With --sign and
//       --notary-profile (`xcrun notarytool store-credentials`) the macOS app is signed, notarized, stapled and
//       archived again. Beside each archive goes its engine as an npm package (moga-studio-<os>-<arch>-<version>.tgz,
//       scripts/engine-package.ts), which the workflow npm-publish.yml takes from the GitHub release.
//   node scripts/studio-release.ts upload
//       Uploads this machine's archives (and installer) to the GitHub release v<version> (made if missing, as a draft until publish).
//   node scripts/studio-release.ts publish [--bucket <r2 bucket>] [--notes <CHANGES.md> [--notes en=<CHANGES.en.md>]]
//       Once every OS has uploaded: downloads the release's archives, writes latest.json signed with the update key,
//       puts the archives, installer and notes on R2, then releases.json, then latest.json last (so no app or page sees a
//       version whose files are missing), and publishes the GitHub release. Without --notes, the notes are this
//       version's entry in studio/changelog.json, in Chinese and English, and the GitHub release's body is
//       that entry in English first, then Chinese (`release-notes`).
//   node scripts/studio-release.ts release-notes [<version>]
//       Prints that body, to fix a published release by hand: `… release-notes | gh release edit v<version> --notes-file -`. R2 goes through wrangler's own login.
//
// Add the version to studio/changelog.json, then raise "version" and "build" in studio/nsh.json, and MOGA_VERSION in
// core/extension-manifest.ts, before packaging: the updater offers only a newer version.
// Before publishing, go through docs/release-checklist.md on each OS.
// Needs the pinned nsh (node scripts/setup-nsh.ts); upload and publish need gh, publish also wrangler (logged in to the trymoga.app account).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEngine, clearEngine, linuxFfmpeg, nodeTarget } from './engine-build.ts';
import { engineTarball, packEngine } from './engine-package.ts';
import { ENGINE_PLATFORMS } from '../ops/engine-package.ts';
import { usePinnedNsh } from './setup-nsh.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STUDIO = path.join(REPO, 'studio');
const MANIFEST = path.join(STUDIO, 'nsh.json');
const OUT = path.join(REPO, 'out/release');
const KEYS = process.env.MOGA_KEYS ?? path.join(os.homedir(), '.config/moga/keys');
const UPDATE_KEY = path.join(KEYS, 'update');
const DOWNLOADS = 'https://download.trymoga.app';
const BUCKET = 'moga-downloads';

type NshJson = { name: string; version: string; build: number; updater?: { github?: string; url?: string; publicKey?: string } };
const app = (): NshJson => JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));

const [command, ...rest] = process.argv.slice(2);
function flag(name: string) {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
}
function flags(name: string) {
  return rest.flatMap((a, i) => (a === `--${name}` && rest[i + 1] ? [rest[i + 1]] : []));
}
function run(cmd: string, args: string[], cwd = REPO, env?: Record<string, string>) {
  console.log(`$ ${cmd} ${args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
  execFileSync(cmd, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
}
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Runs `pack` with moga-native's `libav` feature on, so the Linux Studio decodes video with the FFmpeg the app carries
 * and needs none installed. A build from source has no such FFmpeg, so studio/nsh.json is put back as it was. */
function withLibav(pack: (env: Record<string, string>) => void) {
  const { env } = linuxFfmpeg();
  const kept = [MANIFEST, path.join(STUDIO, 'nsh.lock')].map((file) => ({ file, text: fs.readFileSync(file) }));
  const manifest = JSON.parse(kept[0]!.text.toString()) as { dependencies: Record<string, { features?: string[] }> };
  manifest.dependencies['moga-native']!.features = ['libav'];
  try {
    fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
    pack(env);
  } finally {
    for (const { file, text } of kept) fs.writeFileSync(file, text);
  }
}

/** The archives of this version in out/release, as `nsh package` names them for the updater. */
function archives(version: string) {
  if (!fs.existsSync(OUT)) return [];
  const re = new RegExp(`-${version.replace(/\./g, '\\.')}-(macos|windows|linux)-[^.]+\\.(tar\\.gz|zip|AppImage)$`);
  return fs
    .readdirSync(OUT)
    .filter((f) => re.test(f))
    .map((f) => path.join(OUT, f));
}

/** The Windows installer of this version in out/release, as `package` renames it from `nsh package`'s <name>-setup.exe.
 * The website offers it; the updater keeps taking the zip. */
function installers(version: string) {
  if (!fs.existsSync(OUT)) return [];
  const re = new RegExp(`-${version.replace(/\./g, '\\.')}-windows-[^.]+-setup\\.exe$`);
  return fs
    .readdirSync(OUT)
    .filter((f) => re.test(f))
    .map((f) => path.join(OUT, f));
}

/** The engine's npm packages of this version in out/release (scripts/engine-package.ts). */
function engines() {
  return ENGINE_PLATFORMS.map((p) => path.join(OUT, engineTarball(...(p.split('-') as [string, string])))).filter((f) => fs.existsSync(f));
}

/** The GitHub repository whose release v<version> collects every OS's archives and carries the notes. */
function repoOf(a: NshJson) {
  return a.updater?.github ?? 'HumanHarness/MOGA';
}

type Download = { url: string; size: number; sha256: string };
/** The website's key for a download: macos-arm64, macos-x64, windows-x64, linux-x64; a universal Mac file would be both.
 * With a Windows installer, the installer is windows-x64 and the zip windows-x64-portable; with an AppImage, it is
 * linux-x64 and the .tar.gz linux-x64-portable. */
function platformsOf(file: string, all: string[]): string[] {
  const m = /-(macos|windows|linux)-([a-z0-9_]+)(-setup\.exe|\.tar\.gz|\.zip|\.AppImage)$/.exec(file);
  if (!m) return [];
  const arch = m[2] === 'universal' ? ['arm64', 'x64'] : [m[2] === 'aarch64' ? 'arm64' : m[2] === 'x86_64' ? 'x64' : m[2]];
  const installed = { windows: '-setup.exe', linux: '.AppImage' }[m[1]!];
  const portable = installed && m[3] !== installed && all.some((f) => f.endsWith(installed)) ? '-portable' : '';
  return arch.map((x) => `${m[1]}-${x}${portable}`);
}
const TYPES: Record<string, string> = {
  '.zip': 'application/zip',
  '.exe': 'application/vnd.microsoft.portable-executable',
  '.AppImage': 'application/vnd.appimage',
};
const contentType = (name: string) => TYPES[path.extname(name)] ?? 'application/gzip';
function r2Put(bucket: string, key: string, file: string, type: string, cache: string) {
  run('npx', ['wrangler', 'r2', 'object', 'put', `${bucket}/${key}`, '--remote', '--file', file, '--content-type', type, '--cache-control', cache]);
}
/** Puts this version on R2: its archives, installers and notes under v<version>/, then releases.json with this version on top
 * (older versions kept), then the updater's latest.json and its signature, last. */
function toR2(version: string, bucket: string, downloads: string[], written: string[]) {
  const forever = 'public, max-age=31536000, immutable';
  const platforms: Record<string, Download> = {};
  for (const f of downloads) {
    const name = path.basename(f);
    r2Put(bucket, `v${version}/${name}`, f, contentType(name), forever);
    const bytes = fs.readFileSync(f);
    const d = { url: `${DOWNLOADS}/v${version}/${name}`, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    for (const p of platformsOf(name, downloads)) platforms[p] = d;
  }
  for (const f of written.filter((x) => x.startsWith('notes.'))) r2Put(bucket, `v${version}/${f}`, path.join(OUT, f), 'text/markdown; charset=utf-8', forever);
  type Listing = { latest: string; versions: { version: string; date: string; notes: string; platforms: Record<string, Download> }[] };
  let listing: Listing = { latest: version, versions: [] };
  try {
    listing = JSON.parse(execFileSync('curl', ['-fsSL', `${DOWNLOADS}/releases.json`], { encoding: 'utf8' })) as Listing;
  } catch {
    console.log('no releases.json yet: this is the first version on R2');
  }
  const log = JSON.parse(fs.readFileSync(path.join(STUDIO, 'changelog.json'), 'utf8')) as { versions: { version: string; date: string }[] };
  const date = log.versions.find((v) => v.version === version)?.date ?? new Date().toISOString().slice(0, 10);
  listing = {
    latest: version,
    versions: [{ version, date, notes: `https://trymoga.app/changelog#v${version}`, platforms }, ...listing.versions.filter((v) => v.version !== version)],
  };
  const list = path.join(OUT, 'releases.json');
  fs.writeFileSync(list, `${JSON.stringify(listing, null, 2)}\n`);
  const fresh = 'public, max-age=300';
  r2Put(bucket, 'releases.json', list, 'application/json', fresh);
  r2Put(bucket, 'latest.json.sig', path.join(OUT, 'latest.json.sig'), 'application/octet-stream', fresh);
  r2Put(bucket, 'latest.json', path.join(OUT, 'latest.json'), 'application/json', fresh);
}

type ChangelogEntry = { version: string; date: string; summary: Record<'zh' | 'en', string>; changes: Record<'zh' | 'en', string>[] };
function changelogEntry(version: string) {
  const log = JSON.parse(fs.readFileSync(path.join(STUDIO, 'changelog.json'), 'utf8')) as { versions: ChangelogEntry[] };
  return log.versions.find((x) => x.version === version) ?? fail(`studio/changelog.json has no ${version}: add what it brings first, or give --notes`);
}

/** The GitHub release's body: this version's changelog entry in English first, then Chinese. */
function releaseBody(v: ChangelogEntry) {
  const part = (lang: 'en' | 'zh', heading: string) => `## ${heading}\n\n${v.summary[lang]}\n\n${v.changes.map((c) => `- ${c[lang]}`).join('\n')}\n`;
  return `${part('en', 'English')}\n${part('zh', '中文')}`;
}

/** This version's entry in studio/changelog.json as notes files, Chinese first (the release's own notes), then English. */
function changelogNotes(version: string) {
  const v = changelogEntry(version);
  fs.mkdirSync(OUT, { recursive: true });
  return (['zh', 'en'] as const).map((lang) => {
    const file = path.join(OUT, `CHANGES.${lang}.md`);
    fs.writeFileSync(file, `${v.summary[lang]}\n\n${v.changes.map((c) => `- ${c[lang]}`).join('\n')}\n`);
    return lang === 'zh' ? file : `en=${file}`;
  });
}

if (command === 'keys') {
  const github = flag('github');
  const url = flag('url');
  if (!github === !url) fail('give one source: --github <owner/repo> or --url <https://…/latest.json>');
  if (url && !url.startsWith('https://')) fail('the updater only reads HTTPS manifests');
  fs.mkdirSync(KEYS, { recursive: true });
  if (!fs.existsSync(`${UPDATE_KEY}.secret`)) run('nsh', ['keygen', UPDATE_KEY]);
  const a = app();
  a.updater = { ...(github ? { github } : { url }), publicKey: fs.readFileSync(`${UPDATE_KEY}.pub`, 'utf8').trim() };
  fs.writeFileSync(MANIFEST, `${JSON.stringify(a, null, 2)}\n`);
  console.log(`studio/nsh.json now updates from ${github ?? url}. Keep ${UPDATE_KEY}.secret safe and out of git: losing it means a new app to every user.`);
} else if (command === 'package') {
  usePinnedNsh();
  const target = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux';
  const a = app();
  if (!a.updater) fail('studio/nsh.json has no "updater": run `keys` first, or the app will never look for updates');
  const sign = flag('sign');
  const profile = flag('notary-profile');
  fs.mkdirSync(OUT, { recursive: true });
  // an earlier package of this version (another arch, an unsigned try) would be taken for this one, then uploaded
  for (const f of [...archives(a.version), ...installers(a.version)].filter((f) => f.includes(`-${target}-`))) fs.rmSync(f);
  // a Mac download each for Apple silicon and Intel (smaller than one universal app); one build elsewhere
  // nsh takes arm64 | x86_64 and names the archives aarch64 | x86_64
  const builds =
    target === 'macos'
      ? [
          { arch: 'arm64', file: 'aarch64' },
          { arch: 'x86_64', file: 'x86_64' },
        ]
      : [{ arch: undefined, file: '' }];
  for (const [k, { arch, file }] of builds.entries()) {
    // the MOGA the app carries, for this OS and architecture (scripts/engine-build.ts); emptied again below
    await buildEngine(target, arch ?? process.arch, { sign, npm: k === 0 });
    const of = nodeTarget(target, arch ?? process.arch);
    const built = path.join(REPO, 'out', 'engine', `${target}-${of.arch}`);
    packEngine(of.plat, of.arch, path.join(built, 'bin'), OUT, path.join(built, 'licenses'));
    // without --sign, nsh (0.10, longbridge/nsh#6154) leaves the Mac app unsigned and writes no update archive: `-` signs
    // it ad hoc, as a test build has always been
    const signAs = sign ?? (target === 'macos' ? '-' : undefined);
    const args = ['package', '--target', target, '-o', OUT, ...(arch ? ['--arch', arch] : []), ...(signAs ? ['--sign', signAs] : [])];
    if (target === 'linux')
      withLibav((env) => run('nsh', [...args, '--format', 'appimage'], STUDIO, { ...env, NSH_APPIMAGETOOL: path.join(REPO, 'scripts/linux-appimagetool.sh') }));
    else run('nsh', args, STUDIO);
    const made = archives(a.version).filter((f) => f.includes(`-${target}-${file}`));
    const archive = made.find((f) => !f.endsWith('.AppImage'));
    if (!archive || (target === 'linux' && made.length < 2)) fail(`nsh package wrote no update archive for ${target}${arch ? ` ${arch}` : ''} in ${OUT}`);
    if (target === 'windows') {
      // nsh names the installer <name>-setup.exe whatever the version; the release keeps every version's under v<version>/
      const setup = path.join(OUT, `${a.name}-setup.exe`);
      if (!fs.existsSync(setup))
        fail(`nsh package wrote no installer (${setup}): install Inno Setup 6 (\`winget install JRSoftware.InnoSetup\`) and package again`);
      const named = archive.replace(/\.zip$/, '-setup.exe');
      fs.renameSync(setup, named);
      console.log(`ready: ${named}`);
    }
    if (target === 'macos' && profile) {
      if (!sign) fail('notarizing needs a Developer ID: give --sign too');
      const bundle = `${a.name}.app`;
      const zip = path.join(OUT, `${a.name}-notarize.zip`);
      run('ditto', ['-c', '-k', '--keepParent', bundle, zip], OUT);
      run('xcrun', ['notarytool', 'submit', zip, '--keychain-profile', profile, '--wait']);
      run('xcrun', ['stapler', 'staple', bundle], OUT);
      fs.rmSync(zip);
      // the updater downloads the archive, so it must hold the stapled app, under the same name
      run('tar', ['-czf', archive, bundle], OUT);
    } else if (target === 'macos') {
      console.log(
        sign
          ? 'Signed but not notarized: Gatekeeper stops it on other Macs. Give --notary-profile to ship.'
          : 'Signed ad hoc: fine to test, but Gatekeeper stops it on other Macs. Give --sign and --notary-profile to ship.',
      );
    }
    for (const f of made) console.log(`ready: ${f}`);
  }
  clearEngine();
} else if (command === 'upload') {
  const a = app();
  const repo = repoOf(a);
  const tag = `v${a.version}`;
  const files = [...archives(a.version), ...installers(a.version), ...engines()];
  if (!archives(a.version).length) fail(`no archives of ${a.version} in ${OUT}: run \`package\` first`);
  try {
    execFileSync('gh', ['release', 'view', tag, '-R', repo], { stdio: 'ignore' });
  } catch {
    run('gh', ['release', 'create', tag, '-R', repo, '--draft', '--title', `${a.name} ${a.version}`, '--notes', '']);
  }
  run('gh', ['release', 'upload', tag, '-R', repo, '--clobber', ...files]);
} else if (command === 'publish') {
  const a = app();
  const repo = repoOf(a);
  const tag = `v${a.version}`;
  const notes = flags('notes');
  // without --notes the GitHub release gets the changelog entry in English first, then Chinese
  let body: string | undefined;
  if (!notes.length) {
    notes.push(...changelogNotes(a.version));
    body = path.join(OUT, 'RELEASE.md');
    fs.writeFileSync(body, releaseBody(changelogEntry(a.version)));
  }
  if (!fs.existsSync(`${UPDATE_KEY}.secret`)) fail(`no update key at ${UPDATE_KEY}.secret: run \`keys\` on the machine that has it, or set MOGA_KEYS`);
  fs.mkdirSync(OUT, { recursive: true });
  run('gh', ['release', 'download', tag, '-R', repo, '--dir', OUT, '--clobber', '--pattern', `*-${a.version}-*`]);
  const files = archives(a.version);
  if (!files.length) fail(`release ${tag} has no archives: run \`upload\` on each OS first`);
  // the updater installs from the archives; the installer is only for the website's download button
  const setups = installers(a.version);
  if (files.some((f) => f.includes('-windows-')) && !setups.length)
    fail(`release ${tag} has a Windows zip but no installer: run \`package\` and \`upload\` on Windows with Inno Setup 6`);
  if (files.some((f) => f.includes('-linux-')) && !files.some((f) => f.endsWith('.AppImage')))
    fail(`release ${tag} has a Linux .tar.gz but no AppImage: run \`package\` and \`upload\` on Linux`);
  run('nsh', [
    'update-manifest',
    '--entry',
    STUDIO,
    '--key',
    `${UPDATE_KEY}.secret`,
    '-o',
    OUT,
    // the archives sit in v<version>/ on R2 while latest.json stays at the root
    '--base-url',
    `${DOWNLOADS}/v${a.version}/`,
    ...notes.flatMap((n) => ['--notes', n.includes('=') ? n.replace(/=(.*)$/, (_, f: string) => `=${path.resolve(f)}`) : path.resolve(n)]),
    ...files,
  ]);
  const written = fs.readdirSync(OUT).filter((f) => f === 'latest.json' || f === 'latest.json.sig' || /^notes\..+\.md$/.test(f));
  toR2(a.version, flag('bucket') ?? BUCKET, [...files, ...setups], written);
  run('gh', ['release', 'upload', tag, '-R', repo, '--clobber', ...written.map((f) => path.join(OUT, f))]);
  run('gh', [
    'release',
    'edit',
    tag,
    '-R',
    repo,
    '--draft=false',
    '--latest',
    '--notes-file',
    body ?? path.resolve(notes.find((n) => !n.includes('=')) ?? notes[0]),
  ]);
  console.log(`published ${tag}: installed copies find it at their next check`);
} else if (command === 'release-notes') {
  process.stdout.write(releaseBody(changelogEntry(rest[0] ?? app().version)));
} else {
  console.log(
    fs
      .readFileSync(new URL(import.meta.url), 'utf8')
      .split('\n')
      .filter((l) => l.startsWith('//'))
      .map((l) => l.slice(3))
      .join('\n'),
  );
  process.exit(command ? 1 : 0);
}
