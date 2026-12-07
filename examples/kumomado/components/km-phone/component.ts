// <km-phone>: an iPhone drawn in code (no screenshots), showing one of kumomado's screens as on kumomado.com:
//   vnc     a remote desktop squeezed onto the phone: a tiny pointer, buttons smaller than a fingertip; taps miss (a, b)
//   home    the app's 浏览器 home: every Agent's browser as a card (from a), Claude Code marked 需要你 (b), all signed in (c)
//   login   a sign-in page in a cloud browser, phone-sized: a tap and typing (a), 从密码填充 (b), Face ID fills it (c),
//           交还给 Agent (d)
//   notify  the home screen, and the notification an Agent sends when it needs you (a)
// The phone fills its box (430 × 900 proportions); every time is seconds into the element.
import { BASE, C, MARK, clamp, h, mix, ramp, set, spring, svg, text, typedCount, type Ctx } from './km.ts';
import { GH_MARK, desktop, githubThumb, notionThumb, stripeThumb, xThumb } from './pages.ts';

const img = (src: string, cls: string) => {
  const e = h('img', cls) as HTMLImageElement;
  e.src = src;
  return e as unknown as HTMLElement;
};

type Props = { screen: string; a: number; b: number; c: number; d: number; slide: boolean };

const PW = 430,
  PH = 900;

export default class KmPhone extends HTMLElement {
  private built = '';
  private R: Record<string, HTMLElement> = {};
  private phone?: HTMLElement;

  build(screen: string) {
    this.R = {};
    const r = this.R;
    const screenEl = h('div', `screen ${screen === 'login' ? 'light' : ''}`);
    const status = h('div', 'status', h('span', '', '9:41'), h('span', 'sig', h('i', 'b1'), h('i', 'b2'), h('i', 'b3'), h('i', 'bat')));
    const island = h('div', 'island');
    screenEl.append(status);
    if (screen === 'vnc') this.vnc(screenEl);
    if (screen === 'home' || screen === 'notify') this.home(screenEl);
    if (screen === 'notify') this.notify(screenEl);
    if (screen === 'login') this.login(screenEl);
    screenEl.append(island);
    this.phone = h('div', 'phone', screenEl);
    r.screen = screenEl;
    this.replaceChildren(h('style', '', BASE('km-phone') + CSS), this.phone);
    this.built = screen;
  }

  vnc(s: HTMLElement) {
    const r = this.R;
    s.append(h('div', 'addr dark', h('span', 'lock'), 'vnc://cloud-env:5900'));
    const pointer = svg(
      '<svg viewBox="0 0 12 18"><path d="M1 1 L1 14 L4.5 11 L7 16.5 L9 15.6 L6.6 10.3 L11 10.3 Z" fill="#fff" stroke="#000" stroke-width="1"/></svg>',
      'ptr',
    );
    r.ptr = pointer as unknown as HTMLElement;
    const desk = h('div', 'desk', img(desktop, 'deskimg'), pointer as unknown as HTMLElement);
    s.append(desk);
    for (const k of ['t1', 't2']) {
      r[k] = h('div', 'tap miss');
      s.append(r[k]);
    }
    r.hint = h('div', 'hint', '捏合、缩放、点不中');
    s.append(r.hint);
  }

  home(s: HTMLElement) {
    const r = this.R;
    s.append(h('div', 'top', h('span', 'plus', '+'), h('span', 'avatar')));
    s.append(h('div', 'h1', '浏览器'));
    const grid = h('div', 'grid');
    const cards: [string, string, string][] = [
      ['Claude Code', 'github.com', githubThumb],
      ['Codex', 'stripe.com', stripeThumb],
      ['Muse', 'x.com', xThumb],
      ['云浏览器', 'notion.so', notionThumb],
    ];
    cards.forEach(([name, site, pic], i) => {
      const dot = h('span', 'dot');
      const badge = h('span', 'need', '需要你');
      const card = h('div', 'bcard', h('div', 'thumb', img(pic, 'timg')), h('div', 'nm', dot, name), h('div', 'site', site), badge);
      r['card' + i] = card;
      r['dot' + i] = dot;
      r['need' + i] = badge;
      grid.append(card);
    });
    s.append(grid);
    s.append(h('div', 'ask', h('span', 'askp', '询问云窗…'), h('span', 'askb')));
  }

