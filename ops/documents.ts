// Documents (DP1): a PDF, Word or text file a person brings as material ("make an explainer from this"), which the agent
// reads and cites by page. Never instructions: that is a skill. Its text is taken out once, when it comes in, under
//   documents/<name>/document.json   { name, title, file, format, pages, chars, outline, scanned? }
//   documents/<name>/text.md         the words, each page after a <!-- page N --> line (a Word file has pages where
//                                    Word last laid it out, when it says so)
//   documents/<name>/<file>          the file as it came
// The agent gets the outline and the opening, and reads the rest a stretch at a time (read_document), so a long document
// never sits whole in a conversation; every stretch says its pages, which the agent cites as document:<name>#p<N>.
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { writeFileAtomic } from './write-atomic.ts';

export type Format = 'pdf' | 'docx' | 'text';
/** A heading of the document: how deep it is (1 the top), its words, and its page when the document has pages. */
export type Heading = { level: number; title: string; page?: number };
export type DocumentInfo = {
  name: string;
  title: string;
  /** The file as it came, relative to the project. */
  file: string;
  format: Format;
  /** How many pages, when the document has pages. */
  pages?: number;
  chars: number;
  outline: Heading[];
  /** A PDF of pictures of pages with almost no text in it (a scan): its words cannot be read yet. */
  scanned?: true;
  imported: string;
};
/** What a document says: its pages (a document without pages is one), its outline and its title if it names one. */
export type Extracted = { pages: string[]; paged: boolean; outline: Heading[]; title?: string };

/** The file types that come in as a document. */
export const DOCUMENT_EXTS = ['.pdf', '.docx', '.txt', '.md', '.markdown'];
/** The largest document taken in, and the most pages. */
export const MAX_BYTES = 50 * 1024 * 1024;
export const MAX_PAGES = 500;
/** What read_document gives at most in one answer (characters), unless asked for less. */
export const READ_MAX = 10_000;
/** A document this short goes into a message whole; a longer one as its outline and opening. */
export const WHOLE = 8_000;

