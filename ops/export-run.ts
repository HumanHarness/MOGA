// An export kept as it goes (docs/decisions/gpu-engine.md, "Exports that go on"): its picture in parts of a few minutes'
// work each (moga-gpu --segments), its sound in one file, joined at the end with nothing encoded again. Cut off (a
// crash, a power cut, a full disk, a cancel), it keeps the parts it has, and the next export of the same thing makes only
// those that are missing.
//
// Its folder is hidden beside the video it makes, so the parts are on the volume that has to hold the video:
//   run.json            what is exported and from what (Run), written before the first frame
//   source/             the composition's files and the project's settings as they were then
//   <from>-<to>.<ext>   a part, and <from>-<to>.json, written once the part is on the disk
//   sound.<ext>         the whole sound, and sound.json, written once that is
// The MOGA home names the folder (<home>/exports/<id>.json), so an unfinished export is found again wherever its video
// goes. It is this computer's state, never synced; one not gone on with for RUN_DAYS is removed.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { coded } from '../core/error-code.ts';
import type { Mixed } from '../core/sound-track.ts';
import { rateArg } from '../core/rate.ts';
import { home } from './home.ts';
import { holdFile } from './process-lock.ts';
import type { Unfinished, VideoOptions } from './render.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** The form of run.json: a run of another is not gone on with. */
const VERSION = 1;
/** How long an export nobody goes on with is kept. */
const RUN_DAYS = 14;

/** A file as it was when an export began. */
export type Stamp = {
  file: string;
  size: number;
  mtimeMs?: number;
  /** what it held, where its time does not say whether it is the same (a tab's files, web/src/export-run.ts) */
  digest?: string;
};
/** What an export makes, and from what. */
export type Run = {
  version: number;
  project: string;
  /** the composition's file in the project */
  rel: string;
  lang?: string;
  /** what render was asked for, to ask for it again; a preview has none, and is not gone on with */
  input: unknown;
  options: Omit<VideoOptions, 'onFrame' | 'kept'>;
  started: string;
  /** the composition's entry file in source/, and what all of its files said */
  entry: string;
  /** where source/ has the project's folder */
  root: string;
  source: string;
  /** the media, fonts and pages it draws and sounds */
  media: Stamp[];
  /** what the project said those of them were recorded in that it says it of, by file */
  colours: Record<string, string>;
  engine: string;
};
/** A composition's files by absolute path, all under `root`. */
export type Sources = {
  entry: string;
  files: Record<string, string>;
  /** the project's settings beside moga.json that an export is drawn with, kept with the files */
  settings?: Record<string, string>;
  root: string;
};
/** Frames [from, to) made and on the disk. */
export type Part = {
  from: number;
  to: number;
  bytes: number;
  made: string;
  light: { max_cll: number; max_fall: number } | null;
  /** its file's name, where that is not `<from>-<to>.<ext>` */
  name?: string;
  file: string;
};
export type KeptSound = { file?: string; mixed?: Mixed };

const exportsDir = () => path.join(home(), 'exports');
const pointer = (id: string) => path.join(exportsDir(), `${id}.json`);
/** What names an export's folder: the folder, and the project it is of. */
type Pointer = { dir: string; project: string };
const digest = (said: string) => createHash('sha256').update(said).digest('hex').slice(0, 16);

/** The export of `input` into `out`: the same call finds it again, and one with other settings is another export. */
export const runId = (out: string, lang: string | undefined, input: unknown) => digest(JSON.stringify([path.resolve(out), lang ?? null, input]));
const runDir = (out: string, id: string) => path.join(path.dirname(out), `.${path.basename(out)}.${id}.export`);

const readJson = <T>(file: string): T | undefined => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return undefined; // not there, or not whole
  }
};

/** A file as it is now; one that is not there has a size of -1. */
export const stamp = (file: string): Stamp => {
  const now = fs.statSync(file, { throwIfNoEntry: false });
  return { file, size: now?.size ?? -1, mtimeMs: now?.mtimeMs ?? 0 };
};
/** The first of these files that is not as it was. */
export const changed = (media: Stamp[], now: (was: Stamp) => Stamp = (m) => stamp(m.file)): string | undefined =>
  media.find((m) => {
    const is = now(m);
    return is.size !== m.size || is.mtimeMs !== m.mtimeMs || is.digest !== m.digest;
  })?.file;

/** What a set of source files says, whatever folder they are in. */
export const sourceDigest = ({ files, root }: Sources) =>
  digest(
    JSON.stringify(
      Object.entries(files)
        .map(([f, text]) => [path.relative(root, f).split(path.sep).join('/'), text])
        .sort(([a], [b]) => (a! < b! ? -1 : 1)),
    ),
  );

/** One export's folder, held by this process: no other goes on with it, or removes it, until `release` or this process's
 * end, however that comes. */