  notify(s: HTMLElement) {
    const icon = svg(MARK, 'nicon');
    const n = h(
      'div',
      'note',
      icon as unknown as HTMLElement,
      h('div', 'ntext', h('div', 'nt', 'Claude Code 需要你'), h('div', 'nb', '登录 GitHub，然后交还。')),
      h('span', 'now', '现在'),
    );
    this.R.note = n;
    s.append(n);
  }

  login(s: HTMLElement) {
    const r = this.R;
    s.append(h('div', 'addr', h('span', 'lock'), 'github.com/login'));
    r.user = h('span', 'val');
    r.ucaret = h('span', 'fcaret');
    r.pass = h('span', 'val dots');
    r.f1 = h('div', 'field', r.user, r.ucaret);
    r.f2 = h('div', 'field', r.pass);
    r.go = h('div', 'go', '登录');
    s.append(
      h(
        'div',
        'page',
        svg(`<svg viewBox="0 0 24 24"><path d="${GH_MARK}" fill="#1f2328"/></svg>`, 'gh') as unknown as HTMLElement,
        h('div', 'ptitle', '登录 GitHub'),
        h('div', 'lab', '用户名或电子邮件地址'),
        r.f1,
        h('div', 'lab', '密码'),
        r.f2,
        r.go,
      ),
    );
    s.append(h('div', 'tools', h('span', '', '‹'), h('span', 'off', '›'), h('span', '', '⤴'), h('span', '', '⧉'), h('span', '', '⋯')));
    r.tap = h('div', 'tap');
    s.append(r.tap);
    // the password sheet
    r.row1 = h('div', 'srow', h('span', 'sic key', '⚿'), h('div', '', h('div', 'st', 'Apple 密码'), h('div', 'ss', 'iCloud 钥匙串')));
    r.row2 = h('div', 'srow', h('span', 'sic one', '1'), h('div', '', h('div', 'st', '1Password'), h('div', 'ss', '或任何密码管理器')));
    r.sheet = h('div', 'sheet', h('div', 'grab'), h('div', 'shead', '从密码填充'), r.row1, r.row2);
    s.append(r.sheet);
    const face = svg(
      '<svg viewBox="0 0 80 80"><path class="fp" d="M22 6 H12 Q6 6 6 12 V22 M58 6 H68 Q74 6 74 12 V22 M6 58 V68 Q6 74 12 74 H22 M74 58 V68 Q74 74 68 74 H58 M28 28 V34 M52 28 V34 M40 30 V46 Q40 49 36 49 M29 56 Q40 64 51 56" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      'face',
    );
    r.face = h('div', 'facebox', face as unknown as HTMLElement);
    r.fpath = face.querySelector('path') as unknown as HTMLElement;
    s.append(r.face);
    r.back = h('div', 'back', '交还给 Agent');
    s.append(r.back);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.built !== p.screen) this.build(p.screen);
    const r = this.R;
    const k = ctx.width / PW;
    set(this.phone!, 'transform', `scale(${k.toFixed(5)})`);
    if (p.screen === 'vnc') this.drawVnc(t, p);
    if (p.screen === 'home' || p.screen === 'notify') this.drawHome(t, p);
    if (p.screen === 'notify') {
      // slide false: the banner is just there from a (something else brought it in)
      const g = p.slide === false ? (t >= p.a ? 1 : 0) : clamp(spring(t - p.a, 0.8, 0.18), 0, 1.1);
      set(r.note, 'transform', `translateY(${mix(-170, 0, g).toFixed(1)}px)`);
      set(r.note, 'opacity', p.a < 0 ? '0' : p.slide === false ? clamp((t - p.a) / 0.08).toFixed(3) : clamp((t - p.a) / 0.15).toFixed(3));
    }
    if (p.screen === 'login') this.drawLogin(t, p);
  }

  drawVnc(t: number, p: Props) {
    const r = this.R;
    // the pointer wanders toward the tiny button and back
    const px = 214 + Math.sin(t * 1.3) * 22,
      py = 352 + Math.cos(t * 1.1) * 14;
    set(r.ptr, 'transform', `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`);
    [
      [r.t1, p.a, 236, 482],
      [r.t2, p.b, 186, 452],
    ].forEach(([el, at, x, y]) => {
      const e = el as HTMLElement,
        a = at as number;
      const k = clamp((t - a) / 0.55);
      const on = t >= a && k < 1;
      set(e, 'opacity', on ? (k < 0.2 ? k / 0.2 : 1 - (k - 0.2) / 0.8).toFixed(3) : '0');
      set(e, 'transform', `translate(${(x as number) - 34}px, ${(y as number) - 34}px) scale(${mix(0.6, 1.25, ramp(t, a, 0.5)).toFixed(3)})`);
    });
    const hk = ramp(t, p.b + 0.4, 0.5);
    set(r.hint, 'opacity', hk.toFixed(3));
    set(r.hint, 'transform', `translateY(${((1 - hk) * 14).toFixed(1)}px)`);
  }

  drawHome(t: number, p: Props) {
    const r = this.R;
    for (let i = 0; i < 4; i++) {
      const a = p.a + i * 0.09;
      const g = clamp(spring(t - a, 0.6, 0.15), 0, 1.1);
      set(r['card' + i], 'transform', `translateY(${((1 - g) * 40).toFixed(1)}px) scale(${mix(0.92, 1, g).toFixed(4)})`);
      set(r['card' + i], 'opacity', clamp((t - a) / 0.2).toFixed(3));
      const need = i === 0 && p.b >= 0 && t >= p.b && !(p.c >= 0 && t >= p.c);
      const nk = need ? clamp(spring(t - p.b, 0.5, 0.3), 0, 1.15) : 0;
      set(r['need' + i], 'transform', `scale(${nk.toFixed(3)})`);
      set(r['card' + i], 'box-shadow', need ? `0 0 0 3px ${C.orange}` : '0 0 0 1px rgba(255,255,255,.06)');
      const signed = p.c >= 0 && t >= p.c + i * 0.15;
      set(r['dot' + i], 'background', signed ? C.green : C.dim);
      set(r['dot' + i], 'box-shadow', signed ? `0 0 ${(8 + 6 * Math.max(0, 1 - (t - p.c - i * 0.15) / 0.5)).toFixed(1)}px ${C.green}` : 'none');
    }
  }

  drawLogin(t: number, p: Props) {
    const r = this.R;
    // a: tap the username field, then type into it
    const email = 'me@example.com';
    const n = typedCount(t, p.a + 0.35, 16, email.length);
    text(r.user, email.slice(0, n));
    const focus1 = t >= p.a && t < p.b;
    set(r.f1, 'box-shadow', focus1 ? `0 0 0 3px rgba(10,132,255,.35)` : 'none');
    set(r.f1, 'border-color', focus1 ? C.blue : C.paperLine);
    set(r.ucaret, 'opacity', focus1 && Math.floor((t - p.a) / 0.53) % 2 === 0 ? 1 : 0);
    // the tap mark on whichever field was touched last
    const taps: [number, number, number][] = [
      [p.a, 215, 335],
      [p.b, 215, 425],
      [p.d, 215, 500],
    ];
    let tapShown = false;
    for (const [at, x, y] of taps) {
      if (at < 0 || t < at || t > at + 0.6) continue;
      const k = (t - at) / 0.6;
      set(r.tap, 'opacity', (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85).toFixed(3));
      set(r.tap, 'transform', `translate(${x - 30}px, ${y - 30}px) scale(${mix(0.7, 1.15, Math.min(1, k * 2)).toFixed(3)})`);
      tapShown = true;
    }
    if (!tapShown) set(r.tap, 'opacity', 0);
    // b: the sheet rises; c: Apple 密码 is picked, Face ID, the password is filled and the sheet goes
    const up = p.b >= 0 ? clamp(spring(t - p.b - 0.1, 0.7, 0.1), 0, 1.05) : 0;
    const down = p.c >= 0 ? ramp(t, p.c + 1.2, 0.45) : 0;
    set(r.sheet, 'transform', `translateY(${mix(420, 0, up * (1 - down)).toFixed(1)}px)`);
    set(r.row1, 'background', p.c >= 0 && t >= p.c ? 'rgba(10,132,255,.14)' : 'transparent');
    const fk = p.c >= 0 ? clamp((t - p.c - 0.15) / 0.2) * (1 - ramp(t, p.c + 1.05, 0.2)) : 0;
    set(r.face, 'opacity', fk.toFixed(3));
    set(r.face, 'transform', `scale(${mix(0.85, 1, ramp(t, p.c + 0.15, 0.35)).toFixed(3)})`);
    set(r.fpath, 'stroke-dasharray', '400');
    set(r.fpath, 'stroke-dashoffset', (400 * (1 - ramp(t, p.c + 0.2, 0.6))).toFixed(1));
    const filled = p.c >= 0 && t >= p.c + 1.1;
    text(r.pass, filled ? '••••••••••••' : '');
    set(r.f2, 'box-shadow', t >= p.b && !filled ? `0 0 0 3px rgba(10,132,255,.35)` : 'none');
    set(r.f2, 'border-color', t >= p.b && !filled ? C.blue : C.paperLine);
    // d: 登录 is pressed and 交还给 Agent comes up
    const press = p.d >= 0 && t >= p.d ? Math.max(0, 1 - Math.abs(t - p.d - 0.08) / 0.1) : 0;
    set(r.go, 'transform', `scale(${(1 - press * 0.05).toFixed(3)})`);
    const bk = p.d >= 0 ? clamp(spring(t - p.d - 0.35, 0.6, 0.2), 0, 1.1) : 0;
    set(r.back, 'transform', `translateY(${((1 - bk) * 120).toFixed(1)}px)`);
    set(r.back, 'opacity', p.d >= 0 ? clamp((t - p.d - 0.35) / 0.15).toFixed(3) : '0');
  }
}

