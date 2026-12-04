// Documents a person brings to read (FR1): a PDF, a Word file or notes come in by import_file, their words taken out by
// page; read_document reads a stretch, search finds them by any word, lookup and a message show the outline, and a page
// is cited as document:<name>#p<N>.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { documentRef } from '../agent/ref-material.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());
const b64 = (b: string | Uint8Array) => Buffer.from(b).toString('base64');

/** A small PDF: one page per text, with a bookmark to each page. */
function pdf(pages: string[], marks: string[]): Buffer {
  const objs: string[] = [];
  const n = pages.length;
  // 1 catalog, 2 pages, 3 font, 4 outlines, then per page: page, content, bookmark
  const page = (k: number) => 5 + k * 3;
  objs[1] = `<< /Type /Catalog /Pages 2 0 R /Outlines 4 0 R /PageMode /UseOutlines >>`;
  objs[2] = `<< /Type /Pages /Kids [${pages.map((_, k) => `${page(k)} 0 R`).join(' ')}] /Count ${n} >>`;
  objs[3] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`;
  objs[4] = `<< /Type /Outlines /First ${page(0) + 2} 0 R /Last ${page(n - 1) + 2} 0 R /Count ${n} >>`;
  pages.forEach((text, k) => {
    const lines = text.split('\n');
    const stream = `BT /F1 12 Tf 72 720 Td 14 TL ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`;
    objs[page(k)] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${page(k) + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`;
    objs[page(k) + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    objs[page(k) + 2] =
      `<< /Title (${marks[k]}) /Parent 4 0 R /Dest [${page(k)} 0 R /Fit]` +
      (k > 0 ? ` /Prev ${page(k - 1) + 2} 0 R` : '') +
      (k < n - 1 ? ` /Next ${page(k + 1) + 2} 0 R` : '') +
      ' >>';
  });
  let out = '%PDF-1.4\n';
  const at: number[] = [];
  for (let k = 1; k < objs.length; k++) {
    at[k] = out.length;
    out += `${k} 0 obj\n${objs[k]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${at
    .slice(1)
    .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A small Word file: paragraphs, each [style, text]; a page break before a paragraph whose style starts with "!". */
function docx(paras: [string, string][]): Uint8Array {
  const body = paras
    .map(([style, text]) => {
      const brk = style.startsWith('!') ? '<w:r><w:br w:type="page"/></w:r>' : '';
      const s = style.replace('!', '');
      const ppr = s === 'List' ? '<w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr>' : s ? `<w:pPr><w:pStyle w:val="${s}"/></w:pPr>` : '';
      return `<w:p>${ppr}${brk}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
    })
    .join('');
  const table = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Plan</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Price</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
  return zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}${table}</w:body></w:document>`),
    // Chinese Word names its heading styles by number: the style's name says what it is
    'word/styles.xml': strToU8(
      '<w:styles><w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="2"><w:name w:val="heading 2"/></w:style></w:styles>',
    ),
    'docProps/core.xml': strToU8('<cp:coreProperties><dc:title>产品说明 &amp; 指南</dc:title></cp:coreProperties>'),
  });
}

test('a PDF comes in as a document: its words by page, its bookmarks as the outline', async () => {
  const file = pdf(['Hello Tobs\nA team of bots', 'Pricing\nThe Pro plan costs 20 dollars', 'Roadmap\nSync on phones'], ['Intro', 'Pricing', 'Roadmap']);
  const got = await run('import_file', { name: 'Tobs brief.pdf', data: b64(file) });
  assert.deepEqual(got, { kind: 'document', name: 'Tobs-brief', path: 'documents/Tobs-brief', pages: 3, chars: got.chars });
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'documents/Tobs-brief/Tobs brief.pdf')));
  // the same bytes again are the document already there; other bytes need replace
  assert.equal((await run('import_file', { name: 'Tobs brief.pdf', data: b64(file) })).name, 'Tobs-brief');
  await assert.rejects(run('import_file', { name: 'Tobs brief.pdf', data: b64(pdf(['x'], ['x'])) }), /exists already/);

  const page2 = await run('read_document', { name: 'Tobs-brief', pages: '2' });
  assert.equal(page2.pages, '2');
  assert.match(page2.text, /^\[p\.2\]\nPricing\nThe Pro plan costs 20 dollars$/);
  const all = await run('read_document', { name: 'Tobs-brief' });
  assert.equal(all.pages, '1-3');
  assert.equal(all.more, undefined);
  // a short answer says where to read on
  const short = await run('read_document', { name: 'Tobs-brief', max: 500, pages: '1-' });
  assert.ok(short.text.includes('[p.1]'));
  const words = await run('read_document', { name: 'Tobs-brief', q: 'pro plan' });
  assert.equal(words.found, 1);
  assert.match(words.text, /^\[p\.2\]/);
  const part = await run('read_document', { name: 'Tobs-brief', heading: 'pricing' });
  assert.equal(part.pages, '2');
  await assert.rejects(run('read_document', { name: 'Tobs-brief', pages: '9' }), /has 3 pages/);

  // lookup: the outline with pages; a page cited by its ref comes in full
  const card = await run('lookup', { ref: 'document:Tobs-brief' });
  assert.deepEqual(
    card.detail.outline.map((h: { title: string; page: number }) => `${h.title} p.${h.page}`),
    ['Intro p.1', 'Pricing p.2', 'Roadmap p.3'],
  );
  assert.match(card.detail.text, /Sync on phones/);
  const cited = await run('lookup', { ref: 'document:Tobs-brief#p3' });
  assert.equal(cited.title, 'Tobs brief p.3');
  assert.match(cited.detail.text, /Roadmap/);
  await assert.rejects(run('lookup', { ref: 'document:Tobs-brief#p7' }), /no page 7/);

  // search finds it by a word inside it, and the library lists it
  const hits = await run('search', { q: 'dollars' });
  assert.equal(hits[0]?.ref, 'document:Tobs-brief');
  const lib = await run('browse', { kind: ['document'] });
  assert.deepEqual(
    lib.items.map((r: { kind: string; name: string; detail: string }) => [r.kind, r.name, r.detail]),
    [['document', 'Tobs-brief', '文档 · PDF · 3 页']],
  );

  // in a message: what it is, its outline with pages, and (short as it is) all of it
  const said = documentRef(ctx.project.dir, 'Tobs-brief', 'mention');
  assert.match(said, /^<mention kind="document" name="Tobs-brief" title="Tobs brief" format="pdf" pages="3"/);
  assert.match(said, /Pricing \(p\.2\)/);
  assert.match(said, /<text>\n\[p\.1\]\nHello Tobs/);
  assert.match(documentRef(ctx.project.dir, 'Tobs-brief#p2', 'mention'), /<page n="2">\n\[p\.2\]\nPricing/);

  await run('remove', { kind: 'document', id: 'Tobs-brief' });
  assert.equal(fs.existsSync(path.join(ctx.project.dir, 'documents/Tobs-brief')), false);
});

test('a long document goes into a message as its outline and opening, and is read a stretch at a time', async () => {
  const pages = Array.from({ length: 30 }, (_, k) => `Chapter ${k + 1}\n${'Lorem ipsum dolor sit amet, consectetur adipiscing elit.\n'.repeat(16).trim()}`);
  await run('import_file', {
    name: 'long.pdf',
    data: b64(
      pdf(
        pages,
        pages.map((_, k) => `Chapter ${k + 1}`),
      ),
    ),
  });
  const said = documentRef(ctx.project.dir, 'long', 'mention');
  assert.match(said, /<opening>/);
  assert.doesNotMatch(said, /<text>/);
  assert.match(said, /read_document/);
  assert.ok(said.length < 6000, `a long document's mention stays short (${said.length})`);
  const first = await run('read_document', { name: 'long' });
  assert.ok(first.text.length <= 10_000);
  assert.match(first.more, /read on from page \d+/);
  const [from] = first.more.match(/\d+/)!;
  const next = await run('read_document', { name: 'long', pages: `${from}-` });
  assert.ok(next.text.startsWith(`[p.${from}]`));
});

