// What a message says of the person's material when they point at it: a website taken for its look, and a document
// brought to read (a PDF, a Word file, notes). Split from chat.ts.
import path from 'node:path';
import { getSite, siteTokens } from '../ops/sites.ts';
import { cardOf, readDocument } from '../ops/documents.ts';

const esc = (x: string) => x.replace(/"/g, "'");

export function siteRef(dir: string, id: string, tag: string): string {
  // a website to make a promo of: its pictures (to look at, and to show: src is what an image element takes), its
  // parts with their words, and the values it uses, so the film shows what it says in its own look
  const w = getSite(dir, id);
  const st = w.style;
  const tokens = siteTokens(w) as Record<string, { $value: string; $extensions?: { dark: string } }>;
  const size = (k: string) => (k === 'full' && w.full ? ` w="${w.full.w}" h="${w.full.h}"` : k === 'full' ? '' : ' w="1440" h="900"');
  // with the page's own elements kept, the pictures are only to look at: the film is built from the elements
  const live = (w.parts ?? []).length > 0;
  const shots = Object.entries(w.shots).map(
    ([k, v]) => `\n  <picture theme="${k}" path="${esc(path.join(dir, v))}"${live ? '' : ` src="/${esc(v)}"`}${size(k)}/>`,
  );
  const sections = live
    ? (w.parts ?? []).map(
        (x) =>
          `\n  <part html="${esc(x.html)}" w="${x.w}" h="${x.h}" heading="${esc(x.heading)}">${esc(x.text.slice(0, 300))}${x.elements
            .map(
              (e) => `\n    <element kind="${e.kind}" html="${esc(e.html)}" x="${e.x}" y="${e.y}" w="${e.w}" h="${e.h}">${esc(e.text.slice(0, 120))}</element>`,
            )
            .join('')}\n  </part>`,
      )
    : (w.sections ?? []).map((x) => `\n  <section src="/${esc(x.shot)}" y="${x.y}" w="${x.w}" h="${x.h}" heading="${esc(x.heading)}">${esc(x.text)}</section>`);
  return `<${tag} kind="site" name="${w.name}" url="${esc(w.url)}" title="${esc(w.title)}">
  <description>${esc(st.description)}</description>${shots.join('')}${sections.join('')}
  <colors>${st.colors.map((c) => `${c.as} ${c.color} ${Math.round(c.share * 100)}%`).join('; ')}</colors>
  <fonts${w.fonts ? ' loaded="true"' : ''}>${st.fonts.map((f) => `${f.family} ${Math.round(f.share * 100)}%`).join('; ')}</fonts>
  <radii>${st.radii.map((x) => `${x.radius} ×${x.count}`).join('; ')}</radii>${
    Object.keys(tokens).length
      ? `\n  <tokens>${Object.entries(tokens)
          .slice(0, 60)
          .map(([k, t]) => `{site.${w.name}.${k}} ${t.$value}${t.$extensions ? ` / dark ${t.$extensions.dark}` : ''}`)
          .join('; ')}</tokens>`
      : ''
  }
  <headings>${esc(st.headings.join(' | '))}</headings>
  <buttons>${esc(st.buttons.join(' | '))}</buttons>
</${tag}>`;
}

/**
 * A document: what it is and its outline with pages, then the whole of it when it is short, else its opening and how to
 * read on (read_document), so a long document never sits whole in the conversation. A page pointed at
 * (<name>#p<N>) comes in full.
 */
export function documentRef(dir: string, id: string, tag: string): string {
  const [name, page] = id.split('#p');
  const d = cardOf(dir, name);
  const words = (s: string) => s.replaceAll(`</${tag}`, `< /${tag}`);
  const head = `<${tag} kind="document" name="${esc(d.name)}" title="${esc(d.title)}" format="${d.format}"${d.pages ? ` pages="${d.pages}"` : ''} chars="${d.chars}"${d.scanned ? ' scanned="true"' : ''}>`;
  const outline = d.outline.length
    ? `\n  <outline>${d.outline.map((h) => `\n    ${'  '.repeat(h.level - 1)}${h.title}${h.page ? ` (p.${h.page})` : ''}`).join('')}\n  </outline>`
    : '';
  const shown = page
    ? `\n  <page n="${page}">\n${words(readDocument(dir, name, { pages: page }).text)}\n  </page>`
    : d.text !== undefined
      ? `\n  <text>\n${words(d.text)}\n  </text>`
      : `\n  <opening>\n${words(d.opening ?? '')}\n  </opening>`;
  return `${head}${outline}${shown}\n  <read>${esc(d.read)}</read>\n</${tag}>`;
}

/** How the agent points at things in a reply: in the form the person's own @-mentions reach it, which the Studio draws
 * as chips that open what they name (studio/features/reply-mentions.tsx). Part of the standing instructions. */
export const CITING = `Use link for a TSX attribute (composition, element, attr, t), a change (composition, diff), or a comparison (compare, t, with 2–4 explicit saved versions in order). The reply shows a chip. For shared controls on a TSX Null edit controls and expressions in TSX. For a mapping, read element_params, then element_params with proposeMapping (driver and driverAttr from drivers): write its value over its expected text in the file.
Citing. In a reply, point at what you changed or mean with a mention, in the form the person's own mentions reach you; the app shows each as a chip with its name that opens it, so do not write the name again beside it. Only cite a version as a commit when the edit returns a project history commit. For a branch edit, never use its head as a commit mention. Name the direction in plain text. For a project history commit, cite it after the sentence that says what that change did, <mention kind="commit" id="<commit>"/>, a run of edits that make one change as id="<first>..<last>", and in a reply said with the edit itself (reply) the version that edit makes as id="this"; the person presses it to review that change before and after. Also: <mention kind="element" composition="<composition>" id="<element id>"/>, <mention kind="composition" id="<name>"/>, <mention kind="asset" id="<name>"/>, <mention kind="media" id="<path>"/> (a clip, picture or sound), <mention kind="reference" id="<path>"/> (a reference video), <mention kind="chat" id="<chat id>"/> (another conversation). Use only ids a tool answer or the message gave you, a few per reply, never inside code.`;

/** How to treat a kind of thing once the person points at one. */
export const GUIDE = {
  reference: `Reference videos carry marks: the seconds and region worth copying (good) or to avoid (bad); use look with reference, and recreate exactly the marked stretch and region.`,
  site: `A <mention kind="site"> is a website to make a promo of (the site-promo skill), rebuilt from its own elements (an html element takes a <part> or <element> html) and words, its fonts usable by name when <fonts loaded="true">; only when the message names another product does the site just lend its look. Its colours are already project tokens ({site.<name>.*}, light and dark): colour with those refs (a colour is one string; there is no {light, dark} object).`,
  rule: `Inspect a rule with search by ref. Only change a project rule when asked. Recheck with lint.`,
};

/** How the agent answers a question about MOGA itself: from the Studio's map, then shown on the person's own screen. */
export const TOURS = `Questions about MOGA. When the person asks what MOGA can do or how to do something in it, load studio_map and show_in_studio (load_tools) and answer from studio_map { q } (each panel, what a person does there, the controls), briefly, by panel; then offer to show them. When they want it, show_in_studio { tour } plays a guided tour you write in their Studio, this window: a few steps in their language, each pointing at one control from studio_map (press or type only to open what the next step points at, never to delete or send).`;
