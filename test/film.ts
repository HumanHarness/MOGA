// What a test reads and writes in the test film's file by hand (test/fixtures/film, filmProject): the outside of what the
// operations do to it.
import fs from 'node:fs';
import path from 'node:path';
import { findElement } from '../core/tsx-attr.ts';
import { valueOf } from '../core/tsx-values.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

export const FILM = 'compositions/teaser.tsx';

export const readFilm = (dir: string) => fs.readFileSync(path.join(dir, FILM), 'utf8');

/** The film's text changed by hand, as an editor outside MOGA or another device's sync does. The change must be one. */
export function editFilm(dir: string, change: (text: string) => string): string {
  const was = readFilm(dir);
  const text = change(was);
  if (text === was) throw new Error('the edit changed nothing in the test film');
  fs.writeFileSync(path.join(dir, FILM), text);
  return text;
}

const TITLE = /"title":"([^"]*)"/;
export const titleIn = (text: string) => TITLE.exec(text)?.[1];
export const retitled = (title: string) => (text: string) => text.replace(TITLE, `"title":"${title}"`);

/** An element's attribute as it is written now; undefined when the element or the attribute is not there. */
export function attrIn(dir: string, id: string, attr: string): unknown {
  const found = findElement(parseTsx(readFilm(dir)), id);
  if ('why' in found || found.el.attrs[attr] === undefined) return undefined;
  const v = valueOf(found.el.attrs[attr]!);
  return v.kind === 'number' ? v.n : v.kind === 'text' ? v.text : v.kind === 'color' ? v.color : v;
}
