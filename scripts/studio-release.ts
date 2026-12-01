// Releases the desktop Studio so installed copies update themselves (studio/features/update.tsx, nsh/updater).
//
//   node scripts/studio-release.ts keys --github <owner/repo> | --url <https://…/latest.json>
//       Once: makes the key that signs update manifests (~/.config/moga/keys/update.secret, never committed) and
//       writes the source and the public key into studio/nsh.json "updater".
//   node scripts/studio-release.ts package [--sign "<Developer ID Application: …>"] [--notary-profile <profile>]
//       On each OS (macOS, then Windows): packages the Studio for this machine into out/release/ as the archive the
//       updater downloads (MOGA-Studio-<version>-<os>-<arch>.tar.gz / .zip). With --sign and --notary-profile
//       (`xcrun notarytool store-credentials`) the macOS app is signed, notarized, stapled and archived again.
//   node scripts/studio-release.ts upload
//       Uploads this machine's archives to the GitHub release v<version> (made if missing, as a draft until publish).
//   node scripts/studio-release.ts publish [--notes <CHANGES.md> [--notes en=<CHANGES.en.md>]]
//       Once every OS has uploaded: downloads the release's archives, writes latest.json signed with the update key,
//       uploads it last (so no app sees a manifest whose archive is missing) and publishes the release. Without
//       --notes, the notes are this version's entry in studio/changelog.json, in Chinese and English.
//
// Add the version to studio/changelog.json, then raise "version" and "build" in studio/nsh.json before packaging:
// the updater offers only a newer version.
// Needs nsh on PATH; upload and publish need gh. A source given with --url is uploaded by hand (archives first).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const STUDIO = path.join(REPO, 'studio');
const MANIFEST = path.join(STUDIO, 'nsh.json');
const OUT = path.join(REPO, 'out/release');
const KEYS = process.env.MOGA_KEYS ?? path.join(os.homedir(), '.config/moga/keys');
const UPDATE_KEY = path.join(KEYS, 'update');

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
function run(cmd: string, args: string[], cwd = REPO) {
  console.log(`$ ${cmd} ${args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
  execFileSync(cmd, args, { cwd, stdio: 'inherit' });
}
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** The archives of this version in out/release, as `nsh package` names them for the updater. */
function archives(version: string) {
  if (!fs.existsSync(OUT)) return [];
  const re = new RegExp(`-${version.replace(/\./g, '\\.')}-(macos|windows|linux)-[^.]+\\.(tar\\.gz|zip)$`);
  return fs
    .readdirSync(OUT)
    .filter((f) => re.test(f))
    .map((f) => path.join(OUT, f));
}

function repoOf(a: NshJson) {
  const repo = a.updater?.github;
  if (!repo) fail('studio/nsh.json "updater" has no "github" source: run `keys --github <owner/repo>` first, or upload by hand');
  return repo;
}

/** This version's entry in studio/changelog.json as notes files, Chinese first (the release's own notes), then English. */
function changelogNotes(version: string) {
  type Entry = { version: string; date: string; summary: Record<'zh' | 'en', string>; changes: Record<'zh' | 'en', string>[] };
  const log = JSON.parse(fs.readFileSync(path.join(STUDIO, 'changelog.json'), 'utf8')) as { versions: Entry[] };
  const v = log.versions.find((x) => x.version === version);
  if (!v) fail(`studio/changelog.json has no ${version}: add what it brings first, or give --notes`);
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
  const target = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux';
  const a = app();
  if (!a.updater) fail('studio/nsh.json has no "updater": run `keys` first, or the app will never look for updates');
  const sign = flag('sign');
  const profile = flag('notary-profile');
  fs.mkdirSync(OUT, { recursive: true });
  run('nsh', ['package', '--target', target, '-o', OUT, ...(sign ? ['--sign', sign] : [])], STUDIO);
  const archive = archives(a.version).find((f) => f.includes(`-${target}-`));
  if (!archive) fail(`nsh package wrote no update archive for ${target} in ${OUT}`);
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
    console.log('Signed ad hoc: fine to test, but Gatekeeper may stop it on other Macs. Give --sign and --notary-profile to ship.');
  }
  console.log(`ready: ${archive}`);
} else if (command === 'upload') {
  const a = app();
  const repo = repoOf(a);
  const tag = `v${a.version}`;
  const files = archives(a.version);
  if (!files.length) fail(`no archives of ${a.version} in ${OUT}: run \`package\` first`);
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
  if (!notes.length) notes.push(...changelogNotes(a.version));
  if (!fs.existsSync(`${UPDATE_KEY}.secret`)) fail(`no update key at ${UPDATE_KEY}.secret: run \`keys\` on the machine that has it, or set MOGA_KEYS`);
  fs.mkdirSync(OUT, { recursive: true });
  run('gh', ['release', 'download', tag, '-R', repo, '--dir', OUT, '--clobber', '--pattern', `*-${a.version}-*`]);
  const files = archives(a.version);
  if (!files.length) fail(`release ${tag} has no archives: run \`upload\` on each OS first`);
  run('nsh', [
    'update-manifest',
    '--entry',
    STUDIO,
    '--key',
    `${UPDATE_KEY}.secret`,
    '-o',
    OUT,
    ...notes.flatMap((n) => ['--notes', n.includes('=') ? n.replace(/=(.*)$/, (_, f: string) => `=${path.resolve(f)}`) : path.resolve(n)]),
    ...files,
  ]);
  const written = fs.readdirSync(OUT).filter((f) => f === 'latest.json' || f === 'latest.json.sig' || /^notes\..+\.md$/.test(f));
  run('gh', ['release', 'upload', tag, '-R', repo, '--clobber', ...written.map((f) => path.join(OUT, f))]);
  run('gh', ['release', 'edit', tag, '-R', repo, '--draft=false', '--latest', '--notes-file', path.resolve(notes.find((n) => !n.includes('=')) ?? notes[0])]);
  console.log(`published ${tag}: installed copies find it at their next check`);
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
