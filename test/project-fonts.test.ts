// A project's own fonts (ops/project-fonts.ts, docs/decisions/web.md section 8): a font file's family, weight, style and
// licence read from its tables, one face of a collection written as a file of its own, and add_font copying a family
// installed on this computer into the project with its stylesheet, refusing one whose licence forbids embedding.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Lint } from '../core/chat-rpc.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';
import { faceFile, readFaces } from '../ops/font-file.ts';
import { addFont, installedFaces, projectFamilies, projectSheet } from '../ops/project-fonts.ts';

/** The tables of a face that say what it is: name (family, style; Windows UTF-16BE) and OS/2 (weight, fsType, italic). */
function tablesOf(family: string, style: string, weight: number, fsType = 0, italic = false): [string, Buffer][] {
  const names: [number, string][] = [
    [1, family],
    [2, style],
  ];
  const strings = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const name = Buffer.alloc(6 + 12 * names.length + strings.reduce((a, s) => a + s.length, 0));
  name.writeUInt16BE(0, 0);
  name.writeUInt16BE(names.length, 2);
  name.writeUInt16BE(6 + 12 * names.length, 4);
  let at = 0;
  names.forEach(([id], k) => {
    const r = 6 + 12 * k;
    [3, 1, 0x409, id, strings[k]!.length, at].forEach((v, j) => name.writeUInt16BE(v, r + 2 * j));
    strings[k]!.copy(name, 6 + 12 * names.length + at);
    at += strings[k]!.length;
  });
  const os2 = Buffer.alloc(78);
  os2.writeUInt16BE(weight, 4);
  os2.writeUInt16BE(fsType, 8);
  os2.writeUInt16BE(italic ? 1 : 0, 62);
  return [
    ['OS/2', os2],
    ['name', name],
  ];
}

/** A font file of the given tables, laid out at `base` (a collection's faces share one file). */
function sfnt(tables: [string, Buffer][], base = 0): { head: Buffer; body: Buffer } {
  const head = Buffer.alloc(12 + 16 * tables.length);
  head.writeUInt32BE(0x00010000, 0);
  head.writeUInt16BE(tables.length, 4);
  const bodies: Buffer[] = [];
  let p = base + head.length;
  tables.forEach(([tag, t], k) => {
    const e = 12 + 16 * k;
    head.write(tag, e, 'latin1');
    head.writeUInt32BE(p, e + 8);
    head.writeUInt32BE(t.length, e + 12);
    const padded = Buffer.alloc((t.length + 3) & ~3);
    t.copy(padded);
    bodies.push(padded);
    p += padded.length;
  });
  return { head, body: Buffer.concat(bodies) };
}
const font = (tables: [string, Buffer][]) => {
  const { head, body } = sfnt(tables);
  return Buffer.concat([head, body]);
};

test("a font file's faces say their family, style, weight, italic and licence", () => {
  assert.deepEqual(readFaces(font(tablesOf('Field Sans', 'Bold Italic', 700, 0, true))), [
    { family: 'Field Sans', style: 'Bold Italic', weight: 700, italic: true, licence: 'installable', index: 0 },
  ]);
  assert.equal(readFaces(font(tablesOf('Locked', 'Regular', 400, 2)))[0]!.licence, 'restricted');
  assert.equal(readFaces(font(tablesOf('Shown', 'Regular', 400, 4)))[0]!.licence, 'preview');
  assert.deepEqual(readFaces(Buffer.from('not a font at all')), []);
});

