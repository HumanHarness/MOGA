// What a website's page uses for its look (DP1.3), read inside the page: the desktop's headless Chromium runs it
// (ops/render.ts) and so does the web version's capture on Cloudflare's browsers (web/worker.ts). It must stand alone:
// it is sent to the page as source.
import type { SiteStyle } from './sites.ts';

// Runs in the page: hides cookie and consent prompts (a box laid over the page that asks about cookies, tracking or
// privacy and has a button to answer) so the pictures show the site, not the prompt.
export function hideConsent(): void {
  const asks = /cookie|consent|gdpr|privacy|tracking|analytics|隐私|统计|追踪/i;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
    const pos = getComputedStyle(el).position;
    if (pos === 'static' || pos === 'relative' || el.matches('header, nav') || el.querySelector('nav')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.width * r.height > innerWidth * innerHeight * 0.5) continue;
    if (asks.test(el.innerText || '') && el.querySelector('button, [role=button], a[class*=btn i], a[class*=button i]'))
      el.style.setProperty('display', 'none', 'important');
  }
}

// Runs in the page: the design values it uses, weighted by how much of the first screens they cover.
export function readSiteStyle(): SiteStyle {
  const area = new Map<string, { share: number; as: 'background' | 'text' | 'border' }>();
  const fonts = new Map<string, number>();
  const radii = new Map<string, number>();
  const screen = innerWidth * innerHeight * 3;
  const add = (c: string, w: number, as: 'background' | 'text' | 'border') => {
    if (!c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c)) return;
    const k = `${as} ${c}`;
    area.set(k, { share: (area.get(k)?.share ?? 0) + w, as });
  };
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('body, body *'))) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.top > innerHeight * 3) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const a = Math.min(r.width * r.height, screen) / screen;
    add(cs.backgroundColor, a, 'background');
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
    if (own) {
      const w = (el.textContent || '').trim().length;
      add(cs.color, w / 1000, 'text');
      const f = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      fonts.set(f, (fonts.get(f) ?? 0) + w);
    }
    if (parseFloat(cs.borderTopWidth) > 0) add(cs.borderTopColor, a / 10, 'border');
    if (cs.borderRadius && cs.borderRadius !== '0px') radii.set(cs.borderRadius, (radii.get(cs.borderRadius) ?? 0) + 1);
  }
  // the custom properties set on the root (in media queries and theme selectors too), as the page computes them now;
  // long values (inline SVG, gradients of gradients) are left out
  const names = new Set<string>();
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule && /(^|[\s,(])(:root|html|body)\b/.test(rule.selectorText))
        for (const name of Array.from(rule.style)) if (name.startsWith('--')) names.add(name);
      if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules);
    }
  };
  for (const sheet of Array.from(document.styleSheets))
    try {
      walk(sheet.cssRules);
    } catch {
      // another origin's sheet
    }
  const vars: Record<string, string> = {};
  const root = getComputedStyle(document.documentElement);
  for (const name of names) {
    const v = root.getPropertyValue(name).trim();
    if (v && v.length <= 120 && !v.includes('url(') && Object.keys(vars).length < 120) vars[name] = v;
  }
  const fontTotal = [...fonts.values()].reduce((a, b) => a + b, 0) || 1;
  const words = (sel: string, n: number) =>
    [
      ...new Set(
        Array.from(document.querySelectorAll<HTMLElement>(sel))
          .map((e) => (e.innerText || '').trim().replace(/\s+/g, ' '))
          .filter((t) => t && t.length < 120),
      ),
    ].slice(0, n);
  return {
    description: document.querySelector<HTMLMetaElement>('meta[name=description]')?.content ?? '',
    colors: [...area.entries()]
      .map(([k, v]) => ({ color: k.slice(k.indexOf(' ') + 1), share: +v.share.toFixed(3), as: v.as }))
      .sort((a, b) => b.share - a.share)
      .slice(0, 16),
    vars,
    fonts: [...fonts.entries()]
      .map(([family, n]) => ({ family, share: +(n / fontTotal).toFixed(2) }))
      .sort((a, b) => b.share - a.share)
      .slice(0, 5),
    radii: [...radii.entries()]
      .map(([radius, count]) => ({ radius, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    headings: words('h1, h2, h3', 12),
    buttons: words('button, a[class*=button i], a[class*=btn i], [role=button]', 12),
  };
}

// Runs in the page: the page's parts, top to bottom (the hero, each band of features, the pricing, the footer), as
// boxes in page pixels with their heading and first words, for a promo to show one at a time. A part is a wide block
// between 240 and 1600 px tall that holds no other part; at most 10.
export function findSections(): { x: number; y: number; w: number; h: number; heading: string; text: string }[] {
  const wide = (r: DOMRect) => r.width >= innerWidth * 0.6 && r.height >= 240 && r.height <= 1600;
  const all = Array.from(document.querySelectorAll<HTMLElement>('body *')).filter((e) => {
    const cs = getComputedStyle(e);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.position !== 'fixed' && wide(e.getBoundingClientRect());
  });
  // the outermost wide blocks whose own children are not all wide blocks too
  const parts = all.filter((e) => !all.some((o) => o !== e && o.contains(e)));
  const split = (e: HTMLElement): HTMLElement[] => {
    const kids = Array.from(e.children).filter((k) => all.includes(k as HTMLElement)) as HTMLElement[];
    return kids.length >= 2 ? kids.flatMap(split) : [e];
  };
  const out = parts
    .flatMap((e) => (e.getBoundingClientRect().height > innerHeight * 1.5 ? split(e) : [e]))
    .map((e) => {
      e.dataset.mogaPart = '';
      const r = e.getBoundingClientRect();
      const h = e.querySelector('h1, h2, h3');
      return {
        x: Math.max(0, Math.round(r.left + scrollX)),
        y: Math.max(0, Math.round(r.top + scrollY)),
        w: Math.round(Math.min(r.width, innerWidth)),
        h: Math.round(r.height),
        heading: (h?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120),
        text: (e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 280),
      };
    })
    .filter((p) => p.text)
    .sort((a, b) => a.y - b.y);
  return out.filter((p, i) => !out.slice(0, i).some((q) => p.y < q.y + q.h - 40)).slice(0, 10);
}

/** A frozen piece of the page: its HTML with every computed style inlined, so it draws the same anywhere. */
export type FrozenPart = {
  heading: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  html: string;
  elements: { kind: string; text: string; x: number; y: number; w: number; h: number; html: string }[];
};

// Runs in the page, after findSections: each part findSections chose (top to bottom, at the page boxes it returned)
// as HTML whose computed styles are written onto every element, and inside it the pieces a promo rebuilds one at a
// time (the header, headings, buttons, cards, inputs, logos), frozen the same way. Only what differs from a bare
// element's style is written; scripts, frames and handlers are left out; a canvas becomes its picture.
export function freezeParts(boxes: { x: number; y: number; w: number; h: number; heading: string; text: string }[]): FrozenPart[] {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const fdoc = frame.contentDocument!;
  const fwin = frame.contentWindow!;
  const defaults = new Map<string, Record<string, string>>();
  const base = (tag: string) => {
    if (!defaults.has(tag)) {
      const el = fdoc.createElement(tag);
      fdoc.body.appendChild(el);
      const cs = fwin.getComputedStyle(el);
      const o: Record<string, string> = {};
      for (const k of Array.from(cs)) o[k] = cs.getPropertyValue(k);
      defaults.set(tag, o);
      el.remove();
    }
    return defaults.get(tag)!;
  };
  const SKIP =
    /^(transition|animation|will-change|cursor|pointer-events|user-select|-webkit-user|-webkit-tap|caret|scroll|overscroll|touch-action|view-transition|content-visibility|contain|perspective-origin|transform-origin|inset-|block-size|inline-size|min-block|min-inline|max-block|max-inline|border-block|border-inline|margin-block|margin-inline|padding-block|padding-inline)/;
  const INHERITED = new Set([
    'color',
    'font-family',
    'font-size',
    'font-weight',
    'font-style',
    'font-variant',
    'font-feature-settings',
    'font-variation-settings',
    'font-stretch',
    'line-height',
    'letter-spacing',
    'word-spacing',
    'text-align',
    'text-transform',
    'text-indent',
    'text-shadow',
    'white-space',
    'white-space-collapse',
    'text-wrap',
    'text-wrap-mode',
    'word-break',
    'overflow-wrap',
    'direction',
    'visibility',
    'list-style-type',
    'list-style-position',
    '-webkit-font-smoothing',
    'text-rendering',
    'fill',
    'stroke',
    'tab-size',
    'hyphens',
  ]);
  const DROP = new Set(['script', 'noscript', 'iframe', 'template', 'style', 'link', 'meta', 'object', 'embed', 'dialog']);
  let nodes = 0;
  const freeze = (src: Node, root: boolean): Node | null => {
    if (src.nodeType === 3) return document.createTextNode(src.textContent || '');
    if (src.nodeType !== 1 || ++nodes > 4000) return null;
    const el = src as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (DROP.has(tag)) return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return null;
    const r = el.getBoundingClientRect();
    if (el instanceof SVGElement) {
      if (tag !== 'svg') return null;
      const svg = el.cloneNode(true) as SVGSVGElement;
      svg.setAttribute('width', String(r.width));
      svg.setAttribute('height', String(r.height));
      svg.style.cssText = `display:${cs.display};width:${r.width}px;height:${r.height}px;color:${cs.color};fill:${cs.fill};stroke:${cs.stroke};flex-shrink:0;vertical-align:${cs.verticalAlign}`;
      // a <use> pointing into a sprite elsewhere on the page brings its symbol along
      for (const u of Array.from(svg.querySelectorAll('use'))) {
        const ref = u.getAttribute('href') || u.getAttribute('xlink:href') || '';
        const sym = ref.startsWith('#') ? document.getElementById(ref.slice(1)) : null;
        if (sym) {
          const g = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          if (sym.getAttribute('viewBox')) g.setAttribute('viewBox', sym.getAttribute('viewBox')!);
          g.innerHTML = sym.innerHTML;
          u.replaceWith(g);
        }
      }
      return svg;
    }
    let out: HTMLElement;
    if (tag === 'canvas' || tag === 'video') {
      out = document.createElement('img');
      try {
        (out as HTMLImageElement).src = tag === 'canvas' ? (el as HTMLCanvasElement).toDataURL() : (el as HTMLVideoElement).poster;
      } catch {
        // a canvas drawn from another origin cannot be read
      }
    } else out = document.createElement(tag.includes('-') || tag === 'body' || tag === 'html' ? 'div' : tag);
    if (tag === 'img') {
      (out as HTMLImageElement).src = (el as HTMLImageElement).currentSrc || (el as HTMLImageElement).src;
      out.setAttribute('alt', el.getAttribute('alt') || '');
    }
    if (tag === 'input' || tag === 'textarea') {
      const v = (el as HTMLInputElement).value || el.getAttribute('placeholder') || '';
      if (tag === 'textarea') out.textContent = v;
      else out.setAttribute('value', v);
      if (el.getAttribute('placeholder')) out.setAttribute('placeholder', el.getAttribute('placeholder')!);
      if ((el as HTMLInputElement).type) out.setAttribute('type', (el as HTMLInputElement).type);
    }
    const d = base(out.tagName.toLowerCase());
    // an inherited value equal to the tag's default can still differ from what the new parent passes down
    const pcs = !root && el.parentElement ? getComputedStyle(el.parentElement) : null;
    const css: string[] = [];
    for (const k of Array.from(cs)) {
      if (k.startsWith('--') || SKIP.test(k)) continue;
      const v = cs.getPropertyValue(k);
      if (root || v !== d[k] || (pcs && INHERITED.has(k) && v !== pcs.getPropertyValue(k))) css.push(`${k}:${v}`);
    }
    // a style written without its width falls back to medium (3px)
    for (const side of ['top', 'right', 'bottom', 'left']) css.push(`border-${side}-width:${cs.getPropertyValue(`border-${side}-width`)}`);
    css.push(`outline-width:${cs.outlineWidth}`);
    if (cs.position === 'fixed' || cs.position === 'sticky') css.push('position:relative', 'top:auto', 'left:auto', 'right:auto', 'bottom:auto');
    if (root)
      css.push(
        'position:relative',
        'margin:0',
        'top:auto',
        'left:auto',
        'right:auto',
        'bottom:auto',
        `width:${r.width}px`,
        `height:${r.height}px`,
        'box-sizing:border-box',
        'overflow:hidden',
        'transform:none',
      );
    out.setAttribute('style', css.join(';'));
    if (tag !== 'canvas' && tag !== 'video' && tag !== 'textarea')
      for (const c of Array.from(el.childNodes)) {
        const f = freeze(c, false);
        if (f) out.appendChild(f);
      }
    return out;
  };
  const html = (el: HTMLElement) => {
    nodes = 0;
    const f = freeze(el, true);
    return f ? (f as HTMLElement).outerHTML : '';
  };
  const box = (el: Element, rel?: DOMRect) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left - (rel?.left ?? -scrollX)), y: Math.round(r.top - (rel?.top ?? -scrollY)), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const words = (el: HTMLElement) => (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 160);
  const seen = new Set<Element>();
  // the pieces a promo rebuilds one at a time, best first: the header, headings, buttons, inputs, cards, logos
  const pick = (root: HTMLElement, rel: DOMRect) => {
    const fits = (el: Element, min: [number, number], max: [number, number]) => {
      const r = el.getBoundingClientRect();
      return r.width >= min[0] && r.height >= min[1] && r.width <= max[0] && r.height <= max[1];
    };
    const filled = (el: Element) => {
      const cs = getComputedStyle(el);
      return (
        (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') ||
        cs.boxShadow !== 'none' ||
        parseFloat(cs.borderTopWidth) > 0 ||
        cs.backgroundImage !== 'none'
      );
    };
    const kinds: [string, string, (el: Element) => boolean, number][] = [
      ['heading', 'h1, h2, h3', (el) => fits(el, [40, 16], [1440, 400]), 3],
      ['button', 'button, [role=button], a', (el) => fits(el, [48, 24], [520, 120]) && filled(el) && !!words(el as HTMLElement), 4],
      ['input', 'textarea, input[type=text], input[type=search], input:not([type]), [contenteditable=true], form', (el) => fits(el, [120, 24], [1200, 600]), 2],
      ['card', 'div, li, article, section, figure, aside', (el) => fits(el, [140, 80], [1100, 760]) && filled(el), 6],
      ['logo', 'img, svg', (el) => fits(el, [20, 20], [600, 300]), 3],
    ];
    const out: FrozenPart['elements'] = [];
    for (const [kind, sel, ok, n] of kinds) {
      let k = 0;
      for (const el of Array.from(root.querySelectorAll<HTMLElement>(sel))) {
        if (k >= n) break;
        if (seen.has(el) || [...seen].some((s) => s.contains(el) || el.contains(s)) || !ok(el)) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
        seen.add(el);
        k++;
        out.push({ kind, text: words(el), ...box(el, rel), html: html(el) });
      }
    }
    return out.sort((a, b) => a.y - b.y || a.x - b.x);
  };
  const parts = Array.from(document.querySelectorAll<HTMLElement>('[data-moga-part]'));
  const header = document.querySelector<HTMLElement>('header, nav, [role=banner]');
  const result: FrozenPart[] = [];
  if (header) {
    seen.add(header);
    const b = box(header);
    result.push({ heading: 'header', text: words(header), ...b, html: html(header), elements: [] });
  }
  for (const b of boxes) {
    const el = parts.find((p) => Math.abs(p.getBoundingClientRect().top + scrollY - b.y) < 2);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    result.push({ ...b, html: html(el), elements: pick(el, r) });
  }
  frame.remove();
  return result;
}

/** The stylesheets of the page, for its @font-face rules: an address to fetch, or the rules of an inline sheet. */
export function readSheets(): { href?: string; text?: string }[] {
  return Array.from(document.styleSheets).map((s) => {
    if (s.href) return { href: s.href };
    try {
      return { text: Array.from(s.cssRules, (r) => r.cssText).join('\n') };
    } catch {
      return {};
    }
  });
}
