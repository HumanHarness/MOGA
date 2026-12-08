// Component modules are executable. Only carry the modules used by this deck, and run them in an opaque-origin frame.
import { layersOf } from '../core/core.ts';
import type { Compiled, Doc, StageComponent } from '../core/types.ts';

export function usedDeckComponents(c: Compiled, source: Doc, allowComponents = false): Record<string, StageComponent> | undefined {
  const elements = [c, ...Object.values(c.nested ?? {})].flatMap((d) => layersOf(d).filter((l) => l.type === 'component'));
  if (!elements.length) return undefined;
  if (!allowComponents) throw new Error('This HTML deck uses executable project components. Use --allow_components only for components you trust.');
  const used = new Set<string>();
  for (const l of elements) {
    // The stage makes one custom element at build time. A changing tag cannot safely select a different module.
    if (l.anim.some((seg) => seg.prop === 'tag')) throw new Error(l.id + ': HTML deck component tag must not be animated');
    const tag = l.props.tag;
    if (typeof tag !== 'string' || !tag || !Object.hasOwn(source.components ?? {}, tag) || !source.components![tag]!.code.trim())
      throw new Error(l.id + ': built HTML deck component module is missing: ' + String(tag ?? '(no tag)'));
    used.add(tag);
  }
  return Object.fromEntries([...used].sort().map((tag) => [tag, source.components![tag]!]));
}

const attr = (s: string) => s.replace(/[&<>"\r\n]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\r': '&#13;', '\n': '&#10;' })[x]!);

export function sandboxDeck(innerHtml: string, title: string): string {
  // No allow-same-origin, allow-popups, allow-forms, allow-top-navigation, or allow-downloads.
  // srcdoc remains usable with frame-src 'none'; the embedding policy also rejects a remote frame navigation.
  // Inline methods and arbitrary module URLs still need their own strict CSP in the stage document.
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>${attr(title)}</title>
<style>html,body{margin:0;width:100%;height:100%;background:#131718}iframe{display:block;width:100%;height:100%;border:0}</style></head>
<body><iframe id="deck-sandbox" title="${attr(title)}" sandbox="allow-scripts" srcdoc="${attr(innerHtml)}"></iframe></body></html>
`;
}