test('a Word file comes in with its headings, lists, tables and the pages Word broke it into', async () => {
  const got = await run('import_file', {
    name: '产品 说明.docx',
    data: b64(
      docx([
        ['1', '概述'],
        ['', 'Tobs 是一队机器人。'],
        ['List', '会写代码'],
        ['!2', '价格'],
        ['', '专业版每月 20 元。'],
      ]),
    ),
  });
  assert.equal(got.kind, 'document');
  assert.equal(got.name, '产品-说明');
  assert.equal(got.pages, 2);
  const card = await run('lookup', { ref: 'document:产品-说明' });
  assert.equal(card.title, '产品说明 & 指南');
  assert.deepEqual(card.detail.outline, [
    { level: 1, title: '概述', page: 1 },
    { level: 2, title: '价格', page: 2 },
  ]);
  const p2 = await run('read_document', { name: '产品-说明', pages: '2' });
  assert.equal(p2.text, '[p.2]\n## 价格\n\n专业版每月 20 元。\n\n| Plan | Price |');
  const p1 = await run('read_document', { name: '产品-说明', pages: '1' });
  assert.equal(p1.text, '[p.1]\n# 概述\n\nTobs 是一队机器人。\n\n- 会写代码');
  // found by its words, Chinese included
  assert.equal((await run('search', { q: '专业版' }))[0]?.ref, 'document:产品-说明');
  await assert.rejects(run('import_file', { name: 'broken.docx', data: b64('not a zip') }), /not a Word file/);
});

test('notes are a document, a skill names itself', async () => {
  const notes = await run('import_file', { name: 'notes.md', data: b64('# Launch\nShip on Friday.\n\n## Risks\nThe demo may lag.\n') });
  assert.equal(notes.kind, 'document');
  assert.equal(notes.pages, undefined);
  const risks = await run('read_document', { name: 'notes', heading: 'risks' });
  assert.equal(risks.text, '## Risks\nThe demo may lag.');
  assert.equal((await run('import_file', { name: 'plain.txt', data: b64('just words') })).kind, 'document');
  await assert.rejects(run('read_document', { name: 'notes', pages: '1' }), /has no pages/);
  const skill = await run('import_file', { name: 'calm.md', data: b64('---\nname: calm\ndescription: Slower moves\n---\nHalve the speeds.\n') });
  assert.deepEqual(skill, { kind: 'skill', name: 'calm', path: 'skills/calm/SKILL.md' });
  await assert.rejects(run('import_file', { name: 'SKILL.md', data: b64('no front matter') }), /a skill needs a name/);
});
