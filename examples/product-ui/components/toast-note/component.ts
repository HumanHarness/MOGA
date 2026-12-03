// <toast-note>: a notification that drops in on a spring and leaves at the element's end. Three looks: banner (a frosted
// system notification: app icon, title and time, two lines of body), toast (a compact pill) and snackbar (a dark bar with an
// action). Drawn in the scheme's own colours, so it follows light and dark. Size the element to the notification.
import { POP, baseCss, clamp, h, picture, set, type Ctx } from './ui.ts';

type Props = {
  look: 'banner' | 'toast' | 'snackbar';
  title: string;
  body: string;
  app: string;
  time: string;
  icon: string;
  action: string;
  from: 'top' | 'bottom';
  enter: 'drop' | 'pop';
};

const LEAVE = { curve: 'inOutCubic', dur: 0.4 };

export default class Toast extends HTMLElement {
  private p?: {
    card: HTMLElement;
    icon: HTMLElement;
    img: HTMLImageElement;
    letter: HTMLElement;
    app: HTMLElement;
    time: HTMLElement;
    title: HTMLElement;
    body: HTMLElement;
    action: HTMLElement;
  };

  build() {
    const img = document.createElement('img');
    img.alt = '';
    const letter = h('span', 'letter');
    const icon = h('div', 'icon', img, letter);
    const app = h('span', 'app');
    const time = h('span', 'time');
    const title = h('div', 'title');
    const body = h('div', 'body');
    const action = h('div', 'action');
    const card = h('div', 'card', icon, h('div', 'text', h('div', 'head', title, time), app, body), action);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('toast-note') +
          `
        toast-note .card { position: absolute; inset: 0; display: flex; align-items: center; box-sizing: border-box; will-change: transform; font-family: var(--md-sys-typescale-body-large-font, system-ui, sans-serif); }
        toast-note .icon { flex: none; position: relative; overflow: hidden; display: grid; place-items: center; background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); font-weight: 700; }
        toast-note .icon img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
        toast-note .text { flex: 1; min-width: 0; }
        toast-note .head { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5em; }
        toast-note .time { flex: none; color: var(--md-sys-color-on-surface-variant); }
        toast-note .app { display: none; }
        toast-note .title { font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
        toast-note .body { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        toast-note .action { flex: none; font-weight: 600; color: var(--md-sys-color-inverse-primary); }
        toast-note[data-look=banner] .card { background: color-mix(in srgb, var(--md-sys-color-surface-container-lowest) 86%, transparent); backdrop-filter: blur(30px) saturate(1.8); color: var(--md-sys-color-on-surface); }
        toast-note[data-look=banner] .body { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
        toast-note[data-look=banner] .icon { background: linear-gradient(160deg, var(--md-sys-color-primary), var(--md-sys-color-tertiary)); box-shadow: inset 0 0 0 1px rgba(255,255,255,.18); }
        toast-note[data-look=toast] .card { background: var(--md-sys-color-surface-container-highest); color: var(--md-sys-color-on-surface); justify-content: center; }
        toast-note[data-look=toast] .time, toast-note[data-look=toast] .body { display: none; }
        toast-note[data-look=toast] .text { flex: 0 1 auto; }
        toast-note[data-look=snackbar] .card { background: var(--md-sys-color-inverse-surface); color: var(--md-sys-color-inverse-on-surface); }
        toast-note[data-look=snackbar] .icon, toast-note[data-look=snackbar] .head { display: none; }
        toast-note:not([data-look=snackbar]) .action { display: none; }
      `,
      ),
      card,
    );
    this.p = { card, icon, img, letter, app, time, title, body, action };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const q = this.p!;
    const look = p.look || 'banner';
    if (this.dataset.look !== look) this.dataset.look = look;
    const W = ctx.width || 400;
    const H = ctx.height || 90;
    // sizes follow the box, set to read on video: a banner 720 px wide has 24 px small print
    const u = look === 'banner' ? W / 330 : H / (look === 'toast' ? 40 : 34);
    const px = (v: number) => `${(v * u).toFixed(2)}px`;
    const radius = look === 'banner' ? 22 : look === 'toast' ? 999 : 6;
    set(q.card, 'borderRadius', look === 'toast' ? `${(H / 2).toFixed(1)}px` : px(radius));
    set(q.card, 'padding', look === 'banner' ? `${px(12)} ${px(14)}` : look === 'toast' ? `0 ${px(20)} 0 ${px(8)}` : `0 ${px(16)}`);
    set(q.card, 'gap', px(look === 'banner' ? 11 : 10));
    set(
      q.card,
      'boxShadow',
      `0 ${px(1)} ${px(2)} rgba(0,0,0,.06), 0 ${px(p.enter === 'pop' ? 24 : 10)} ${px(p.enter === 'pop' ? 60 : 30)} rgba(0,0,0,${ctx.theme === 'dark' ? 0.5 : p.enter === 'pop' ? 0.26 : 0.16})${look === 'snackbar' ? '' : `, inset 0 0 0 ${px(0.5)} rgba(255,255,255,${ctx.theme === 'dark' ? 0.12 : 0.6}), 0 0 0 ${px(0.5)} var(--md-sys-color-outline-variant)`}`,
    );
    const isz = look === 'banner' ? 38 : 36;
    set(q.icon, 'width', px(isz));
    set(q.icon, 'height', px(isz));
    set(q.icon, 'borderRadius', look === 'banner' ? px(9) : '50%');
    set(q.icon, 'fontSize', px(isz * 0.46));
    const iconIsPicture = /[./]/.test(p.icon || '');
    picture(q.img, iconIsPicture ? p.icon : '', ctx);
    q.letter.textContent = iconIsPicture ? '' : p.icon || (p.app || p.title || '•').trim().charAt(0).toUpperCase();
    q.app.textContent = (p.app || '').toUpperCase();
    q.time.textContent = p.time ?? 'now';
    set(q.time, 'fontSize', px(11.5));
    q.title.textContent = p.title || '';
    q.body.textContent = p.body || '';
    set(q.title, 'fontSize', px(15));
    set(q.body, 'fontSize', px(look === 'banner' ? 14 : 14.5));
    set(q.body, 'lineHeight', '1.28');
    set(q.body, 'marginTop', px(look === 'banner' ? 1 : 0));
    set(q.title, 'lineHeight', '1.3');
    q.action.textContent = p.action || '';
    set(q.action, 'fontSize', px(14.5));
    // in on a spring from its edge; out the same way over the last 0.4 s
    const dir = p.from === 'bottom' ? 1 : -1;
    const k = ctx.ease(POP, t);
    const out = Number.isFinite(ctx.duration) ? clamp(ctx.ease(LEAVE, t - (ctx.duration - 0.4))) : 0;
    // drop: in from the edge, a touch small and soft, landing sharp; pop: grows out of where it sits (out of a
    // phone's screen toward the viewer), with a deeper shadow
    const pop = p.enter === 'pop';
    const travel = H * (pop ? 0.35 : 1.4);
    const y = dir * (travel * (1 - k) + H * 1.4 * out);
    const s = (pop ? 0.7 + 0.3 * k : 0.94 + 0.06 * k) - 0.04 * out;
    const blur = Math.max(0, (1 - clamp(k)) * 10 * u + out * 6 * u);
    set(q.card, 'transform', `translateY(${y.toFixed(2)}px) scale(${s.toFixed(4)})`);
    set(q.card, 'filter', blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : 'none');
    set(q.card, 'opacity', Math.min(clamp(t / 0.18), 1 - out).toFixed(3));
  }
}
