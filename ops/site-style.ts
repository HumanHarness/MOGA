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
