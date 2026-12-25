// The page's side of an export's `<Html>` pages (docs/decisions/web.md, section 7a): the engine draws an export in the
// kernel, which has no document, so it asks the page to draw each page a frame wants with HTML-in-Canvas
// (runtime/engine-pages.ts) and hands the pictures back, moved, not copied. A page's src is read from the project
// through `/project/` (web/src/serve.ts), so its own scripts, styles and pictures load relative to it as on the
// desktop, where CEF reads them from the project's folder.
import { transfersPages, drawsPages, pageDrawer, pageUrl, type PageWanted, type PagesDrawn } from '../../runtime/engine-pages.ts';
import { threeFiles } from '../../runtime/page-files.ts';
import { mogaSheets } from '../../runtime/stage-fonts.ts';
import { moving } from './rpc.ts';

/** Where the page thread reads a project's files (web/src/serve.ts). */
export const PROJECT_FILES = '/project/';

/** What the web version says where this browser cannot draw a page (web.md section 7a). */
export const CANNOT_DRAW_PAGES =
  '你的工程用到了 HTML 图层，当前浏览器无法渲染。请换用较新版本的 Chrome 或 Edge，或使用 MOGA 桌面端。 (This project uses an HTML layer, which this browser cannot draw. Use a recent Chrome or Edge, or the MOGA desktop app.)';

/** One export's pages: a work drawing them, and a new one lets the last one's go (another project's pages share keys). */
let drawer: { work: string; d: ReturnType<typeof pageDrawer> } | null = null;

/** The pages `pages` owe drawn at their frames, within `budget` ms each, for the work `work`; `shim`, the engine's clock. */
export async function drawPagesHere(work: string, pages: PageWanted[], budget: number, shim: string, base = ''): Promise<PagesDrawn> {
  if (!drawsPages() && !transfersPages()) throw new Error(CANNOT_DRAW_PAGES);
  if (drawer?.work !== work) {
    drawer?.d.dispose();
    drawer = {
      work,
      d: pageDrawer(pageUrl(base + PROJECT_FILES), shim, undefined, {
        three: threeFiles(location.href),
        sheets: mogaSheets(new URL('/stage.html', location.href).href),
        fixed: true,
      }),
    };
  }
  return drawer.d.draw(pages, budget);
}

/** The work is over: its pages are let go. */
export function pagesDoneHere(work: string): void {
  if (drawer?.work !== work) return;
  drawer.d.dispose();
  drawer = null;
}

/** The same, asked by the engine worker: the pictures moved to it. */
export const pagesHandlers = {
  /** Whether this browser draws pages itself (HTML-in-Canvas): a feature test. */
  'pages.can': (): boolean => drawsPages() || transfersPages(),
  /** Whether this tab is in the background, where nothing is painted (tab-behind.ts). */
  'pages.hidden': (): boolean => document.hidden,
  async 'pages.draw'(work: string, pages: PageWanted[], budget: number, shim: string, base = ''): Promise<PagesDrawn> {
    const r = await drawPagesHere(work, pages, budget, shim, base);
    return moving(
      r,
      r.drawn.map((p) => p.bitmap),
    );
  },
  'pages.done': pagesDoneHere,
};
