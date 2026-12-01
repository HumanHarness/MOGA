// What a website's page uses for its look (DP1.3), read inside the page: the desktop's headless Chromium runs it
// (ops/render.ts) and so does the web version's capture on Cloudflare's browsers (web/worker.ts). It must stand alone:
// it is sent to the page as source.
import type { SiteStyle } from './sites.ts';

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
  const vars: Record<string, string> = {};
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // another origin's sheet
    }
    for (const rule of Array.from(rules))
      if (rule instanceof CSSStyleRule && /^(:root|html|body)$/.test(rule.selectorText.trim()))
        for (const name of Array.from(rule.style))
          if (name.startsWith('--') && Object.keys(vars).length < 120) vars[name] = rule.style.getPropertyValue(name).trim();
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
