import { prog, out3, keys, div, typed, fonts, SANS, MONO, media, timeline, spring, stagger } from './lib.js';
// 0:25.1–0:38 · "欢迎来到 Bot 的世界": the feature bento flies together, then the camera (the MOGA scene camera) visits
// each card while it plays its own little moment; the cards not in focus wash out
const T0 = 25.1;
const CARDS = {
  chat: { x: 100, y: 200, w: 850, h: 552, bg: '#3f78e0', title: '托布 + 群聊', sub: '一句话组队，群里 @ 谁谁就来' },
  mem: { x: 970, y: 200, w: 415, h: 265, bg: '#2a7352', title: '记忆', sub: '是一个 Git 仓库' },
  model: { x: 970, y: 488, w: 415, h: 265, bg: '#d8992b', title: '任意模型', sub: '每个 Bot 单独指定' },
  phone: { x: 1406, y: 203, w: 413, h: 550, bg: '#111214', title: '手机 App', sub: 'iOS · Android' },
  market: { x: 100, y: 775, w: 413, h: 265, bg: '#ffffff', title: 'Bot 市场', sub: '开源社区，人人可贡献', dark: true },
  im: { x: 537, y: 775, w: 846, h: 265, bg: '#ffffff', title: '万物互联', sub: '5 个聊天平台 · Mac / Windows / Linux', dark: true },
  cron: { x: 1405, y: 772, w: 415, h: 265, bg: '#7a55c8', title: '定时任务', sub: '每周五 17:30 发周报' },
};
// which card the camera is on (none before the tour)
const FOCUS = [
  [27.0, 'chat'],
  [28.97, 'mem'],
  [30.93, 'model'],
  [32.97, 'phone'],
  [34.9, 'im'],
  [36.87, 'market'],
];
// the eight platforms: simple-icons marks (CC0, in media/icons) where there is one; Feishu and Windows are drawn
const ICONS = [
  ['#12b7f5', 'qq'],
  ['#07c160', 'wechat'],
  [
    '#3370ff',
    '<path d="M13 15 H27 C30 15 31 17 29 19 L24 23 M21 15 C23 24 27 31 35 34 M33 25 L35 34 L27 33" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>',
  ],
  ['#4a154b', 'slack'],
  ['#5865f2', 'discord'],
  ['#111214', 'apple'],
  [
    '#0078d4',
    '<g fill="#fff"><path d="M12 15.5 L22 14 V23.3 H12 Z"/><path d="M23.6 13.8 L36 12 V23.3 H23.6 Z"/><path d="M12 24.7 H22 V34 L12 32.5 Z"/><path d="M23.6 24.7 H36 V36 L23.6 34.2 Z"/></g>',
  ],
  ['#e95420', 'ubuntu'],
];
function pixelLand(c) {
  const g = c.getContext('2d'),
    W = c.width,
    H = c.height;
  g.fillStyle = '#a9d8ff';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#d4efff';
  for (let y = 0; y < H * 0.5; y += 4) for (let x = ((y / 4) % 2) * 2; x < W; x += 4) if (Math.sin(x * 0.7 + y) > 0.6) g.fillRect(x, y, 2, 2);
  g.fillStyle = '#fff';
  [
    [8, 6, 22],
    [40, 4, 30],
    [74, 9, 18],
    [92, 3, 14],
  ].forEach(([x, y, w]) => {
    g.fillRect(x, y, w, 4);
    g.fillRect(x + 4, y - 3, w - 8, 3);
  });
  g.fillStyle = '#8fc25a';
  for (let x = 0; x < W; x += 2) {
    const y = H * 0.55 + Math.round(Math.sin(x / 9) * 3 + Math.sin(x / 23) * 4);
    g.fillRect(x, y, 2, H - y);
  }
  g.fillStyle = '#6aa83f';
  for (let x = 0; x < W; x += 2) {
    const y = H * 0.72 + Math.round(Math.sin(x / 7 + 2) * 2);
    g.fillRect(x, y, 2, H - y);
  }
  [
    [12, 22],
    [34, 28],
    [62, 20],
    [84, 26],
    [104, 24],
  ].forEach(([x, y]) => {
    g.fillStyle = '#7b4a2a';
    g.fillRect(x + 3, y + 7, 2, 6);
    g.fillStyle = '#f2a6c2';
    g.fillRect(x, y, 8, 7);
    g.fillRect(x + 1, y - 2, 6, 2);
    g.fillStyle = '#fbd0e0';
    g.fillRect(x + 1, y + 1, 3, 2);
  });
}
export default async function setup(el, { w, h }) {
  await fonts();
  const root = div(el, `left:0;top:0;width:${w}px;height:${h}px;font-family:${SANS}`);
  const head = div(root, 'left:100px;top:46px');
  const hS = div(head, `position:relative;font:500 22px ${MONO};color:#3b6fe0;letter-spacing:.12em;height:30px`);
  const hT = div(head, `position:relative;font:800 80px ${SANS};color:#16171a;white-space:nowrap;line-height:1.1`);
  const els = {};
  const SCATTER = {
    chat: [-120, 260, -9],
    mem: [160, 300, 7],
    model: [40, 420, -6],
    phone: [260, 200, 10],
    market: [-200, 340, 8],
    im: [0, 420, -4],
    cron: [220, 380, 9],
  };
  for (const [k, c] of Object.entries(CARDS)) {
    const e = div(
      root,
      `left:${c.x}px;top:${c.y}px;width:${c.w}px;height:${c.h}px;border-radius:30px;background:${c.bg};overflow:hidden;box-shadow:0 24px 50px -28px rgba(0,0,0,.35)`,
    );
    const ink = c.dark ? '#16171a' : '#fff',
      sub = c.dark ? '#3a3b40' : 'rgba(255,255,255,.82)';
    const top = k === 'market' ? 155 : 32;
    div(e, `left:36px;top:${top}px;font:800 46px ${SANS};color:${ink};line-height:1.1;white-space:nowrap`, c.title);
    div(e, `left:36px;top:${top + 58}px;font:700 23px ${SANS};color:${sub};white-space:nowrap`, c.sub);
    const veil = div(e, 'left:0;top:0;right:0;bottom:0;background:#ebe9e6;opacity:0');
    els[k] = { e, veil, c };
  }
  // chat card: the bubbles
  const chat = els.chat.e;
  const bub = (html, right, light) =>
    div(
      chat,
      `${right ? 'right:36px' : 'left:40px'};max-width:628px;padding:16px 22px;border-radius:16px;font:700 31px ${SANS};line-height:1.45;${light ? 'background:rgba(255,255,255,.22);color:#fff' : 'background:#fff;color:#16171a'};opacity:0`,
      html,
    );
  const B = [
    bub('帮我建个技术小队：一个架构师，一个测试工程师', true),
    bub('收到，建好了 ✅ 已拉进 # 技术小队', false, true),
    bub('<span style="color:#3b6fe0">@架构师</span> 出方案，<span style="color:#3b6fe0">@测试工程师</span> 补用例', true),
    bub('方案骨架好了，可测点标了 6 个 ✅', false, true),
  ];
  const BY = [170, 303, 390, 478],
    BAT = [25.75, 25.75, 27.35, 27.85];
  // memory card: a commit line
  const mem = els.mem.e;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', 415);
  svg.setAttribute('height', 265);
  svg.style.cssText = 'position:absolute;left:0;top:0';
  mem.appendChild(svg);
  const dots = [55, 155, 255, 355].map((x, i) => {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', x);
    c.setAttribute('cy', 199);
    c.setAttribute('r', 16);
    c.setAttribute('stroke', '#fff');
    c.setAttribute('stroke-width', 6);
    c.setAttribute('fill', i === 3 ? '#f5c040' : 'none');
    svg.appendChild(c);
    return c;
  });
  const segs = [
    [71, 139],
    [171, 239],
    [271, 339],
  ].map(([a, b]) => {
    const l = document.createElementNS(ns, 'line');
    l.setAttribute('x1', a);
    l.setAttribute('x2', b);
    l.setAttribute('y1', 199);
    l.setAttribute('y2', 199);
    l.setAttribute('stroke', '#fff');
    l.setAttribute('stroke-width', 6);
    svg.appendChild(l);
    return l;
  });
  // model card: the chip, a slot reel
  const chip = div(els.model.e, 'left:40px;top:168px;width:318px;height:58px;border-radius:12px;background:#fff;overflow:hidden');
  const reel = div(chip, 'left:0;top:0;width:318px');
  const names = ['DeepSeek V4.1 Flash', 'Kimi K3', 'GLM 5', 'MiniMax M3', 'Qwen3.8 Max', 'DeepSeek V4.1 Flash'];
  names.forEach((n) => div(reel, `position:relative;height:58px;line-height:58px;text-align:center;font:800 27px ${SANS};color:#16171a;white-space:nowrap`, n));
  // phone card: a small chat screen
  const ph = div(els.phone.e, 'left:110px;top:163px;width:194px;height:362px;border-radius:30px;background:#fff;overflow:hidden;border:4px solid #26272b');
  div(ph, `left:14px;top:10px;font:700 9px ${SANS};color:#111`, '09:41');
  div(
    ph,
    `left:10px;top:28px;right:10px;height:22px;border-radius:11px;background:#f2f2f4;font:600 8px ${SANS};line-height:22px;padding-left:24px;color:#333`,
    '思考中',
  );
  div(ph, `left:0;right:0;top:200px;text-align:center;font:400 6px ${SANS};color:#999`, '这是你们私聊的开始。');
  div(ph, `right:10px;top:236px;padding:5px 8px;border-radius:9px;background:#8a5a3b;color:#fff;font:600 7px ${SANS}`, '技术小队今天进展怎么样?');
  div(
    ph,
    `left:10px;right:24px;top:262px;padding:6px 8px;border-radius:8px;background:#f4f4f6;color:#222;font:500 6.5px/1.5 ${SANS}`,
    '收到。技术小队那个群（架构师、测试工程师）我不是成员，看不到里面的对话，我去直接问架构师今天的进展，回来给你汇总。',
  );
  div(
    ph,
    `left:8px;right:8px;bottom:10px;height:20px;border-radius:10px;background:#f2f2f4;font:500 6px ${SANS};line-height:20px;padding-left:18px;color:#aaa`,
    '+   发消息给 Tobs',
  );
  div(ph, 'right:12px;bottom:13px;width:14px;height:14px;border-radius:7px;background:#111');
  // market card: a pixel landscape
  const lc = document.createElement('canvas');
  lc.width = 120;
  lc.height = 40;
  lc.style.cssText = 'position:absolute;left:0;top:0;width:413px;height:138px;image-rendering:pixelated';
  els.market.e.insertBefore(lc, els.market.e.firstChild);
  pixelLand(lc);
  // im card: the eight app icons
  const marks = await Promise.all(ICONS.map(([, g]) => (g.startsWith('<') ? g : fetch(media(`icons/${g}.svg`)).then((r) => r.text()))));
  const icons = ICONS.map(([bg, g], i) => {
    const tile = div(
      els.im.e,
      `left:${36 + i * 97}px;top:150px;width:80px;height:80px;border-radius:18px;background:${bg};box-shadow:0 6px 12px -6px rgba(0,0,0,.3)`,
    );
    // a simple-icons mark is a 24-unit path, shown white at 44 px; a drawn one is a 48-unit picture
    tile.innerHTML = g.startsWith('<')
      ? `<svg width="80" height="80" viewBox="0 0 48 48">${marks[i]}</svg>`
      : marks[i].replace('<svg ', '<svg width="44" height="44" fill="#fff" style="position:absolute;left:18px;top:18px" ');
    return tile;
  });
  // cron card: the clock
  const clock = div(els.cron.e, `left:22px;top:150px;font:800 112px ${SANS};color:#fff;letter-spacing:.02em`);
  // the motion (Anime.js): cards fly in from a scatter on springs, bubbles rise, a commit lands, the icons wave
  const SC = {};
  const a = timeline();
  Object.keys(els).forEach((k, i) => {
    const [dx, dy, r] = SCATTER[k];
    SC[k] = { x: dx, y: dy, r, s: 0.86, o: 0 };
    a.add(SC[k], { x: 0, y: 0, r: 0, s: 1, ease: spring({ bounce: 0.22, duration: 560 }) }, 25.3 + i * 0.05);
    a.add(SC[k], { o: 1, duration: 260 }, 25.3 + i * 0.05);
  });
  const BB = B.map(() => ({ y: 24, o: 0 }));
  BB.forEach((o, j) => a.add(o, { y: 0, o: 1, ease: spring({ bounce: 0.2, duration: 420 }) }, BAT[j] + (j < 2 ? j * 0.12 : 0)));
  const commit = { line: 0, r: 0 };
  a.add(commit, { line: 1, duration: 250 }, 29.3).add(commit, { r: 16, ease: spring({ bounce: 0.5, duration: 380 }) }, 29.5);
  const wave = icons.map(() => ({ y: 0 }));
  a.add(
    wave,
    {
      y: [
        { to: -18, duration: 170, ease: 'out(2)' },
        { to: 0, ease: spring({ bounce: 0.45, duration: 380 }) },
      ],
      delay: stagger(70),
    },
    35.4,
  );
  return (lt) => {
    const t = lt + T0;
    a.seek(t);
    hS.textContent = typed('WELCOME', t, 25.2, 30);
    hT.textContent = typed('欢迎来到 Bot 的世界', t, 25.3, 26);
    let on = null;
    for (const [ft, k] of FOCUS) if (t >= ft) on = k;
    const tourIn = out3(prog(t, 27.0, 0.3));
    for (const [k, o] of Object.entries(els)) {
      const c = SC[k];
      o.e.style.opacity = c.o;
      o.e.style.transform = `translate(${c.x}px,${c.y}px) rotate(${c.r}deg) scale(${c.s})`;
      // the cards the camera is not on wash out, quickly, as the camera leaves
      o.veil.style.opacity = on && on !== k ? 0.55 * tourIn : 0;
    }
    head.style.opacity = 1 - tourIn;
    B.forEach((b, j) => {
      b.style.opacity = BB[j].o;
      b.style.top = BY[j] + BB[j].y + 'px';
    });
    segs[2].setAttribute('x2', 271 + 68 * commit.line);
    segs[2].style.opacity = commit.line > 0 ? 1 : 0;
    dots[3].setAttribute('r', Math.max(0, commit.r));
    dots[3].style.opacity = commit.r > 0.1 ? 1 : 0;
    const roll = keys(t, [
      [30.95, 0],
      [31.4, 4],
      [31.7, 5],
    ]);
    const blur = t > 30.95 && t < 31.3 ? 3 : 0;
    reel.style.filter = blur ? `blur(${blur}px)` : '';
    reel.style.transform = `translateY(${-roll * 58}px)`;
    icons.forEach((e, j) => {
      e.style.transform = `translateY(${wave[j].y}px)`;
    });
    const mins = 29 + (t > 37.2 ? 1 : 0);
    clock.textContent = `17${Math.floor(t * 2) % 2 ? ':' : ' '}${mins}`.replace(' ', ':');
  };
}
