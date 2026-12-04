// motioncn.dev's home (worker.ts serves it at / on MOTIONCN_HOST): one prompt that sets Motioncn up in a project, the
// other ways in (MCP, the CLI, shadcn), then every motion component on the Hub playing live, searchable, each with the
// command that adds it. The page is one HTML string with its script inline; the components come from /v1/items and play
// from their /m/ modules with the player and preset the Hub serves, so what it shows is what a project gets.
// Its look is Motioncn's own, plain like shadcn's site, not MOGA's: neutral greys, one weight of border, no colour but
// the components'.

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The ways in, each one line to copy: an agent's prompt first, then MCP, the CLI and shadcn. */
export function installs(origin: string) {
  return [
    {
      id: 'prompt',
      label: 'Prompt',
      hint: 'Paste it to your coding agent (Claude Code, Cursor, Codex…).',
      text: `Set up Motioncn in this project: read ${origin}/llms.txt, connect its MCP server (${origin}/mcp), then find and add the motion components I ask for.`,
    },
    {
      id: 'mcp',
      label: 'MCP',
      hint: 'Streamable HTTP, no account. Tools: search_components, get_component, get_tokens, read_spec.',
      text: `claude mcp add --transport http motioncn ${origin}/mcp`,
    },
    { id: 'cli', label: 'CLI', hint: 'search, show, add, tokens. No install, no account.', text: `npx -y ${origin}/cli.tgz add moga/launch/name-reveal` },
    {
      id: 'shadcn',
      label: 'shadcn',
      hint: 'Every component is a shadcn registry item.',
      text: `npx shadcn@latest add ${origin}/r/moga/launch/name-reveal.json`,
    },
  ];
}

export function motioncnHome(origin: string): string {
  const ways = installs(origin);
  const tabs = ways.map((w, k) => `<button type="button" role="tab" aria-selected="${k === 0}" data-way="${w.id}">${esc(w.label)}</button>`).join('');
  const panes = ways
    .map(
      (w, k) =>
        `<div class="pane" data-pane="${w.id}"${k ? ' hidden' : ''}><div class="cmd${w.id === 'prompt' ? ' prompt' : ''}"><code>${esc(w.text)}</code><button type="button" class="copy" data-copy aria-label="Copy">${COPY}</button></div><p class="hint">${esc(w.hint)}</p></div>`,
    )
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Motioncn: motion components your agent can install</title>
<meta name="description" content="Open-source motion components: animated titles, transitions, charts, callouts and backgrounds. One prompt sets them up; add them with MCP, npx or shadcn. Plain web code that plays in a page, React, Remotion and HyperFrames. Free, no account.">
<link rel="canonical" href="${origin}/">
<meta property="og:title" content="Motioncn">
<meta property="og:description" content="Motion components your agent can install. Free, no account.">
<meta property="og:url" content="${origin}/">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(MARK)}">
<style>${CSS}</style>
</head>
<body>
<header class="top">
  <a class="brand" href="/">${MARK}<span>motioncn</span></a>
  <nav>
    <a href="#components">Components</a>
    <a href="/llms-full.txt">Spec</a>
    <a href="/llms.txt">llms.txt</a>
    <a href="https://trymoga.app/market">MOGA</a>
  </nav>
  <label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" placeholder="Search components…" data-search aria-label="Search components"><kbd>/</kbd></label>
  <button type="button" class="icon" data-theme-toggle aria-label="Light or dark"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg></button>
</header>
<main>
  <section class="hero">
    <a class="pill" href="/llms.txt">MCP, npx and shadcn, one registry →</a>
    <h1>Motion components your agent can install</h1>
    <p class="lead">Animated titles, transitions, charts, callouts and backgrounds as plain web code. Each one draws any frame from its time, so it plays the same in a page, React, Remotion and HyperFrames. Free, no account.</p>
    <div class="install">
      <div class="tabs" role="tablist" aria-label="How to install">${tabs}</div>
      ${panes}
    </div>
  </section>
  <section id="components" class="wall-head">
    <h2>Components</h2>
    <p class="count" data-count></p>
  </section>
  <div class="wall" data-wall aria-live="polite"></div>
  <p class="empty" data-empty hidden>Nothing matches. Try other words, or ask your agent: it can search too.</p>
</main>
<footer>Motioncn is the open side of <a href="https://trymoga.app">MOGA</a>. Components carry their own licences (MIT unless a card says otherwise).</footer>
<template data-card>
  <article class="card">
    <a class="stage" target="_blank" rel="noopener"><img alt="" loading="lazy" decoding="async"></a>
    <div class="meta">
      <div class="names"><h3></h3><p class="pkg"></p></div>
      <button type="button" class="copy small" data-copy-add aria-label="Copy the add command">${COPY}<span>add</span></button>
    </div>
  </article>