const dirOf = (project: string) => path.join(project, 'documents');
const NAME = /^[^/\\\0:*?"<>|#\s.][^/\\\0:*?"<>|#\s]{0,63}$/u;

/** A name from a file name: what it says, made safe for a folder and a ref (no spaces, slashes or #). */
export function documentName(file: string): string {
  const stem = path.basename(file).replace(/\.[^.]+$/, '');
  const n = [...stem.replace(/[\s/\\\0:*?"<>|#]+/g, '-').replace(/^[-.]+|-+$/g, '')].slice(0, 64).join('');
  return n || 'document';
}

// ---------------------------------------------------------------- taking the words out

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENTITIES[e] ?? m),
  );

/** A Word file (.docx: a zip of XML): its paragraphs as Markdown (headings as #, list items as -, a table's cells
 * joined with |), and its pages where Word last broke them, when it saved that. */
export function readDocx(bytes: Uint8Array): Extracted {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' || f.name === 'word/styles.xml' || f.name === 'docProps/core.xml' });
  } catch {
    throw new Error('not a Word file (.docx): it does not open as one');
  }
  const xml = (n: string) => (files[n] ? new TextDecoder().decode(files[n]) : '');
  const body = xml('word/document.xml');
  if (!body) throw new Error('not a Word file (.docx): it has no word/document.xml');
  // a style's heading level, from its name ("heading 2", "Title") or its outline level
  const levels = new Map<string, number>();
  // and the styles that make a paragraph a list item ("List Bullet", "List Number")
  const lists = new Set<string>();
  for (const m of xml('word/styles.xml').matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const name = /<w:name w:val="([^"]+)"/.exec(m[2])?.[1] ?? '';
    if (/^list (bullet|number|paragraph)/i.test(name) || /<w:numPr>/.test(m[2])) lists.add(m[1]);
    const outline = /<w:outlineLvl w:val="(\d)"/.exec(m[2])?.[1];
    const h = /^heading\s*(\d)$/i.exec(name)?.[1];
    const level = name.toLowerCase() === 'title' ? 1 : h ? +h : outline !== undefined ? +outline + 1 : 0;
    if (level) levels.set(m[1], level);
  }
  const levelOf = (p: string) => {
    const own = /<w:outlineLvl w:val="(\d)"/.exec(p)?.[1];
    if (own !== undefined && +own < 9) return +own + 1;
    const id = /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1];
    return id ? (levels.get(id) ?? (/^heading(\d)$/i.exec(id) ? +id.slice(7) : 0)) : 0;
  };
  const pages: string[][] = [[]];
  const outline: Heading[] = [];
  let paged = false;
  let prev = '';
  let title = /<dc:title>([^<]*)<\/dc:title>/.exec(xml('docProps/core.xml'))?.[1];
  // paragraphs, and a table's rows: a row is one line of its cells' words
  for (const m of body.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>|<w:p\b[^>]*\/>|<w:p\b[\s\S]*?<\/w:p>/g)) {
    const block = m[0];
    if (/<w:br\b[^>]*w:type="page"|<w:lastRenderedPageBreak\/>/.test(block) && pages[pages.length - 1].some(Boolean)) {
      paged = true;
      pages.push([]);
    }
    // the words are read out of their runs (text, tabs, line breaks), never by taking tags away from the rest
    const words = (p: string) =>
      unxml(
        [...p.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>|<w:tab\/>|<w:br\b([^>]*)\/>/g)]
          .map((r) => r[1] ?? (r[0].startsWith('<w:tab') ? '\t' : /w:type="page"/.test(r[2] ?? '') ? '' : '\n'))
          .join(''),
      ).trim();
    if (block.startsWith('<w:tr')) {
      const cells = [...block.matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)].map((c) => words(c[0]).replace(/\s*\n\s*/g, ' '));
      const page = pages[pages.length - 1];
      // the rows of one table are one block
      if (cells.some(Boolean)) {
        if (page.at(-1)?.startsWith('| ') && /<w:tr\b/.test(prev)) page[page.length - 1] += `\n| ${cells.join(' | ')} |`;
        else page.push(`| ${cells.join(' | ')} |`);
      }
      prev = block;
      continue;
    }
    const text = words(block);
    if (!text) continue;
    const level = levelOf(block);
    if (level) {
      if (!title && /<w:pStyle w:val="Title"/.test(block)) title = text;
      outline.push({ level, title: text.replace(/\s+/g, ' '), page: pages.length });
      pages[pages.length - 1].push(`${'#'.repeat(Math.min(level, 6))} ${text}`);
    } else pages[pages.length - 1].push(/<w:numPr>/.test(block) || lists.has(/<w:pStyle w:val="([^"]+)"/.exec(block)?.[1] ?? '') ? `- ${text}` : text);
    prev = block;
  }
  return {
    pages: pages.map((p) => p.join('\n\n')),
    paged,
    outline: paged ? outline : outline.map((h) => ({ level: h.level, title: h.title })),
    ...(title?.trim() ? { title: unxml(title.trim()) } : {}),
  };
}

