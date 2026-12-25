// What names a project file by its path follows it when it moves (move_media, or moved on disk and found again by its
// id, ops/media-ids.ts pathOf): the compositions written in TSX (ops/media-follow.ts), the library folder it is filed in and its tags, and the marks and notes on it.
// Everything else names it by its id.
import fs from 'node:fs';
import path from 'node:path';
import { jsonText } from '../core/json-tables.ts';
import type { Example } from '../core/library.ts';
import { followMoves, renameInFilms } from './media-follow.ts';
import { onMoved, tsxSrc } from './media-ids.ts';
import { asKept } from './media-now.ts';
import { renamed } from './organize.ts';
import { writeFileAtomic } from './write-atomic.ts';

export function followFile(dir: string, from: string, to: string) {
  // said by where it goes: another file may have been at this path before, and which one a name meant then cannot be told
  renameInFilms(dir, [from], (name) => (asKept(dir, name) === from ? tsxSrc(dir, to) : undefined));
  followMoves(dir);
  const names = new Map((['media', 'reference'] as const).map((kind) => [`${kind}:${from}`, `${kind}:${to}`]));
  for (const kind of ['media', 'reference'] as const) renamed({ dir }, { kind, name: from }, { kind, name: to });
  const examples = path.join(dir, 'library/examples');
  for (const n of fs.existsSync(examples) ? fs.readdirSync(examples) : []) {
    if (!n.endsWith('.json')) continue;
    const text = fs.readFileSync(path.join(examples, n), 'utf8');
    if (!text.includes(JSON.stringify(from).slice(1, -1))) continue;
    const e = JSON.parse(text) as Example;
    const now: Example = {
      ...e,
      ...(e.reference === from ? { reference: to } : {}),
      ...(e.on && names.has(e.on) ? { on: names.get(e.on) } : {}),
      ...(e.mentions ? { mentions: e.mentions.map((m) => names.get(m) ?? m) } : {}),
    };
    if (JSON.stringify(now) !== JSON.stringify(e)) writeFileAtomic(path.join(examples, n), jsonText(`library/examples/${n}`, now));
  }
}
onMoved.follow = followFile;
