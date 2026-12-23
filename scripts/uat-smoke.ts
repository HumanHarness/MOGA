// The UAT smoke check's reads (uat-deploy.ts smoke), apart from the command line so tests run them on a stand-in fetch.

export type Check = (res: Response, text: string) => string | null;

/** Reads `url` until `check` finds nothing wrong, and answers the text; fails with the address and what was wrong last. */
export async function fetchWithRetry(url: string, init: RequestInit | undefined, check: Check, attempts = 6, pause = 2000): Promise<string> {
  let lastErr = '';
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
      const text = await res.text();
      const problem = check(res, text);
      if (!problem) return text;
      lastErr = problem;
    } catch (e) {
      lastErr = (e as Error).message;
    }
    if (i < attempts) await new Promise((r) => setTimeout(r, i * pause));
  }
  throw new Error(`Smoke check failed for ${url}: ${lastErr}`);
}

/** The page's own script, as index.html names it; null when it names none. */
export const bootPath = (html: string): string | null => /<script type="module" src="(\/assets\/boot-[^"]+\.js)"><\/script>/.exec(html)?.[1] ?? null;

/** The chunks a script of /assets/ imports, each once, as paths on the site. */
export function chunkPaths(script: string): string[] {
  // the minifier writes dynamic import() specifiers as `./x.js` template literals, not only as quoted strings
  return [...new Set([...script.matchAll(/["'`]\.\/([^"'`]+\.js)["'`]/g)].map((m) => `/assets/${m[1]!}`))];
}

/** A script served whole: seconds after a deploy, one may not be served everywhere yet. */
const isScript: Check = (res) => {
  if (res.status !== 200) return `expected 200, got ${res.status}`;
  const type = res.headers.get('content-type') ?? '';
  return /javascript/.test(type) ? null : `expected JavaScript, got ${type || 'no content-type'}`;
};

/** Checks that the scripts the page starts with name the UAT Hub. Every one of them has to be served: one that stays
 * unavailable fails with its own address and status, not as a bundle without the Hub. */
export async function checkBundle(webUrl: string, html: string, hubUrl: string, attempts = 6, pause = 2000): Promise<void> {
  const boot = bootPath(html);
  if (!boot) throw new Error(`UAT Web index.html at ${webUrl}/ is missing /assets/boot-*.js`);
  const script = await fetchWithRetry(`${webUrl}${boot}`, undefined, isScript, attempts, pause);
  const chunks = await Promise.all(chunkPaths(script).map((p) => fetchWithRetry(`${webUrl}${p}`, undefined, isScript, attempts, pause)));
  if (![script, ...chunks].some((s) => s.includes(hubUrl)))
    throw new Error(`Served UAT Web bundle at ${webUrl}${boot} and its ${chunks.length} chunks do not contain UAT Hub URL ${hubUrl}`);
}
