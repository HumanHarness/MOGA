// Controls for a portable HTML deck. The existing MOGA stage draws every frame on the composition's clock.
import { gainAt, type Doc, type Sound, type TokenTree } from '../core/types.ts';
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

type Deck = {
  doc: Doc;
  tokens: TokenTree;
  pages: { from: number; to: number }[];
  theme: 'light' | 'dark';
  media?: Record<string, { mime: string; base64: string }>;
};
const { doc, tokens, pages, theme, media } = JSON.parse(el('deck-data').textContent!) as Deck;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const sources = new Map<string, { data?: ArrayBuffer }>();
const decoded = new Map<string, Promise<AudioBuffer>>();
const voices = new Set<AudioBufferSourceNode>();
let audio: AudioContext | undefined;
let index = 0;
let frame = pages[0]!.from;
let ticket: number | undefined;
let active = false;
let generation = 0;
let queued: number | undefined;
let drawing = false;
const video = Object.values(media ?? {}).some((m) => m.mime.startsWith('video/'));

function bytesOf(base64: string): ArrayBuffer {
  const text = atob(base64);
  const data = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i);
  return data.buffer;
}

function mediaDoc(): Doc {
  const urls = new Map<string, string>();
  for (const [src, { mime, base64 }] of Object.entries(media ?? {})) {
    const data = bytesOf(base64);
    const url = URL.createObjectURL(new Blob(mime.startsWith('video/') ? [data] : [], { type: mime }));
    urls.set(src, url);
    sources.set(url, mime.startsWith('audio/') ? { data } : {});
  }
  // Only source fields equal to an exported media key become local Blob URLs. Other project strings remain data.
  const walk = (value: unknown): any => {
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, key === 'src' && typeof v === 'string' && urls.has(v) ? urls.get(v) : walk(v)]));
    return value;
  };
  return sources.size ? walk(doc) : doc;
}

function controls() {
  prev.disabled = index === 0;
  next.disabled = index === pages.length - 1;
  play.disabled = replay.disabled = false;
  play.textContent = active ? '暂停' : '播放';
  counter.textContent = `${index + 1} / ${pages.length}`;
}

async function draw() {
  if (drawing) return;
  drawing = true;
  try {
    while (queued !== undefined) {
      const n = queued;
      queued = undefined;
      await window.renderFrameIndex(n);
      stage.dataset.frame = String(n);
    }
  } finally {
    drawing = false;
  }
}

function paint(at: number) {
  frame = at;
  if (video) {
    // Video elements seek asynchronously. Coalesce pending frames rather than seeking the same element in parallel.
    queued = at;
    void draw();
  } else {
    stage.dataset.frame = String(at);
    void window.renderFrameIndex(at);
  }
}

function stop() {
  generation++;
  if (ticket !== undefined) cancelAnimationFrame(ticket);
  ticket = undefined;
  active = false;
  for (const v of voices) v.stop();
  voices.clear();
}

function decode(ctx: AudioContext, src: string): Promise<AudioBuffer> {
  if (!decoded.has(src)) {
    const data = sources.get(src)?.data;
    if (!data) return Promise.reject(new Error('音频素材不在离线演示中'));
    decoded.set(src, ctx.decodeAudioData(data.slice(0)));
  }
  return decoded.get(src)!;
}

