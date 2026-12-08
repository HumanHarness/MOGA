// Controls for a portable HTML deck. The existing MOGA stage draws every frame on the composition's clock.
import type { Doc, TokenTree } from '../core/types.ts';
import './protocol.ts';

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const viewport = el('deck-window');
const stage = el('stage');
const prev = el<HTMLButtonElement>('deck-prev');
const next = el<HTMLButtonElement>('deck-next');
const play = el<HTMLButtonElement>('deck-play');
const replay = el<HTMLButtonElement>('deck-replay');
const counter = el('deck-page');
const status = el('deck-status');

type Deck = { doc: Doc; tokens: TokenTree; pages: { from: number; to: number }[]; theme: 'light' | 'dark' };
const { doc, tokens, pages, theme } = JSON.parse(el('deck-data').textContent!) as Deck;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let index = 0;
let frame = pages[0]!.from;
let ticket: number | undefined;
let active = false;

function controls() {
  prev.disabled = index === 0;
  next.disabled = index === pages.length - 1;
  play.disabled = replay.disabled = false;
  play.textContent = active ? '暂停' : '播放';
  counter.textContent = `${index + 1} / ${pages.length}`;
}

function paint(at: number) {
  frame = at;
  stage.dataset.frame = String(frame);
  void window.renderFrameIndex(frame);
}

function stop() {
  if (ticket !== undefined) cancelAnimationFrame(ticket);
  ticket = undefined;
  active = false;
}

function start() {
  stop();
  const p = pages[index]!;
  const fps = window.MOGA.compiled.meta.fps;
  if (frame >= p.to - 1) paint(p.from);
  const first = frame;
  const t0 = performance.now();
  active = true;
  controls();
  const step = (now: number) => {
    const n = Math.min(p.to - 1, first + Math.max(0, Math.floor(((now - t0) * fps) / 1000)));
    if (n !== frame) paint(n);
    if (n === p.to - 1) {
      stop();
      controls();
    } else ticket = requestAnimationFrame(step);
  };
  ticket = requestAnimationFrame(step);
}

function go(wanted: number) {
  if (wanted < 0 || wanted >= pages.length) return;
  stop();
  index = wanted;
  const p = pages[index]!;
  paint(reduced.matches ? p.to - 1 : p.from);
  controls();
  if (!reduced.matches) start();
}

function fit() {
  const { width, height } = window.MOGA.compiled.meta;
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  const k = Math.min(w / width, h / height);
  stage.style.transform = `translate(${(w - width * k) / 2}px,${(h - height * k) / 2}px) scale(${k})`;
}

async function open() {
  await window.MOGA.load({ ...doc, meta: { ...doc.meta, theme } }, tokens, { at: 0 });
  new ResizeObserver(fit).observe(viewport);
  fit();
  prev.addEventListener('click', () => go(index - 1));
  next.addEventListener('click', () => go(index + 1));
  play.addEventListener('click', () => (active ? (stop(), controls()) : start()));
  replay.addEventListener('click', () => {
    stop();
    paint(pages[index]!.from);
    start();
  });
  addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    go(index + (e.key === 'ArrowRight' ? 1 : -1));
  });
  go(0);
}

void open().catch((error: unknown) => {
  stop();
  status.textContent = '无法打开演示：' + (error instanceof Error ? error.message : String(error));
});