const CSS = `
  km-phone .phone { position: absolute; left: 0; top: 0; width: ${PW}px; height: ${PH}px; transform-origin: 0 0; border-radius: 68px;
    background: linear-gradient(145deg, #3a3a42, #121216 40%, #2a2a30); padding: 12px;
    box-shadow: 0 0 0 1.5px #4a4a52, 0 60px 120px -30px rgba(0,0,0,.9), 0 0 120px -10px rgba(109,71,254,.35); }
  km-phone .screen { position: relative; width: 100%; height: 100%; border-radius: 56px; overflow: hidden; background: #0b0b0f; color: ${C.ink}; }
  km-phone .screen.light { background: #fff; color: ${C.paperInk}; }
  km-phone .island { position: absolute; left: 50%; top: 11px; width: 118px; height: 34px; margin-left: -59px; border-radius: 20px; background: #000; }
  km-phone .status { display: flex; justify-content: space-between; padding: 17px 34px 0 40px; height: 54px; font-size: 21px; font-weight: 600; }
  km-phone .sig { display: flex; align-items: flex-end; gap: 3px; padding-top: 4px; height: 16px; }
  km-phone .sig i { display: block; width: 4px; border-radius: 1px; background: currentColor; }
  km-phone .b1 { height: 6px; } km-phone .b2 { height: 9px; } km-phone .b3 { height: 12px; }
  km-phone .sig .bat { width: 24px; height: 12px; border-radius: 3.5px; margin-left: 5px; }
  km-phone .addr { margin: 4px 14px 0; height: 40px; border-radius: 12px; background: #f2f2f7; color: #3a3a3c; display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 21px; font-weight: 500; }
  km-phone .addr.dark { background: #1c1c22; color: ${C.mute}; }
  km-phone .lock { width: 11px; height: 9px; border-radius: 2px; background: currentColor; position: relative; top: 2px; }
  km-phone .lock::before { content: ''; position: absolute; left: 2px; top: -6px; width: 7px; height: 8px; border: 2px solid currentColor; border-bottom: 0; border-radius: 5px 5px 0 0; box-sizing: border-box; }
  /* vnc */
  km-phone .desk { position: absolute; left: 0; right: 0; top: 104px; bottom: 0; background: #101014; overflow: hidden; }
  km-phone .deskimg { position: absolute; left: 0; top: 236px; width: 406px; height: 254px; display: block; }
  km-phone .menubar { height: 9px; background: rgba(255,255,255,.75); }
  km-phone .win { position: absolute; background: #fff; border-radius: 5px; box-shadow: 0 6px 16px rgba(0,0,0,.4); padding: 4px 6px; }
  km-phone .w1 { left: 70px; top: 170px; width: 230px; height: 150px; }
  km-phone .w2 { left: 30px; top: 40px; width: 180px; height: 110px; opacity: .9; }
  km-phone .wbar { height: 7px; background: #e5e5ea; border-radius: 2px; margin-bottom: 8px; }
  km-phone .wl { height: 5px; background: #d1d1d6; border-radius: 2px; margin: 6px 0; width: 80%; }
  km-phone .wl.s { width: 50%; }
  km-phone .wbtn { width: 34px; height: 9px; border-radius: 2px; background: #2ea043; margin-top: 10px; }
  km-phone .dock { position: absolute; left: 110px; right: 110px; bottom: 16px; height: 22px; border-radius: 7px; background: rgba(255,255,255,.3); }
  km-phone .ptr { position: absolute; left: 0; top: 0; width: 9px; height: 13px; }
  km-phone .tap { position: absolute; left: 0; top: 0; width: 60px; height: 60px; border-radius: 50%; background: rgba(255,255,255,.35); box-shadow: 0 0 0 2px rgba(255,255,255,.6); opacity: 0; }
  km-phone .tap.miss { width: 68px; height: 68px; background: rgba(255,69,58,.25); box-shadow: 0 0 0 3px ${C.red}; }
  km-phone .hint { position: absolute; left: 0; right: 0; bottom: 70px; text-align: center; font-size: 22px; font-weight: 600; color: #fff; text-shadow: 0 2px 10px rgba(0,0,0,.6); }
  /* home */
  km-phone .top { display: flex; justify-content: space-between; align-items: center; padding: 6px 24px 0; }
  km-phone .plus { color: ${C.purple2}; font-size: 30px; font-weight: 300; }
  km-phone .avatar { width: 32px; height: 32px; border-radius: 50%; background: linear-gradient(135deg, #ff9f6b, #ff5e7a); }
  km-phone .h1 { text-align: center; font-size: 30px; font-weight: 700; margin: 4px 0 16px; }
  km-phone .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; padding: 0 18px; }
  km-phone .bcard { position: relative; border-radius: 18px; background: ${C.card}; overflow: visible; padding-bottom: 12px; }
  km-phone .thumb { height: 158px; border-radius: 16px 16px 6px 6px; background: #fff; overflow: hidden; }
  km-phone .timg { width: 100%; height: 100%; object-fit: cover; object-position: top left; display: block; }
  km-phone .thumb i { display: block; border-radius: 4px; }
  km-phone .tb { height: 34px; border-radius: 8px !important; margin-bottom: 12px; }
  km-phone .p1 .tb { background: #24292f; } km-phone .p2 .tb { background: linear-gradient(90deg, #ffb36b, #ff8a5c); }
  km-phone .p3 .tb { background: linear-gradient(90deg, #7cc4ff, #3a8bff); } km-phone .p4 .tb { background: linear-gradient(90deg, #b9a6ff, #7c5bff); }
  km-phone .tl { height: 9px; background: #e5e5ea; margin: 8px 0; width: 85%; }
  km-phone .tl.s { width: 55%; }
  km-phone .tbtn { height: 18px; background: #2ea043; margin-top: 14px; width: 100%; }
  km-phone .p2 .tbtn, km-phone .p3 .tbtn, km-phone .p4 .tbtn { background: #e5e5ea; }
  km-phone .nm { display: flex; align-items: center; justify-content: center; gap: 6px; margin-top: 10px; font-size: 21px; font-weight: 700; }
  km-phone .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
  km-phone .site { text-align: center; font-size: 21px; color: ${C.mute}; margin-top: 2px; }
  km-phone .need { position: absolute; left: 10px; top: 10px; padding: 3px 10px; border-radius: 999px; background: ${C.orange}; color: #1d1d1f; font-size: 21px; font-weight: 800; transform-origin: 0 50%; }
  km-phone .ask { position: absolute; left: 18px; right: 18px; bottom: 26px; height: 54px; border-radius: 27px; background: ${C.card}; display: flex; align-items: center; justify-content: space-between; padding: 0 8px 0 22px; box-shadow: 0 0 0 1px rgba(255,255,255,.07); }
  km-phone .askp { color: ${C.mute}; font-size: 21px; }
  km-phone .askb { width: 38px; height: 38px; border-radius: 50%; background: ${C.purple}; }
  km-phone .note { position: absolute; left: 12px; right: 12px; top: 54px; display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-radius: 26px;
    background: rgba(44,44,52,.92); box-shadow: 0 20px 50px -10px rgba(0,0,0,.7), 0 0 0 1px rgba(255,255,255,.08); }
  km-phone .nicon { width: 44px; height: 44px; flex: none; }
  km-phone .ntext { flex: 1; }
  km-phone .nt { font-size: 21px; font-weight: 700; }
  km-phone .nb { font-size: 21px; color: #c7c7cc; margin-top: 2px; }
  km-phone .now { align-self: flex-start; font-size: 21px; color: ${C.mute}; }
  /* login */
  km-phone .page { padding: 26px 30px 0; }
  km-phone .gh { display: block; width: 56px; height: 56px; margin: 0 auto 12px; }
  km-phone .ptitle { text-align: center; font-size: 24px; font-weight: 600; margin-bottom: 24px; }
  km-phone .lab { font-size: 21px; font-weight: 600; margin: 10px 0 7px; }
  km-phone .field { height: 44px; border-radius: 8px; border: 1.5px solid ${C.paperLine}; display: flex; align-items: center; padding: 0 12px; font-size: 21px; }
  km-phone .dots { letter-spacing: 2px; font-size: 21px; }
  km-phone .fcaret { width: 2px; height: 22px; background: ${C.blue}; margin-left: 1px; }
  km-phone .go { height: 46px; border-radius: 8px; background: #1f883d; color: #fff; font-size: 21px; font-weight: 700; display: flex; align-items: center; justify-content: center; margin-top: 22px; }
  km-phone .tools { position: absolute; left: 0; right: 0; bottom: 0; height: 84px; display: flex; justify-content: space-around; padding: 14px 20px 0; background: #f9f9f9; border-top: 1px solid #e5e5ea; color: ${C.blue}; font-size: 24px; }
  km-phone .tools .off { color: #c7c7cc; }
  km-phone .sheet { position: absolute; left: 8px; right: 8px; bottom: 8px; border-radius: 42px; background: #f2f2f7; padding: 10px 16px 26px; box-shadow: 0 -10px 40px rgba(0,0,0,.25); }
  km-phone .grab { width: 40px; height: 5px; border-radius: 3px; background: #c7c7cc; margin: 0 auto 14px; }
  km-phone .shead { text-align: center; font-size: 21px; font-weight: 700; margin-bottom: 14px; }
  km-phone .srow { display: flex; align-items: center; gap: 14px; padding: 13px 14px; border-radius: 16px; background: #fff; margin-top: 10px; }
  km-phone .sic { width: 40px; height: 40px; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 21px; font-weight: 800; color: #fff; }
  km-phone .key { background: linear-gradient(135deg, #8e8e93, #48484a); }
  km-phone .one { background: #0a6cff; }
  km-phone .st { font-size: 21px; font-weight: 700; }
  km-phone .ss { font-size: 21px; color: ${C.paperMute}; }
  km-phone .facebox { position: absolute; left: 50%; top: 42%; width: 150px; height: 150px; margin: -75px 0 0 -75px; border-radius: 34px; background: rgba(30,30,34,.88); display: flex; align-items: center; justify-content: center; opacity: 0; }
  km-phone .face { width: 84px; height: 84px; }
  km-phone .back { position: absolute; left: 40px; right: 40px; bottom: 104px; height: 56px; border-radius: 28px; background: ${C.purple}; color: #fff; font-size: 21px; font-weight: 700; display: flex; align-items: center; justify-content: center; box-shadow: 0 16px 40px -10px rgba(109,71,254,.8); opacity: 0; }
`;