async function soundClock(sounds: Sound[], from: number, to: number, wanted: number): Promise<() => number> {
  audio ??= new AudioContext();
  const ctx = audio;
  const resuming = ctx.resume();
  const plan = sounds.filter((s) => (s.at ?? 0) < to && (s.at ?? 0) + (s.dur ?? Infinity) > from);
  const [, buffers] = await Promise.all([
    Promise.race([resuming, new Promise<void>((_, reject) => setTimeout(() => reject(new Error('浏览器尚未允许播放音频')), 1200))]),
    Promise.all(plan.map((s) => decode(ctx, s.src))),
  ]);
  if (generation !== wanted) return () => 0;
  const zero = ctx.currentTime + 0.025;
  for (const [k, s] of plan.entries()) {
    const buffer = buffers[k]!;
    const at = s.at ?? 0;
    const start = Math.max(from, at);
    const skip = (s.in ?? 0) + start - at;
    const end = Math.min(to, at + (s.dur ?? Infinity), start + buffer.duration - skip);
    if (end <= start) continue;
    const when = (t: number) => zero + t - from;
    const points = [start, end];
    const fade = (t: number) => Math.min(1, s.fadeIn ? (t - at) / s.fadeIn : 1, s.fadeOut ? (at + (s.dur ?? buffer.duration) - t) / s.fadeOut : 1);
    for (const t of [at + (s.fadeIn ?? 0), at + (s.dur ?? buffer.duration) - (s.fadeOut ?? 0)]) if (t > start && t < end) points.push(t);
    const v = ctx.createBufferSource();
    const fading = ctx.createGain();
    const gain = ctx.createGain();
    v.buffer = buffer;
    v.connect(fading).connect(gain).connect(ctx.destination);
    points.sort((a, b) => a - b);
    fading.gain.setValueAtTime(fade(start), when(start));
    for (const t of points.slice(1)) fading.gain.linearRampToValueAtTime(Math.max(0, fade(t)), when(t));
    gain.gain.setValueAtTime(gainAt(s, start - at), when(start));
    for (const [t, value] of s.gain ?? []) if (at + t > start && at + t < end) gain.gain.linearRampToValueAtTime(value, when(at + t));
    gain.gain.linearRampToValueAtTime(gainAt(s, end - at), when(end));
    const cleanup = () => {
      voices.delete(v);
      v.disconnect();
      fading.disconnect();
      gain.disconnect();
    };
    v.onended = cleanup;
    v.start(when(start), skip, end - start);
    voices.add(v);
  }
  return () => Math.max(0, ctx.currentTime - zero);
}

async function start() {
  stop();
  const wanted = generation;
  const p = pages[index]!;
  const { fps, sounds } = window.MOGA.compiled.meta;
  if (frame >= p.to - 1) paint(p.from);
  const first = frame;
  const from = first / fps;
  const to = p.to / fps;
  active = true;
  controls();
  let elapsed: (() => number) | undefined;
  if (sounds?.some((s) => (s.at ?? 0) < to && (s.at ?? 0) + (s.dur ?? Infinity) > from)) {
    try {
      elapsed = await soundClock(sounds, from, to, wanted);
    } catch (error) {
      if (generation === wanted) status.textContent = '音频无法播放：' + (error instanceof Error ? error.message : String(error));
    }
  }
  if (generation !== wanted) return;
  const t0 = performance.now();
  const step = (now: number) => {
    const n = first + Math.max(0, Math.floor((elapsed ? elapsed() : (now - t0) / 1000) * fps));
    if (Math.min(p.to - 1, n) !== frame) paint(Math.min(p.to - 1, n));
    if (n >= p.to) {
      stop();
      controls();
    } else ticket = requestAnimationFrame(step);
  };
  ticket = requestAnimationFrame(step);
}

function go(wanted: number, gesture = false) {
  if (wanted < 0 || wanted >= pages.length) return;
  stop();
  index = wanted;
  const p = pages[index]!;
  paint(reduced.matches ? p.to - 1 : p.from);
  controls();
  // Keep initial sound behind an actual user gesture; browsers block audible autoplay.
  if (!reduced.matches && (gesture || !window.MOGA.compiled.meta.sounds?.length)) void start();
}

function fit() {
  const { width, height } = window.MOGA.compiled.meta;
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  const k = Math.min(w / width, h / height);
  stage.style.transform = `translate(${(w - width * k) / 2}px,${(h - height * k) / 2}px) scale(${k})`;
}

async function open() {
  stage.addEventListener(
    'error',
    (e) => {
      if (e.target instanceof HTMLVideoElement) status.textContent = '视频无法播放：浏览器不支持素材的编码，或文件已损坏。';
    },
    true,
  );
  const source = mediaDoc();
  await window.MOGA.load({ ...source, meta: { ...source.meta, theme } }, tokens, { at: 0, wait: 2000 });
  new ResizeObserver(fit).observe(viewport);
  fit();
  prev.addEventListener('click', () => go(index - 1, true));
  next.addEventListener('click', () => go(index + 1, true));
  play.addEventListener('click', () => (active ? (stop(), controls()) : void start()));
  replay.addEventListener('click', () => {
    stop();
    paint(pages[index]!.from);
    void start();
  });
  addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    go(index + (e.key === 'ArrowRight' ? 1 : -1), true);
  });
  go(0);
}

void open().catch((error: unknown) => {
  stop();
  status.textContent = '无法打开演示：' + (error instanceof Error ? error.message : String(error));
});
