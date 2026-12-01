export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const prog = (t, a, d) => clamp((t - a) / d);
export const out3 = (x) => 1 - Math.pow(1 - x, 3);
export const out5 = (x) => 1 - Math.pow(1 - x, 5);
export const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const back = (x, s = 1.4) => 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2);
export const lerp = (a, b, k) => a + (b - a) * k;
// piecewise-linear keys [[t, v], ...] with smoothing between keys
export function keys(t, ks, ease = inOut) {
  if (t <= ks[0][0]) return ks[0][1];
  for (let i = 1; i < ks.length; i++)
    if (t <= ks[i][0]) {
      const [a, va] = ks[i - 1],
        [b, vb] = ks[i];
      return lerp(va, vb, ease((t - a) / (b - a)));
    }
  return ks[ks.length - 1][1];
}
export const SANS = "Roboto, 'Noto Sans SC', sans-serif";
export const MONO = "'JetBrains Mono', 'Noto Sans SC', monospace";
export function canvas(el, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  el.appendChild(c);
  return c.getContext('2d');
}
export function div(parent, css = '', html = '') {
  const d = document.createElement('div');
  d.style.cssText = 'position:absolute;' + css;
  if (html) d.innerHTML = html;
  parent.appendChild(d);
  return d;
}
export function typed(text, t, a, cps = 14) {
  return Array.from(text)
    .slice(0, Math.max(0, Math.floor((t - a) * cps)))
    .join('');
}
export async function img(src) {
  const i = new Image();
  i.src = src;
  await i.decode();
  return i;
}
export async function fonts() {
  await Promise.all(
    [
      '800 40px Roboto',
      '700 40px Roboto',
      '500 40px Roboto',
      '800 40px "Noto Sans SC"',
      '700 40px "Noto Sans SC"',
      '500 40px "Noto Sans SC"',
      '400 40px "JetBrains Mono"',
    ].map((f) =>
      document.fonts
        .load(
          f,
          '你的AI正在更新请不要关机迎接一个新世界上次聊到哪了对管理不同App会话感厌烦吗隆重介绍一款基于人机交互产品欢迎来世界托布群聊记忆任意模型手机市场万物互联定时任务',
        )
        .catch(() => {}),
    ),
  );
}
// the replica's own media live beside the code (../media/ from /code/)
export const media = (f) => new URL('../media/' + f, import.meta.url).href;
// Anime.js drives the elastic motion: a timeline built paused, positioned in the film's own seconds, and seeked
// to the frame's time in draw (MOGA renders frame by frame, so nothing may play on its own clock).
import { createTimeline, spring, stagger } from 'animejs';
export { spring, stagger };
export function timeline() {
  const tl = createTimeline({ autoplay: false, defaults: { ease: 'out(3)', duration: 400 } });
  const at = (s) => Math.round(s * 1000);
  return {
    tl,
    // add(target, params, startSeconds): params as Anime.js writes them, durations in ms
    add(target, params, s) {
      tl.add(target, params, at(s));
      return this;
    },
    seek(t) {
      tl.seek(Math.max(0, at(t)));
    },
  };
}