export class ExportRun {
  readonly dir: string;
  private id?: string;
  private free?: () => void;
  private constructor(dir: string, id?: string, free?: () => void) {
    this.dir = dir;
    this.id = id;
    this.free = free;
  }
  /** The folder of a video that is not gone on with (a preview): no other export has it. Cut off, it is removed in its
   * time as any other (unfinishedExports), and never listed. */
  static own(out: string): ExportRun {
    const id = randomUUID().replaceAll('-', '').slice(0, 16);
    return new ExportRun(runDir(out, id), id);
  }
  /** The export's folder, whether it has begun or not. Throws while another export has it. */
  static hold(id: string, out: string): ExportRun {
    return ExportRun.at(id, runDir(out, id));
  }
  static at(id: string, dir: string): ExportRun {
    const free = holdFile(path.join(exportsDir(), `${id}.lock`));
    if (!free) throw coded('export/busy', {}, 'this export is already being written on this computer: wait for it, or export to another file');
    return new ExportRun(dir, id, free);
  }
  /** What it exports, where it has begun and can still be read. */
  read(): Run | undefined {
    const run = readJson<Run>(path.join(this.dir, 'run.json'));
    return run?.version === VERSION ? run : undefined;
  }
  /** Begins it: the folder, a copy of the sources in it, and last what says it is there. */
  begin(run: Omit<Run, 'version' | 'entry' | 'root' | 'started'>, files: Sources): Run {
    this.clear();
    const at = (f: string) => path.join('source', path.relative(files.root, f));
    for (const [f, text] of Object.entries({ ...files.files, ...files.settings })) {
      const to = path.join(this.dir, at(f));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, text, { flush: true });
    }
    const whole: Run = { ...run, version: VERSION, entry: at(files.entry), root: at(run.project), started: new Date().toISOString() };
    writeFileAtomic(path.join(this.dir, 'run.json'), JSON.stringify(whole), { durable: true });
    fs.mkdirSync(exportsDir(), { recursive: true });
    if (this.id) writeFileAtomic(pointer(this.id), JSON.stringify({ dir: this.dir, project: path.resolve(run.project) } satisfies Pointer), { durable: true });
    return whole;
  }
  parts(): Part[] {
    return partsIn(this.dir);
  }
  /** Says that a part is made: its file is whole on the disk already. */
  keepPart(part: Omit<Part, 'file'>) {
    writeFileAtomic(path.join(this.dir, `${partName(part)}.json`), JSON.stringify(part), { durable: true });
  }
  /** The film's sound, once it is whole: no file where nothing sounded. */
  sound(): KeptSound | undefined {
    const said = readJson<{ name?: string; bytes?: number; mixed?: Mixed }>(path.join(this.dir, 'sound.json'));
    if (!said) return undefined;
    if (!said.name) return {};
    const file = path.join(this.dir, said.name);
    if (fs.statSync(file, { throwIfNoEntry: false })?.size !== said.bytes) return undefined;
    return { file, ...(said.mixed && { mixed: said.mixed }) };
  }
  /** Puts the sound written at `tmp` in its place, or says that nothing sounds. */
  keepSound(tmp: string | undefined, mixed?: Mixed): KeptSound {
    const name = tmp && `sound${path.extname(tmp)}`;
    if (tmp && name) {
      flush(tmp);
      fs.renameSync(tmp, path.join(this.dir, name));
    }
    return this.saySound(name, mixed);
  }
  /** Says that the sound is made: the file of that name in the folder, whole on the disk already, or none. */
  saySound(name: string | undefined, mixed?: Mixed): KeptSound {
    const bytes = name && fs.statSync(path.join(this.dir, name)).size;
    writeFileAtomic(path.join(this.dir, 'sound.json'), JSON.stringify({ name, bytes, mixed }), { durable: true });
    return this.sound()!;
  }
  /** Removes what a process that was killed was in the middle of. */
  tidy() {
    for (const n of namesIn(this.dir)) if (/^(writing-|film\.|sound-)/.test(n)) fs.rmSync(path.join(this.dir, n), { force: true });
  }
  clear() {
    // the pointer last: while there is a folder, something names it
    fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 });
    if (this.id) fs.rmSync(pointer(this.id), { force: true });
  }
  release() {
    this.free?.();
  }
}

const partName = (p: Pick<Part, 'from' | 'to'>) => [p.from, p.to].map((n) => String(n).padStart(8, '0')).join('-');
const namesIn = (dir: string): string[] => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};

/** The parts in a folder that are whole and follow each other without overlapping, in order. A part whose file is gone
 * or shorter than it was is as if it had never been made. */
export function partsIn(dir: string): Part[] {
  const all = namesIn(dir)
    .filter((n) => /^\d+-\d+\.json$/.test(n))
    .flatMap((n) => {
      const p = readJson<Omit<Part, 'file'>>(path.join(dir, n));
      if (!p) return [];
      const base = n.slice(0, -'json'.length);
      const own = p.name ?? namesIn(dir).find((f) => f.startsWith(base) && f !== n);
      const file = own && path.join(dir, own);
      return file && fs.statSync(file, { throwIfNoEntry: false })?.size === p.bytes ? [{ ...p, file }] : [];
    })
    .sort((a, b) => a.from - b.from || b.to - a.to);
  let end = -1;
  return all.filter((p) => p.from >= end && ((end = p.to), true));
}

