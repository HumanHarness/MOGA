// The websites older projects kept as references for a look, which MOGA no longer captures (#2420). What was kept
// stays in the project and its films draw from it as they did: the colours as tokens, the fonts, and the pages and
// pictures under sites/<name>/, which html and image layers name by path.
//   sites/<name>/site.json   { name, style: { vars, darkVars, colors }, fonts, … }
import fs from 'node:fs';
import path from 'node:path';

/** What is read of a kept website; its site.json says more. */
type Site = {
  name: string;
  style: {
    colors: { color: string; as: 'background' | 'text' | 'border' }[];
    /** The page's :root custom properties in light, and (darkVars) in dark. */
    vars: Record<string, string>;
    darkVars?: Record<string, string>;
  };
  /** /sites/<name>/fonts.css: the @font-face rules of the page's fonts. */
  fonts?: string;
};

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

const COLOR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([^)]*\)|oklch\([^)]*\))$/i;
/**
 * A site's colours as tokens, so a composition uses them like any other: every colour custom property becomes
 * {site.<name>.<property>} with its dark value; a site without colour properties gives its most used background
 * and text colours as bg-1… and ink-1….
 */
function siteTokens(site: Site): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const add = (key: string, light: string, dark?: string) => {
    out[key] = { $type: 'color', $value: light, ...(dark && dark !== light ? { $extensions: { dark } } : {}) };
  };
  for (const [k, v] of Object.entries(site.style.vars)) {
    const key = k.replace(/^--/, '').replace(/[^A-Za-z0-9_-]+/g, '-');
    const dark = site.style.darkVars?.[k];
    if (key && COLOR.test(v)) add(key, v, dark && COLOR.test(dark) ? dark : undefined);
  }
  if (!Object.keys(out).length)
    for (const as of ['background', 'text'] as const)
      site.style.colors
        .filter((c) => c.as === as)
        .slice(0, 3)
        .forEach((c, i) => add(`${as === 'background' ? 'bg' : 'ink'}-${i + 1}`, c.color));
  return out;
}
/** Every kept site's colours under "site": merged into the project's tokens. */
export function sitesTokens(project: string): Record<string, unknown> {
  const sites = listSites(project);
  return sites.length ? { site: Object.fromEntries(sites.map((s) => [s.name, siteTokens(s)])) } : {};
}

/** The stylesheets of the kept sites' fonts. */
export const sitesFonts = (project: string): string[] => listSites(project).flatMap((s) => (s.fonts ? [s.fonts] : []));

function listSites(project: string): Site[] {
  const d = path.join(project, 'sites');
  if (!fs.existsSync(d)) return [];
  return fs
    .readdirSync(d)
    .filter((n) => fs.existsSync(path.join(d, n, 'site.json')))
    .map((n) => {
      if (!NAME.test(n)) throw new Error(`invalid site name "${n}"`);
      return JSON.parse(fs.readFileSync(path.join(d, n, 'site.json'), 'utf8')) as Site;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