</template>
<script type="module">${SCRIPT}</script>
</body>
</html>`;
}

const MARK = `<svg viewBox="0 0 32 32" width="22" height="22" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="32" height="32" rx="8" fill="currentColor"/><path d="M8 21c3-8 5-10 8-10s5 2 8 10" fill="none" stroke="var(--bg, #fff)" stroke-width="3" stroke-linecap="round"/></svg>`;
const COPY = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>`;

const CSS = `
:root{color-scheme:light;--bg:#fff;--fg:#0a0a0a;--muted:#737373;--line:#e5e5e5;--soft:#f5f5f5;--card:#fff;--stage:#fafafa;--radius:16px;
  --sans:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
:root[data-theme=dark]{color-scheme:dark;--bg:#0a0a0a;--fg:#fafafa;--muted:#a3a3a3;--line:#262626;--soft:#171717;--card:#0f0f0f;--stage:#141414}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 var(--sans);-webkit-font-smoothing:antialiased}
a{color:inherit}
svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:24px;padding:12px 32px;background:color-mix(in srgb,var(--bg) 85%,transparent);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:-.02em;text-decoration:none;font-size:17px}
.brand svg{width:22px;height:22px;stroke:none}
.top nav{display:flex;gap:20px;font-size:14px}
.top nav a{text-decoration:none;color:var(--muted)}
.top nav a:hover{color:var(--fg)}
.search{margin-left:auto;display:flex;align-items:center;gap:8px;width:min(280px,40vw);padding:7px 10px;border-radius:10px;background:var(--soft);color:var(--muted)}
.search input{flex:1;min-width:0;border:0;background:none;color:var(--fg);font:inherit;font-size:14px;outline:none}
.search input::-webkit-search-cancel-button{display:none}
kbd{font:12px var(--mono);padding:1px 6px;border:1px solid var(--line);border-radius:6px;background:var(--bg)}
.icon{display:grid;place-items:center;width:36px;height:36px;border:0;border-radius:10px;background:none;color:var(--fg);cursor:pointer}
.icon:hover{background:var(--soft)}
main{max-width:1440px;margin:0 auto;padding:0 32px}
.hero{display:grid;justify-items:center;text-align:center;padding:88px 0 56px}
.pill{font-size:13px;text-decoration:none;padding:4px 12px;border-radius:999px;background:var(--soft)}
h1{margin:20px 0 0;max-width:15ch;font-size:clamp(36px,6vw,64px);line-height:1.02;letter-spacing:-.045em;font-weight:700}
.lead{max-width:62ch;margin:20px 0 0;color:var(--muted);font-size:17px}
.install{width:min(760px,100%);margin-top:36px;text-align:left}
.tabs{display:inline-flex;gap:2px;padding:3px;border-radius:12px;background:var(--soft)}
.tabs button{border:0;padding:6px 14px;border-radius:9px;background:none;color:var(--muted);font:500 14px var(--sans);cursor:pointer}
.tabs button[aria-selected=true]{background:var(--bg);color:var(--fg);box-shadow:0 1px 2px rgb(0 0 0/.08)}
.pane{margin-top:10px}
.cmd{display:flex;align-items:center;gap:12px;padding:14px 12px 14px 18px;border:1px solid var(--line);border-radius:var(--radius);background:var(--card)}
.cmd code{flex:1;min-width:0;overflow-x:auto;white-space:nowrap;font:14px/1.6 var(--mono)}
.cmd.prompt code{white-space:normal;font:15px/1.6 var(--sans)}
.hint{margin:8px 4px 0;color:var(--muted);font-size:13px}
.copy{display:inline-flex;align-items:center;gap:6px;flex:none;height:34px;padding:0 10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--fg);font:500 13px var(--sans);cursor:pointer}
.copy:hover{background:var(--soft)}
.copy.done{border-color:var(--fg)}
.wall-head{display:flex;align-items:baseline;gap:12px;margin:24px 0 16px}
h2{margin:0;font-size:22px;letter-spacing:-.02em}
.count{margin:0;color:var(--muted);font-size:14px}
.wall{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr));align-items:start;gap:20px}
.card{display:grid;border:1px solid var(--line);border-radius:var(--radius);background:var(--card);overflow:hidden}
.stage{position:relative;display:block;aspect-ratio:16/9;overflow:hidden;background:var(--stage)}
.stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transition:opacity .3s}
.stage .live{position:absolute;inset:0;opacity:0;transition:opacity .3s}
.stage.on .live{opacity:1}
.stage.on img{opacity:0}
.meta{display:flex;align-items:center;gap:12px;padding:12px 14px 14px}
.names{flex:1;min-width:0}
h3{margin:0;font-size:15px;font-weight:600;letter-spacing:-.01em}
.pkg{margin:2px 0 0;color:var(--muted);font:12px var(--mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.copy.small{height:30px}
.empty{color:var(--muted);text-align:center;padding:48px 0}
footer{max-width:1440px;margin:64px auto 0;padding:24px 32px 40px;border-top:1px solid var(--line);color:var(--muted);font-size:13px}
@media (max-width:900px){.top nav{display:none}}
@media (max-width:600px){.top{padding:10px 16px;gap:12px}main{padding:0 16px}.hero{padding:56px 0 40px}.search kbd{display:none}}
`;

