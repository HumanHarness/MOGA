// The listening page of MOGA's sound-effects library (out/sfx/index.html): every sound grouped by category with its
// words, tags, duration, a waveform drawn from peaks embedded in the page, and a player. Paths are relative, so the page
// works opened from disk; light and dark follow the system.
import { CATEGORIES, type Category, type Words } from './recipe.ts';

export type Sound = {
  name: string;
  category: Category;
  title: Words;
  description: Words;
  tags: string[];
  duration: number;
  credit: { author: 'MOGA'; license: 'CC0-1.0' };
};

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The page; each sound brings its waveform peaks (0..1). */
export function page(sounds: (Sound & { peaks: number[] })[]): string {
  const cats = (Object.keys(CATEGORIES) as Category[]).filter((c) => sounds.some((s) => s.category === c));
  const card = (s: Sound & { peaks: number[] }, i: number): string => {
    const rel = s.name.replace(/^sfx\//, '');
    return `<article class="sound" id="${esc(rel.replace(/\.ogg$/, '').replace('/', '-'))}">
  <header><h3>${esc(s.title.en)} <span class="zh">${esc(s.title.zh)}</span></h3><span class="dur">${s.duration.toFixed(2)} s</span></header>
  <p>${esc(s.description.en)}</p>
  <p class="zh">${esc(s.description.zh)}</p>
  <button class="wave" data-i="${i}" aria-label="Play ${esc(s.title.en)}"><svg viewBox="0 0 ${s.peaks.length * 3} 48" preserveAspectRatio="none" aria-hidden="true"></svg></button>
  <audio preload="none" controls data-i="${i}"><source src="${esc(rel)}" type="audio/ogg; codecs=opus"><source src="${esc(rel.replace(/\.ogg$/, '.wav'))}" type="audio/wav"></audio>
  <footer><code>${esc(s.name)}</code>${s.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</footer>
</article>`;
  };
  let n = 0;
  const sections = cats
    .map((c) => {
      const list = sounds.filter((s) => s.category === c);
      return `<section id="${c}"><h2>${c} <span class="count">${list.length}</span></h2><div class="grid">${list.map((s) => card(s, n++)).join('\n')}</div></section>`;
    })
    .join('\n');
  const ordered = cats.flatMap((c) => sounds.filter((s) => s.category === c));
  const data = JSON.stringify(ordered.map((s) => s.peaks));
  const total = sounds.reduce((t, s) => t + s.duration, 0);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MOGA Sound Effects</title>
<style>
:root { color-scheme: light dark; --bg: #f7f7f5; --card: #ffffff; --ink: #1b1c1e; --muted: #5f6368; --line: #e2e2de; --wave: #c4c7c5; --accent: #0b57d0; --chip: #eef0f3; }
@media (prefers-color-scheme: dark) { :root { --bg: #131314; --card: #1e1f20; --ink: #e3e3e3; --muted: #a8abb0; --line: #333537; --wave: #4a4d50; --accent: #a8c7fa; --chip: #2a2b2d; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif; }
main { max-width: 1180px; margin: 0 auto; padding: 32px 16px 80px; }
h1 { font-size: 28px; margin: 0 0 4px; letter-spacing: -0.01em; }
.lede { color: var(--muted); margin: 0 0 20px; }
nav { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 28px; position: sticky; top: 0; padding: 10px 0; background: var(--bg); z-index: 1; }
nav a { color: var(--ink); text-decoration: none; background: var(--chip); padding: 4px 12px; border-radius: 999px; font-size: 13px; }
nav a:hover { color: var(--accent); }
h2 { text-transform: capitalize; font-size: 20px; margin: 28px 0 12px; }
.count { color: var(--muted); font-weight: 400; font-size: 14px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.sound { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.sound header { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
h3 { margin: 0; font-size: 16px; }
.zh { color: var(--muted); font-weight: 400; }
.sound p { margin: 0; font-size: 14px; }
.sound p.zh { font-size: 13px; }
.dur { color: var(--muted); font-variant-numeric: tabular-nums; font-size: 13px; white-space: nowrap; }
.wave { all: unset; cursor: pointer; display: block; height: 48px; margin: 6px 0 2px; border-radius: 6px; }
.wave:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.wave svg { width: 100%; height: 48px; display: block; }
.wave .base { fill: var(--wave); }
.wave .done { fill: var(--accent); }
audio { width: 100%; height: 36px; }
footer { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin-top: 2px; }
footer code { font-size: 11px; color: var(--muted); margin-right: 6px; overflow-wrap: anywhere; }
.tag { font-size: 11px; background: var(--chip); border-radius: 999px; padding: 1px 8px; color: var(--muted); }
.credit { color: var(--muted); font-size: 13px; margin-top: 40px; }
</style>
</head>
<body>
<main>
<h1>MOGA Sound Effects <span class="zh">MOGA 音效库</span></h1>
<p class="lede">${sounds.length} synthesised sounds for motion design, ${total.toFixed(0)} s in all. Made by MOGA and released under CC0 1.0: use them anywhere, no credit needed.</p>
<nav>${cats.map((c) => `<a href="#${c}">${c}</a>`).join('')}</nav>
${sections}
<p class="credit">Every sound is rendered from a seeded recipe (scripts/sfx/recipes/) by MOGA's own synthesiser. License: CC0-1.0.</p>
</main>
<script>
const PEAKS = ${data};
const NS = 'http://www.w3.org/2000/svg';
const audios = [...document.querySelectorAll('audio')];
document.querySelectorAll('.wave').forEach((btn) => {
  const i = Number(btn.dataset.i), peaks = PEAKS[i], svg = btn.querySelector('svg');
  const clip = document.createElementNS(NS, 'clipPath'); clip.id = 'c' + i;
  const rect = document.createElementNS(NS, 'rect'); rect.setAttribute('height', '48'); rect.setAttribute('width', '0');
  clip.append(rect); svg.append(clip);
  for (const cls of ['base', 'done']) {
    const g = document.createElementNS(NS, 'g'); g.setAttribute('class', cls);
    if (cls === 'done') g.setAttribute('clip-path', 'url(#c' + i + ')');
    peaks.forEach((p, k) => {
      const h = Math.max(1, p * 46), r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', String(k * 3)); r.setAttribute('width', '2'); r.setAttribute('y', String(24 - h / 2)); r.setAttribute('height', String(h)); r.setAttribute('rx', '1');
      g.append(r);
    });
    svg.append(g);
  }
  const audio = audios[i];
  const draw = () => { rect.setAttribute('width', String(audio.duration ? (audio.currentTime / audio.duration) * peaks.length * 3 : 0)); if (!audio.paused) requestAnimationFrame(draw); };
  audio.addEventListener('play', () => { audios.forEach((a) => a !== audio && a.pause()); draw(); });
  audio.addEventListener('ended', () => rect.setAttribute('width', '0'));
  btn.addEventListener('click', () => {
    const go = () => { audio.currentTime = 0; audio.play(); };
    if (audio.readyState >= 1) go(); else { audio.addEventListener('loadedmetadata', go, { once: true }); audio.load(); }
  });
});
</script>
</body>
</html>
`;
}