/** What of frames [from, to) no part has. */
export function missing(parts: Pick<Part, 'from' | 'to'>[], from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  let at = from;
  for (const p of parts) {
    if (p.from > at) out.push([at, p.from]);
    at = p.to;
  }
  if (at < to) out.push([at, to]);
  return out;
}

/** What is known to be on the disk whatever happens to the power. Opened for writing, as Windows flushes no other. */
export function flush(file: string) {
  const fd = fs.openSync(file, 'r+');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** What is free on the volume of `dir`; undefined where it does not say. */
export function freeAt(dir: string): number | undefined {
  try {
    const s = fs.statfsSync(dir);
    return s.blocks ? s.bavail * s.bsize : undefined;
  } catch {
    return undefined;
  }
}
/** The bytes the rest of an export takes: its parts so far say how large the film comes out, and it is there twice while
 * its parts are joined. 0 where no part says it yet. */
export function restOf(parts: Pick<Part, 'from' | 'to' | 'bytes'>[], total: number): number {
  const done = parts.reduce((n, p) => n + p.to - p.from, 0);
  if (!done) return 0;
  const held = parts.reduce((n, p) => n + p.bytes, 0);
  const film = (held / done) * total;
  return Math.ceil(film - held + film);
}

/** ffmpeg's list of the parts to read one after another, each as long as its frames, so no part's own rounding moves the
 * next. */
export const concatList = (parts: Pick<Part, 'from' | 'to' | 'file'>[], fps: number): string => {
  const [num, den] = rateArg(fps).split('/').map(Number) as [number, number | undefined];
  const quoted = (f: string) => `'${f.split(path.sep).join('/').replaceAll("'", "'\\''")}'`;
  return ['ffconcat version 1.0', ...parts.flatMap((p) => [`file ${quoted(p.file)}`, `duration ${(((p.to - p.from) * (den ?? 1)) / num).toFixed(6)}`])].join(
    '\n',
  );
};

/** Whether an export is being written: no other process of this computer has it. */
const writing = (id: string): boolean => {
  const free = holdFile(path.join(exportsDir(), `${id}.lock`));
  free?.();
  return !free;
};

/** The exports of `project` that were cut off, the latest first. Those nobody went on with for RUN_DAYS are removed, and
 * those of projects that are gone. `busy`: whether one is being written, which is a job, not an unfinished export. */
export function unfinishedExports(project: string, busy: (id: string) => boolean = writing): Unfinished[] {
  return namesIn(exportsDir())
    .filter((n) => n.endsWith('.json'))
    .flatMap((n): Unfinished[] => {
      const id = n.slice(0, -'.json'.length);
      const at = readJson<Pointer>(pointer(id));
      // another project's is that project's to look after, whose files may not have been read here
      if (!at?.dir || (path.resolve(at.project) !== path.resolve(project) && fs.existsSync(at.project))) return [];
      const { dir } = at;
      const run = readJson<Run>(path.join(dir, 'run.json'));
      const preview = !!run && run.input === undefined;
      if (!preview && busy(id)) return [];
      const parts = partsIn(dir);
      const touched = Math.max(0, ...namesIn(dir).map((f) => fs.statSync(path.join(dir, f), { throwIfNoEntry: false })?.mtimeMs ?? 0));
      if (!run || touched < Date.now() - RUN_DAYS * 86_400_000) {
        // its volume may only be away (a disk unplugged): then there is nothing to remove, and it is found again later
        if (fs.existsSync(path.dirname(dir))) dropExport(id);
        return [];
      }
      if (preview || path.resolve(run.project) !== path.resolve(project) || !parts.length) return [];
      return [
        {
          id,
          out: run.options.out,
          composition: path.basename(run.rel, '.tsx'),
          input: run.input,
          started: run.started,
          done: parts.reduce((k, p) => k + p.to - p.from, 0),
          total: run.options.range.toFrame - run.options.range.fromFrame,
          bytes: parts.reduce((k, p) => k + p.bytes, 0),
        },
      ];
    })
    .sort((a, b) => (a.started < b.started ? 1 : -1));
}

/** Removes an unfinished export and the parts it has. */
export function dropExport(id: string): void {
  if (!/^[0-9a-f]{16}$/.test(id)) throw new Error(`no unfinished export "${id}"`);
  const dir = readJson<{ dir: string }>(pointer(id))?.dir;
  if (!dir) throw new Error(`no unfinished export "${id}"`);
  // the folder is one an export made, whatever the file that names it came to say
  if (!path.basename(dir).endsWith(`.${id}.export`)) throw new Error(`${dir} is no export's folder`);
  const run = ExportRun.at(id, dir);
  try {
    run.clear();
  } finally {
    run.release();
  }
}