/** A PDF: each page's words in reading order, a line where the page breaks one, its bookmarks as the outline. */
export async function readPdf(bytes: Uint8Array): Promise<Extracted> {
  const { getDocumentProxy } = await import('unpdf');
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch (e) {
    throw new Error(`this PDF does not open: ${(e as Error).message}`);
  }
  try {
    if (pdf.numPages > MAX_PAGES) throw new Error(`the PDF has ${pdf.numPages} pages: MOGA reads documents of up to ${MAX_PAGES}`);
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const items = (await page.getTextContent()).items as { str?: string; hasEOL?: boolean }[];
      pages.push(
        items
          .map((it) => (it.str ?? '') + (it.hasEOL ? '\n' : ''))
          .join('')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          // Chinese or Japanese a line wraps mid-sentence: a long line goes on into the next without a break
          .replace(/^(.{20,}[\u3000-\u9fff\uff00-\uffef])\n(?=[\u3000-\u9fff\uff00-\uffef])/gmu, '$1')
          .trim(),
      );
      page.cleanup();
    }
    const outline: Heading[] = [];
    type Item = { title: string; dest: string | unknown[] | null; items: Item[] };
    const pageOf = async (dest: Item['dest']) => {
      try {
        const d = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
        const ref = d?.[0];
        return ref && typeof ref === 'object' ? (await pdf.getPageIndex(ref as never)) + 1 : typeof ref === 'number' ? ref + 1 : undefined;
      } catch {
        return undefined;
      }
    };
    const walk = async (items: Item[], level: number) => {
      for (const it of items) {
        const page = await pageOf(it.dest);
        outline.push({ level, title: it.title.replace(/\s+/g, ' ').trim(), ...(page ? { page } : {}) });
        if (it.items?.length && outline.length < 400) await walk(it.items, level + 1);
      }
    };
    await walk(((await pdf.getOutline()) ?? []) as Item[], 1);
    const info = ((await pdf.getMetadata().catch(() => null))?.info ?? {}) as { Title?: unknown };
    const title = typeof info.Title === 'string' && info.Title.trim() ? info.Title.trim() : undefined;
    return { pages, paged: true, outline, ...(title ? { title } : {}) };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/** Plain text or Markdown: one page, its # headings the outline. */
export function readText(bytes: Uint8Array): Extracted {
  const text = new TextDecoder().decode(bytes).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const outline = [...text.matchAll(/^(#{1,6})\s+(.+?)\s*#*$/gm)].map((m) => ({ level: m[1].length, title: m[2] }));
  return { pages: [text.trim()], paged: false, outline };
}

// ---------------------------------------------------------------- keeping it

const infoFile = (project: string, name: string) => path.join(dirOf(project), name, 'document.json');
const textFile = (project: string, name: string) => path.join(dirOf(project), name, 'text.md');

/** Takes a document in: its words out, kept under documents/<name>/ beside the file itself. The same bytes again are
 * the document already there; other bytes under a taken name need replace. */
export async function importDocument(project: string, file: string, bytes: Uint8Array, replace = false): Promise<DocumentInfo> {
  const base = path.basename(file);
  const ext = path.extname(base).toLowerCase();
  if (!DOCUMENT_EXTS.includes(ext)) throw new Error(`${base} is not a document (${DOCUMENT_EXTS.join(', ')})`);
  if (bytes.length > MAX_BYTES) throw new Error(`${base} is ${Math.round(bytes.length / 1024 / 1024)} MB: MOGA reads documents of up to 50 MB`);
  const name = documentName(base);
  const dir = path.join(dirOf(project), name);
  const kept = path.join(dir, base);
  if (fs.existsSync(infoFile(project, name)) && !replace) {
    const have = getDocument(project, name);
    const same = path.join(project, have.file);
    if (fs.existsSync(same) && Buffer.from(bytes).equals(fs.readFileSync(same))) return have;
    throw new Error(`documents/${name} exists already (replace=true to replace it)`);
  }
  const format: Format = ext === '.pdf' ? 'pdf' : ext === '.docx' ? 'docx' : 'text';
  const x = format === 'pdf' ? await readPdf(bytes) : format === 'docx' ? readDocx(bytes) : readText(bytes);
  const chars = x.pages.reduce((s, p) => s + p.length, 0);
  // a scan: pages with next to no words on them
  const scanned = format === 'pdf' && chars < 10 * x.pages.length;
  const info: DocumentInfo = {
    name,
    title: x.title || base.replace(/\.[^.]+$/, ''),
    file: path.relative(project, kept).split(path.sep).join('/'),
    format,
    ...(x.paged ? { pages: x.pages.length } : {}),
    chars,
    outline: x.outline,
    ...(scanned ? { scanned: true as const } : {}),
    imported: new Date().toISOString(),
  };
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(kept, bytes);
  fs.writeFileSync(textFile(project, name), x.paged ? x.pages.map((p, k) => `<!-- page ${k + 1} -->\n${p}`).join('\n\n') + '\n' : x.pages[0] + '\n');
  writeFileAtomic(infoFile(project, name), JSON.stringify(info, null, 2) + '\n');
  return info;
}

export function getDocument(project: string, name: string): DocumentInfo {
  if (!NAME.test(name) || !fs.existsSync(infoFile(project, name))) throw new Error(`no document "${name}" (search kind document)`);
  return JSON.parse(fs.readFileSync(infoFile(project, name), 'utf8'));
}

export function listDocuments(project: string): DocumentInfo[] {
  const d = dirOf(project);
  if (!fs.existsSync(d)) return [];
  return fs
    .readdirSync(d)
    .filter((n) => NAME.test(n) && fs.existsSync(infoFile(project, n)))
    .map((n) => getDocument(project, n))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function removeDocument(project: string, name: string) {
  getDocument(project, name);
  fs.rmSync(path.join(dirOf(project), name), { recursive: true, force: true });
}

/** The words, by page (a document without pages is page 1). */
export function pagesOf(project: string, name: string): { page: number; text: string }[] {
  const doc = getDocument(project, name);
  const text = fs.readFileSync(textFile(project, name), 'utf8');
  if (!doc.pages) return [{ page: 1, text: text.trim() }];
  return text
    .split(/^<!-- page (\d+) -->\n/m)
    .slice(1)
    .reduce<{ page: number; text: string }[]>((out, s, k, all) => (k % 2 ? out : [...out, { page: +s, text: (all[k + 1] ?? '').trim() }]), []);
}

/** Every word of a document, for search to find it by. */
export const wordsOf = (project: string, name: string): string =>
  pagesOf(project, name)
    .map((p) => p.text)
    .join('\n');

// ---------------------------------------------------------------- reading it

export type Reading = {
  document: string;
  title: string;
  /** Pages this answer covers ("3-5"), when the document has pages. */
  pages?: string;
  text: string;
  /** Where to read on, when the answer stopped short. */
  more?: string;
  /** For a search: how many passages hold the words. */
  found?: number;
};

/** "3", "3-5", "3-" (to the end) → the first and last page. */
function span(s: string, last: number): [number, number] {
  const m = /^\s*(\d+)\s*(?:[-–~]\s*(\d*)\s*)?$/.exec(s);
  if (!m) throw new Error(`pages is a page or a stretch of them, as "3" or "3-5" (not "${s}")`);
  const a = Math.max(1, +m[1]);
  const b = m[2] === undefined ? a : m[2] === '' ? last : +m[2];
  if (a > last) throw new Error(`the document has ${last} pages`);
  return [a, Math.min(Math.max(a, b), last)];
}

/**
 * A stretch of a document's words, each page after a [p.N] line to cite it by: some pages, the part under a heading,
 * the passages that hold some words (each with its page), or from the start. Never more than max characters: the
 * answer says where to read on.
 */
export function readDocument(project: string, name: string, o: { pages?: string; heading?: string; q?: string; max?: number } = {}): Reading {
  const doc = getDocument(project, name);
  const all = pagesOf(project, name);
  const max = Math.max(500, Math.min(o.max ?? READ_MAX, 40_000));
  const head = { document: name, title: doc.title };
  const mark = (p: number) => (doc.pages ? `[p.${p}]\n` : '');
  if (doc.scanned && !all.some((p) => p.text))
    return { ...head, text: '', more: 'a scan with no words in it: MOGA cannot read its pages yet; ask the person what it says' };
  // the passages that hold every word asked for
  if (o.q?.trim()) {
    const words = o.q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = all.flatMap((p) =>
      p.text
        .split(/\n{2,}/)
        .filter((para) => words.every((w) => para.toLowerCase().includes(w)))
        .map((para) => `${mark(p.page)}${para.trim()}`),
    );
    let text = '';
    let shown = 0;
    for (const h of hits) {
      if (text.length + h.length > max && shown) break;
      text += (text ? '\n\n' : '') + h.slice(0, max);
      shown++;
    }
    return {
      ...head,
      text,
      found: hits.length,
      ...(shown < hits.length ? { more: `${hits.length - shown} more passages: ask with fewer words, or read their pages` } : {}),
    };
  }
  let from = 0;
  let to = all.length - 1;
  let within: [number, number] | undefined;
  if (o.pages) {
    if (!doc.pages) throw new Error(`${name} has no pages: read it from the start, by heading or by words`);
    const [a, b] = span(o.pages, all.length);
    from = a - 1;
    to = b - 1;
  } else if (o.heading?.trim()) {
    const want = o.heading.toLowerCase().replace(/\s+/g, ' ').trim();
    const k = doc.outline.findIndex((h) => h.title.toLowerCase().includes(want));
    if (k < 0) throw new Error(`no heading "${o.heading}" in ${name}: its outline is in lookup document:${name}`);
    const h = doc.outline[k];
    const next = doc.outline.slice(k + 1).find((x) => x.level <= h.level);
    if (doc.pages && h.page) {
      from = h.page - 1;
      // a part of a PDF mostly starts a page: it ends on the page before the next heading's
      to = next?.page ? Math.max(from, next.page - 2) : all.length - 1;
    } else {
      // no pages: from the heading's line to the next heading as deep or less
      const text = all[0].text;
      const line = (t: string) => new RegExp(`^#{1,6}\\s+${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm');
      const a = text.search(line(h.title));
      const b = next ? text.slice(Math.max(a, 0) + 1).search(line(next.title)) : -1;
      within = [Math.max(a, 0), b < 0 ? text.length : Math.max(a, 0) + 1 + b];
    }
  }
  if (within) {
    const text = all[0].text.slice(...within);
    return { ...head, text: text.slice(0, max), ...(text.length > max ? { more: `cut at ${max} characters: read on with q, or a larger max` } : {}) };
  }
  let text = '';
  let last = from;
  for (let k = from; k <= to; k++) {
    const page = `${mark(all[k].page)}${all[k].text}`;
    if (text && text.length + page.length > max) break;
    text += (text ? '\n\n' : '') + page;
    last = k;
    if (text.length >= max) break;
  }
  const cut = text.length > max;
  text = text.slice(0, max);
  const pages = doc.pages ? (from === last ? `${from + 1}` : `${from + 1}-${last + 1}`) : undefined;
  const more = doc.pages
    ? last < to
      ? `read on from page ${last + 2} (pages "${last + 2}-${to + 1}")`
      : cut
        ? `page ${last + 1} was cut at ${max} characters: read it with q, or a larger max`
        : undefined
    : cut
      ? `cut at ${max} characters: read on by heading or with q`
      : undefined;
  return { ...head, ...(pages ? { pages } : {}), text, ...(more ? { more } : {}) };
}

/** A document in brief, for a message or lookup: what it is, its outline, and its opening, or all of it when it is short. */
export function cardOf(project: string, name: string): DocumentInfo & { opening?: string; text?: string; read: string } {
  const doc = getDocument(project, name);
  const r = readDocument(project, name, { max: doc.chars <= WHOLE ? WHOLE + 2000 : 1500 });
  const whole = doc.chars <= WHOLE && !r.more;
  return {
    ...doc,
    outline: doc.outline.slice(0, 80),
    ...(whole ? { text: r.text } : { opening: r.text }),
    read: whole
      ? 'all of it is here; cite pages as document:' + name + '#p<N>'
      : `read_document { name: "${name}", pages | heading | q }: a stretch at a time, each page marked [p.N]; cite as document:${name}#p<N>`,
  };
}
