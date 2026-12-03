// Bringing files into the library: dropped, pasted or picked files and paths, what each became (a reference a message
// can take), the lately-brought-in rows shown first, and linking a codebase folder. Split from assets.tsx.
import { batch, Picker as Files } from 'nsh';
import { op } from '../api';
import { base64 } from '../file-url';
import { loadProject, tell } from '../store';
import type { Ref } from '../api';
import { isShown, reveal } from '../panels';
import { t as tr } from 'nsh/i18n';
import { here, scoped } from '../scope';
import { browse, folder, fresh, kinds, query, scope, type Imported } from './assets-library';

/** What an imported file is, as a reference a message can take along (a skill goes as /name instead). */
export const refOfImport = (x: Imported): Ref | null =>
  x.kind === 'component' || x.kind === 'skill'
    ? null
    : x.kind === 'asset' || x.kind === 'composition'
      ? { kind: x.kind, id: x.name, label: x.name }
      : x.kind === 'video'
        ? { kind: 'reference', id: x.path, label: x.name }
        : { kind: 'media', id: x.path, label: x.name };
/** Brings files into the project, each by what it is (the server decides): media, an asset definition, a skill. */
export async function importFiles(files: { name: string; file: File | null }[]): Promise<Imported[]> {
  const w = here();
  const done: string[] = [];
  const got: Imported[] = [];
  for (const f of files) {
    if (!f.file) {
      tell(tr('library.too_big', { name: f.name }));
      continue;
    }
    try {
      const data = base64(new Uint8Array(await f.file.arrayBuffer()));
      got.push(await op<Imported>('import_file', { name: f.name, data }, w));
      done.push(f.name);
    } catch (e) {
      w.run(() => tell(tr('library.import_failed', { name: f.name, why: (e as Error).message })));
    }
  }
  return w.run(() => afterImport(done, got));
}
/** A file the guide lets go over the library: brought in by its bytes, as a dropped file on the web is. */
export const importBytes = (name: string, bytes: Uint8Array) =>
  importFiles([{ name, file: { arrayBuffer: async () => bytes.buffer as ArrayBuffer } as unknown as File }]);
/** Files dropped from this computer: the server copies each from where it is. */
export async function importPaths(uris: string[]): Promise<Imported[]> {
  const w = here();
  const done: string[] = [];
  const got: Imported[] = [];
  for (const u of uris) {
    const p = decodeURIComponent(u.replace(/^file:\/\//, ''));
    const name = p.split('/').pop() ?? p;
    try {
      got.push(await op<Imported>('import_file', { path: p }, w));
      done.push(name);
    } catch (e) {
      w.run(() => tell(tr('library.import_failed', { name, why: (e as Error).message })));
    }
  }
  return w.run(() => afterImport(done, got));
}
export async function afterImport(done: string[], got: Imported[]) {
  const w = here();
  if (got.length) fresh.set([...got, ...fresh().filter((x) => !got.some((g) => g.path === x.path))].slice(0, 20));
  // the library may not be on screen (a drop on the conversation): the toast takes the person there, to the top
  if (done.length)
    tell(
      tr('library.imported', { names: done.join(tr('common.list_sep')) }),
      isShown('library') ? undefined : { label: tr('library.see_in_library'), run: seeFresh },
    );
  // the project's summary too: an imported composition's tab is named by its title, as its row is
  await loadProject();
  await w.run(browse);
  return got;
}
/** The library, at the top of where everything is listed, with what was just brought in first. */
export function seeFresh() {
  batch(() => {
    folder.set('');
    query.set('');
    kinds.set([]);
    scope.set('here');
  });
  reveal('library');
}
/** Files picked from the computer come into the project; what each became. */
export async function importPicked(): Promise<Imported[]> {
  const w = here();
  const files = await chooseFiles();
  return files.length ? w.run(() => importFiles(files)) : [];
}
/** Picks files MOGA can bring in (media, assets, packages), not yet brought in: the start screen holds them until the
 * project they go into is made. */
export function chooseFiles() {
  return Files.pickFiles({
    multiple: true,
    filters: [
      {
        name: tr('library.files_filter'),
        extensions: [
          'mp4',
          'mov',
          'webm',
          'm4v',
          'mkv',
          'png',
          'jpg',
          'jpeg',
          'gif',
          'webp',
          'svg',
          'avif',
          'mp3',
          'wav',
          'm4a',
          'aac',
          'ogg',
          'flac',
          'srt',
          'vtt',
          'ass',
          'json',
          'md',
          'zip',
          'mogapkg',
        ],
      },
    ],
  });
}
/** The product's source, a folder linked where it is (never copied) or a Git repository cloned: @ then reaches its
 * files and folders, its components and design tokens.
 * A folder dropped on the library is linked the same way. */
export const linking = scoped(false);
export const codePath = scoped('');
export async function linkCodebase() {
  const p = codePath().trim();
  if (!p) return;
  const at = here();
  try {
    // a repository is cloned, a folder linked where it is; any other web address is a site to take the look from
    const repo =
      /^(ssh:\/\/|git@)/.test(p) ||
      /^https?:\/\/(www\.)?(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/[^/]+\/[^/]+/.test(p) ||
      /^https?:\/\/.+\.git\/?$/.test(p);
    if (/^https?:\/\//.test(p) && !repo) {
      tell(tr('library.site_opening', { url: p }));
      const w = await op<{ name: string; title: string }>('add_site', { url: p });
      at.run(() => tell(tr('library.site_added', { title: w.title || w.name, name: w.name })));
    } else {
      if (repo) tell(tr('library.cloning', { url: p }));
      const c = await op<{ name: string; files: number }>('link_codebase', repo ? { url: p } : { path: p });
      at.run(() => tell(tr('library.codebase_linked', { name: c.name, n: c.files })));
    }
    at.run(() => {
      linking.set(false);
      codePath.set('');
    });
  } catch (e) {
    at.run(() => tell((e as Error).message));
  }
  await at.run(browse);
}
