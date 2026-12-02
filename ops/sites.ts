// Sites (DP1.3): a website taken as a reference for a promo's look, lighter than linking a codebase. A person pastes a
// URL; MOGA opens it, keeps its first screen in light and dark (and the whole page) and the design values it uses, under
//   sites/<name>/site.json   { url, title, captured, style: { colors, vars, fonts, radii, headings, buttons } }
//   sites/<name>/light.png, dark.png, full.png
// Then @ reaches it like any 素材, and the agent builds in that style from the pictures and the values.
import fs from 'node:fs';
import path from 'node:path';
import { relPath } from './rel.ts';

export type SiteStyle = {
  description: string;
  colors: { color: string; share: number; as: 'background' | 'text' | 'border' }[];
  /** The :root custom properties as the page computes them in light, and (darkVars) in dark. */
  vars: Record<string, string>;
  darkVars?: Record<string, string>;
  fonts: { family: string; share: number }[];
  radii: { radius: string; count: number }[];
  headings: string[];
  buttons: string[];
};
/** A part of the page as its own picture (the hero, a feature band, the pricing, the footer): what it says, where it starts on the page and its size. */
export type SiteSection = { shot: string; heading: string; text: string; y: number; w: number; h: number };
/**
 * A part of the page as the page itself: html is the /sites/<name>/html/… file of it with every style written on
 * (an "html" layer shows it), and its elements the pieces inside it frozen the same way (the header, headings,
 * buttons, inputs, cards, logos), at x, y within the part.
 */
export type SitePart = {
  heading: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  html: string;
  elements: { kind: string; text: string; x: number; y: number; w: number; h: number; html: string }[];
};
export type SiteCapture = {
  url: string;
  title: string;
  shots: Record<string, string>;
  style: SiteStyle;
  sections?: SiteSection[];
  full?: { w: number; h: number };
  parts?: SitePart[];
  /** /sites/<name>/fonts.css: the @font-face rules of the fonts the page uses, their files kept beside it. */
  fonts?: string;
};
export type Site = {
  name: string;
  url: string;
  title: string;
  captured: string;
  style: SiteCapture['style'];
  shots: Record<string, string>;
  sections?: SiteSection[];
  full?: { w: number; h: number };
  parts?: SitePart[];
  fonts?: string;
};

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const sitesDir = (project: string) => path.join(project, 'sites');

/** A URL MOGA may open: http or https only. */
export function checkSiteUrl(u: string): string {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    throw new Error(`not a web address: "${u}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(`only http and https sites (${u})`);
  return url.href;
}

/** A name from the address: its host without www, made safe, unique among the sites kept already. */
export function siteName(u: string, taken: string[]): string {
  const host = new URL(u).hostname.replace(/^www\./, '');
  const stem =
    host
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'site';
  let n = stem;
  for (let k = 2; taken.includes(n); k++) n = `${stem}-${k}`;
  return n;
}

const COLOR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([^)]*\)|oklch\([^)]*\))$/i;
/**
 * A site's colours as tokens, so a composition uses them like any other: every colour custom property becomes
 * {site.<name>.<property>} with its dark value; a site without colour properties gives its most used background
 * and text colours as bg-1… and ink-1….
 */
export function siteTokens(site: Site): Record<string, unknown> {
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

export function listSites(project: string): Site[] {
  const d = sitesDir(project);
  if (!fs.existsSync(d)) return [];
  return fs
    .readdirSync(d)
    .filter((n) => fs.existsSync(path.join(d, n, 'site.json')))
    .map((n) => getSite(project, n))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getSite(project: string, name: string): Site {
  if (!NAME.test(name)) throw new Error(`invalid site name "${name}"`);
  const f = path.join(sitesDir(project), name, 'site.json');
  if (!fs.existsSync(f)) throw new Error(`no site "${name}" (list_sites)`);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

/** Keeps a capture under sites/<name>/, with the pictures' paths relative to the project. */
export function saveSite(project: string, name: string, c: SiteCapture): Site {
  if (!NAME.test(name)) throw new Error(`invalid site name "${name}" (letters, digits, _ and -)`);
  const site: Site = {
    name,
    url: c.url,
    title: c.title,
    captured: new Date().toISOString(),
    style: c.style,
    shots: Object.fromEntries(Object.entries(c.shots).map(([k, v]) => [k, relPath(project, v)])),
    ...(c.sections ? { sections: c.sections.map((x) => ({ ...x, shot: relPath(project, x.shot) })) } : {}),
    ...(c.full ? { full: c.full } : {}),
    ...(c.parts ? { parts: c.parts } : {}),
    ...(c.fonts ? { fonts: c.fonts } : {}),
  };
  fs.writeFileSync(path.join(sitesDir(project), name, 'site.json'), JSON.stringify(site, null, 2) + '\n');
  return site;
}

export function removeSite(project: string, name: string) {
  getSite(project, name);
  fs.rmSync(path.join(sitesDir(project), name), { recursive: true, force: true });
}
