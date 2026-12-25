// The values an `<Html>` page declares in its one `application/moga+json` block (docs/decisions/html-pages.md, section
// 2), by the attribute each is written as (`param:angle`): what the page calls it, its type, range, group and default.
// ops/page-values.ts reads them from the pages and puts them on the tree, for whatever reads an element's values.
import type { PageValues, TsxEl, TsxTree } from './tsx-tree.ts';

/** The values the page an `<Html>` shows declares; none for any other element, or a page that could not be read. */
export const pageValuesOf = (tree: Pick<TsxTree, 'pages'> | null | undefined, el: Pick<TsxEl, 'tag' | 'attrs'>): PageValues | undefined =>
  el.tag === 'Html' && el.attrs.src !== undefined ? tree?.pages?.[el.attrs.src] : undefined;
