// The domains a project lets its `<Html>` pages read files from (moga.json `pageDomains`, the operation page_domains;
// docs/web-page-capture.md): its own list, so what a page reads is written where whoever opens the project can see it.
// The browser version (runtime/page-files.ts) and the desktop's engine (engine/src/outside/domains.rs) hold pages to
// it by the same rules: engine/fixture/outside/domains.json tests both.

/** Whether an address is on the public web, by what it says: https, no user in it, not this machine or a private
 * network. */
export function publicAddress(u: URL): boolean {
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  // an address in numbers: v6 is refused whole, v4 where it is not public (the URL parser has made every form plain)
  if (host.startsWith('[')) return false;
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (v4) {
    const [a, b] = [+v4[1]!, +v4[2]!];
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b < 128) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  return host.includes('.') && !/\.(localhost|local|internal|intranet|lan|home|corp|home\.arpa|test|invalid)$/.test(host);
}

/** The three.js MOGA ships (package.json): a code layer imports "three" and "three/addons/…" with nothing to bring in. */
export const THREE_VERSION = '0.187.0';
/** The addresses MOGA's pages name it by (engine/convert-pages.ts), the same version only: read whatever a project says. */
export const THREE = ['https://cdn.jsdelivr.net/npm/', 'https://unpkg.com/'].map((cdn) => `${cdn}three@${THREE_VERSION}/`);

/** How many domains a project may name: a list a person can read. */
export const MOST_DOMAINS = 50;

/** The domain of an address, as a list holds it: in lower case, without a last dot. */
const domainOf = (u: URL) => u.hostname.toLowerCase().replace(/\.$/, '');

/** A domain as a person writes it (`cdn.example.com`, or a whole https address there), as the list holds it. */
export function pageDomain(text: string): string {
  const said = text.trim();
  let u: URL | undefined;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(said) ? said : `https://${said}`);
  } catch {}
  if (!u || u.port || !publicAddress(u) || !/^[a-z0-9_-]+(\.[a-z0-9_-]+)+\.?$/.test(u.hostname))
    throw new Error(`"${said}" is not a public web domain: write it as cdn.example.com`);
  return domainOf(u);
}

/** The domains a moga.json names, each once and in order. What is no public domain names nothing. */
export function domainsIn(config: unknown): string[] {
  const said = (config as { pageDomains?: unknown } | null | undefined)?.pageDomains;
  if (!Array.isArray(said)) return [];
  const all = said.slice(0, MOST_DOMAINS).flatMap((d) => {
    try {
      return typeof d === 'string' && pageDomain(d) === d ? [d] : [];
    } catch {
      return [];
    }
  });
  return [...new Set(all)].sort();
}

/** Why a page may not read this address, or null when its project lets it. */
export function domainRefused(u: URL, domains: readonly string[]): string | null {
  const domain = domainOf(u);
  if (!publicAddress(u)) return `a page's files come from its project or from a public https address`;
  return domains.includes(domain)
    ? null
    : `this project does not let its pages read from ${domain}. If you trust it, add ${domain} in 工程设置 (Project settings; operation page_domains), or copy the file into the project`;
}

/** The domain an error of a page's says its project does not name (`domainRefused`, or the desktop's engine), if any. */
export const refusedDomain = (error: string): string | undefined => /this project does not let its pages read from ([^\s]+)\. /.exec(error)?.[1];

/** What page_domains answers: the project's domains, and those of them this device has not shown the person yet. */
export type PageDomains = { domains: string[]; unseen: string[] };