// the page's script: theme, tabs and copying, then the wall (cards drawn from /v1/items, each playing live while in view)
const SCRIPT = `
const root = document.documentElement;
const saved = localStorage.getItem('motioncn-theme');
const dark = () => root.dataset.theme === 'dark';
root.dataset.theme = saved ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const players = new Set();
document.querySelector('[data-theme-toggle]').addEventListener('click', () => {
  root.dataset.theme = dark() ? 'light' : 'dark';
  localStorage.setItem('motioncn-theme', root.dataset.theme);
  for (const p of players) p.set({ theme: root.dataset.theme });
  for (const c of document.querySelectorAll('.card')) c.paint();
});
const copied = (b, text) => navigator.clipboard.writeText(text).then(() => { b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 1200); });
for (const b of document.querySelectorAll('[data-copy]')) b.addEventListener('click', () => copied(b, b.previousElementSibling.textContent));
for (const t of document.querySelectorAll('[data-way]'))
  t.addEventListener('click', () => {
    for (const o of document.querySelectorAll('[data-way]')) o.setAttribute('aria-selected', String(o === t));
    for (const p of document.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== t.dataset.way;
  });

const wall = document.querySelector('[data-wall]');
const tpl = document.querySelector('[data-card]');
const search = document.querySelector('[data-search]');
addEventListener('keydown', (e) => { if (e.key === '/' && document.activeElement !== search) { e.preventDefault(); search.focus(); } });
const pathOf = (it) => it.install.replace(/^.*\\/r\\//, '').replace(/\\.json$/, '');
const pageOf = (it) => {
  const pkg = it.package.name.replace(/^@/, '');
  return 'https://trymoga.app/en/market/' + (it.package.kind === 'bundle' ? pkg + '/component/' + it.name : pkg);
};
let preset = null;
const presetOnce = () => (preset ??= import('/m/theme.js').then((m) => m.default));
// a card plays while it is on screen, and stops (keeping its frame) when it scrolls away
const seen = new IntersectionObserver((es) => { for (const e of es) e.target.card.visible(e.isIntersecting); }, { rootMargin: '200px' });

function card(it, k) {
  const el = tpl.content.firstElementChild.cloneNode(true);
  el.querySelector('h3').textContent = it.title || it.name;
  el.querySelector('.pkg').textContent = pathOf(it);
  const stage = el.querySelector('.stage');
  stage.href = pageOf(it);
  stage.title = it.description;
  const img = stage.querySelector('img');
  el.paint = () => { img.src = (dark() ? it.previews?.dark : it.previews?.light) ?? it.previews?.light ?? ''; };
  el.paint();
  // a component says how long it wants in its description (a transition: "about 1.2 s", the cut at its middle); it
  // loops at twice that, so the cut lands halfway, and anything else plays 5 s
  const wants = Number(it.description.match(/about ([\\d.]+) ?s\\b/)?.[1]);
  const duration = wants > 0 ? Math.max(2.4, wants * 2) : 5;
  const add = 'npx -y ' + location.origin + '/cli.tgz add ' + pathOf(it);
  const b = el.querySelector('[data-copy-add]');
  b.title = add;
  b.addEventListener('click', () => copied(b, add));
  let player = null, loading = null;
  el.visible = async (on) => {
    if (!on) return player?.pause();
    if (player) return player.play();
    loading ??= (async () => {
      try {
        const [m, p] = await Promise.all([import(it.module), presetOnce()]);
        const host = document.createElement('div');
        host.className = 'live';
        stage.append(host);
        player = m.default.mount(host, { preset: p, theme: root.dataset.theme, duration, fit: true });
        players.add(player);
        await player.ready?.();
        stage.classList.add('on');
        player.play();
      } catch (e) { console.warn('motioncn: could not play', it.name, e); }
    })();
  };
  el.card = el;
  el.dataset.words = [it.name, it.title, it.description, it.package.name, it.package.title].join(' ').toLowerCase();
  seen.observe(el);
  return el;
}

const items = [];
for (let offset = 0; ; offset += 100) {
  const r = await fetch('/v1/items?kind=component&limit=100&offset=' + offset);
  const page = (await r.json()).items ?? [];
  items.push(...page);
  if (page.length < 100) break;
}
const cards = items.map(card);
wall.append(...cards);
const count = document.querySelector('[data-count]');
const filter = () => {
  const words = search.value.toLowerCase().split(/\\s+/).filter(Boolean);
  let n = 0;
  for (const c of cards) {
    const hit = words.every((w) => c.dataset.words.includes(w));
    c.hidden = !hit;
    n += hit;
  }
  count.textContent = n + (n === 1 ? ' component' : ' components');
  document.querySelector('[data-empty]').hidden = n > 0;
};
search.addEventListener('input', filter);
filter();
`;