test('a face of a collection is written out as a font of its own, with only its tables', () => {
  // a TTC: its header, then each face's offset table and tables
  const a = tablesOf('Pair', 'Regular', 400);
  const b = tablesOf('Pair', 'Bold', 700);
  const header = Buffer.alloc(12 + 8);
  header.write('ttcf', 0, 'latin1');
  header.writeUInt32BE(0x00010000, 4);
  header.writeUInt32BE(2, 8);
  const first = sfnt(a, header.length);
  const secondAt = header.length + first.head.length + first.body.length;
  const second = sfnt(b, secondAt);
  header.writeUInt32BE(header.length, 12);
  header.writeUInt32BE(secondAt, 16);
  const ttc = Buffer.concat([header, first.head, first.body, second.head, second.body]);
  assert.deepEqual(
    readFaces(ttc).map((f) => [f.style, f.weight, f.index]),
    [
      ['Regular', 400, 0],
      ['Bold', 700, 1],
    ],
  );
  const bold = faceFile(ttc, 1);
  assert.deepEqual(
    readFaces(bold).map((f) => [f.family, f.style, f.weight, f.index]),
    [['Pair', 'Bold', 700, 0]],
  );
});

test("add_font copies a family installed here into the project's fonts/ and names each face in fonts.css", () => {
  const sys = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sysfonts-'));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-project-'));
  fs.mkdirSync(path.join(sys, 'nested'));
  fs.writeFileSync(path.join(sys, 'FieldSans-Regular.ttf'), font(tablesOf('Field Sans', 'Regular', 400)));
  fs.writeFileSync(path.join(sys, 'nested', 'FieldSans-BoldItalic.ttf'), font(tablesOf('Field Sans', 'Bold Italic', 700, 0, true)));
  fs.writeFileSync(path.join(sys, 'Locked.otf'), font(tablesOf('Locked', 'Regular', 400, 2)));
  const installed = installedFaces([sys]);
  assert.equal(projectSheet(project), null);

  const added = addFont(project, 'field sans', installed);
  assert.equal(added.family, 'Field Sans');
  assert.deepEqual(added.files.sort(), ['fonts/Field-Sans-Bold-Italic.ttf', 'fonts/Field-Sans-Regular.ttf', 'fonts/fonts.css']);
  const css = fs.readFileSync(path.join(project, 'fonts/fonts.css'), 'utf8');
  assert.match(css, /font-family: "Field Sans";\s*src: url\("Field-Sans-Bold-Italic\.ttf"\);\s*font-weight: 700;\s*font-style: italic;/);
  assert.match(css, /src: url\("Field-Sans-Regular\.ttf"\);\s*font-weight: 400;\s*font-style: normal;/);
  assert.deepEqual(projectFamilies(project), ['Field Sans']);
  assert.equal(projectSheet(project), '/fonts/fonts.css');
  // again: nothing doubled
  addFont(project, 'Field Sans', installed);
  assert.equal(fs.readFileSync(path.join(project, 'fonts/fonts.css'), 'utf8'), css);

  assert.throws(() => addFont(project, 'Locked', installed), /licence does not allow it to be embedded/);
  assert.throws(() => addFont(project, 'Nowhere Grotesk', installed), /no font named Nowhere Grotesk is installed/);
  assert.deepEqual(projectFamilies(project), ['Field Sans']);
});

test('lint names a text set in a font the project does not carry, until it does', async () => {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  const text = (id: string, font: string) => `<Text id="${id}" x={100} y={100} text="hi" size={20} font="${font}" />`;
  fs.writeFileSync(
    path.join(dir, 'compositions/film.tsx'),
    `export default (<Composition id="film" width={320} height={180} fps={30} duration={1}>${[
      text('ours', 'serif'),
      text('stage', 'Noto Serif'),
      text('stack', "Nowhere, 'JetBrains Mono', monospace"),
      text('gone', 'Nowhere Serif'),
    ].join('')}</Composition>);`,
  );
  const missing = async () => {
    const { issues } = (await registry.run('lint', { composition: 'film' }, createContext(dir))) as Lint;
    return issues.filter((i) => i.rule === 'font/missing').map((i) => i.element);
  };
  assert.deepEqual(await missing(), ['gone']);
  fs.mkdirSync(path.join(dir, 'fonts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'fonts/fonts.css'), '@font-face { font-family: "Nowhere Serif"; src: url("a.ttf"); }');
  assert.deepEqual(await missing(), []);
});
