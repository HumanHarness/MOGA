// The files of one version for the engine preview. Nothing is restored to the project. Source
// packages are kept by hash in moga.json, so only the exact bytes that match that hash can stand in.
import * as history from './history.ts';
import { folderFiles } from './packages.ts';
import { contentHash, sha } from './package-format.ts';
import { sourceDir } from './source-packages.ts';
import type { Project } from './project.ts';

export function versionSource(p: Project, version: string) {
  if (!version || history.get(p, version).id !== version) throw new Error('version not found: ' + version);
  const config = history.show(p, version, 'moga.json') as { packages?: Record<string, { hash: string }> };
  const packages = new Map<string, Record<string, Uint8Array>>();
  return (rel: string): string => {
    if (rel === 'moga.json') return JSON.stringify(config);
    const pack = /^packages\/(@[^/]+\/[^/]+)\/(.+)$/.exec(rel);
    if (pack) {
      const name = pack[1]!;
      const hash = config.packages?.[name]?.hash;
      if (!hash) throw new Error('package not found: ' + name);
      let files = packages.get(name);
      if (!files) {
        files = folderFiles(sourceDir(p.dir, name));
        if (contentHash(Object.fromEntries(Object.entries(files).map(([key, b]) => [key, sha(b)]))) !== hash)
          throw new Error('package version not found: ' + name);
        packages.set(name, files);
      }
      const data = files[pack[2]!];
      if (data instanceof Uint8Array) return new TextDecoder().decode(data);
    } else if (history.get(p, version).tree[rel]) {
      const body = history.show(p, version, rel);
      if (typeof body === 'string') return body;
    }
    throw new Error('version file not found: ' + rel);
  };
}
