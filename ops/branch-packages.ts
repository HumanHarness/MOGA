// The base commit keeps a source package's hash rather than the contents of its folder.
// Prove which TSX belongs to it once, before publishing the branch. A later reader only
// needs the file hashes and the TSX objects the compositions actually imported.
import fs from 'node:fs';
import path from 'node:path';
import { sourcePackageFile } from '../core/source-package-file.ts';
import { branchText, checkedPath, hash, type PackagePins } from './branch-migrate.ts';
import { copyHash } from './source-packages.ts';
import { contentHash, MAX_BYTES, MAX_FILES, VERSION } from './package-format.ts';

function readPackage(dir: string, name: string) {
  const folder = checkedPath(dir, 'packages', ...name.split('/'));
  if (!fs.existsSync(folder)) throw new Error('Source package not found: ' + name);
  const hashes: Record<string, string> = {};
  const texts = new Map<string, string>();
  let size = 0;
  let count = 0;
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const f = checkedPath(d, e.name);
      if (e.isDirectory()) {
        walk(f);
        continue;
      }
      const rel = path.relative(folder, f).split(path.sep).join('/');
      if (!e.isFile() || !sourcePackageFile('packages/' + name + '/' + rel)) throw new Error('Invalid package file: ' + rel);
      size += fs.statSync(f).size;
      if (++count > MAX_FILES || size > MAX_BYTES) throw new Error('Source package exceeds its limits: ' + name);
      const bytes = fs.readFileSync(f);
      hashes[rel] = hash(bytes);
      if (rel.endsWith('.tsx')) texts.set(rel, bytes.toString('utf8'));
    }
  };
  walk(folder);
  // The root record is content addressed, so the same folder must serialize identically across devices.
  return {
    hashes: Object.fromEntries(
      Object.keys(hashes)
        .sort()
        .map((name) => [name, hashes[name]!]),
    ),
    texts,
  };
}

export type PackageSource = { capture: PackagePins } | { retained: PackagePins };

export function packageReader(dir: string, settings: string, source: PackageSource) {
  const records = JSON.parse(settings).packages;
  const copies = new Map<string, ReturnType<typeof readPackage>>();
  const checked = new Set<string>();
  const used: Record<string, { name: string; version: string; hash: string }> = {};
  const read = (rel: string) => {
    const file = sourcePackageFile(rel);
    if (!file || !rel.endsWith('.tsx')) throw new Error('Invalid package import: ' + rel);
    const { name, path: key } = file;
    const record = records?.[name];
    if (!record || record.name !== name || !record.hash) throw new Error('Source package not found in base: ' + name);
    if (typeof record.version !== 'string' || !VERSION.test(record.version)) throw new Error('Invalid source package version: ' + name);
    used[name] = { name, version: record.version, hash: record.hash };
    if ('capture' in source) {
      let copy = copies.get(name);
      if (!copy) {
        copy = readPackage(dir, name);
        if (contentHash(copy.hashes) !== copyHash(record)) throw new Error('Source package version does not match base: ' + name);
        source.capture[name] = { hashes: copy.hashes, sources: [] };
        copies.set(name, copy);
      }
      const text = copy.texts.get(key);
      if (text === undefined) throw new Error('Missing package source: ' + rel);
      source.capture[name]!.sources.push(key);
      return text;
    }
    const pin = source.retained[name];
    if (!pin?.sources.includes(key)) throw new Error('Missing retained package source: ' + rel);
    if (!checked.has(name)) {
      if (contentHash(pin.hashes) !== copyHash(record)) throw new Error('Invalid retained package version: ' + name);
      checked.add(name);
    }
    return branchText(dir, rel, pin.hashes[key]!);
  };
  return { read, used };
}
