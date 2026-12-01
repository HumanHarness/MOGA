import { clamp, prog, out3, keys, div, timeline, spring, typed, fonts, SANS, MONO } from './lib.js';
// 0:11.8–0:17.3 · three agent apps side by side, each one in turn widened like a carousel, sessions piling up;
// then the question they add up to
const T0 = 11.8;
const LIST = {
  Codex: [
    '定价页改版',
    '方案（改版）',
    '周会纪要',
    '新聊天 (3)',
    '帮我看看这个 bug',
    '方案 v2',
    '数据日报 SQL',
    '小红书文案',
    '新聊天 (2)',
    '新聊天了',
    '方案',
    '新聊天',
    '方案 v4 最终版',
    '新聊天 (5)',
    '翻译一下这段',
    '方案 final',
  ],
  Claude: [
    '接口限流 500',
    '方案 v3',
    '翻译一下这段',
    '新聊天 (4)',
    'PR review',
    '继续上次的',
    '定价页改版',
    '方案（改版）',
    '周会纪要',
    '新聊天 (3)',
    '帮我看看这个 bug',
    '数据日报 SQL',
    '小红书文案',
    '新聊天 (2)',
    '方案',
    '新聊天了',
  ],
  DSH: [
    '方案 v4 最终版',
    '新聊天 (5)',
    '周报 again',
    '刚才那个问题',
    '竞品分析调研',
    '接口限流 500',
    '方案 v2',
    '新聊天 (4)',
    'PR review',
    '翻译一下这段',
    '继续上次的',
    '定价页改版',
    '方案（改版）',
    '周会纪要',
    '帮我看看这个 bug',
    '数据日报 SQL',
  ],
};
const APPS = [
  {
    key: 'Codex',
    label: 'Codex',
    head: 'What should we build next?',
    hint: 'Describe a task',
    send: '#111',
    bg: '#fff',
    side: '#f6f6f5',
    from: 3,
    to: 42,
    serif: false,
    newt: '+ New task',
  },
  {
    key: 'Claude',
    label: 'Claude',
    head: 'Good evening',
    hint: 'How can I help you today?',
    send: '#d97757',
    bg: '#faf9f5',
    side: '#f3f1ea',
    from: 5,
    to: 67,
    serif: true,
    newt: '+ New chat',
  },
  {
    key: 'DSH',
    label: 'DeepSeek Harness',
    head: '探索未至之境',
    hint: '给 DeepSeek 发送消息…',
    send: '#4d6bfe',
    bg: '#fff',
    side: '#f7f8fa',
    from: 8,
    to: 118,
    serif: false,
    newt: '+ 新会话',
  },
];
export default async function setup(el, { w, h }) {
  await fonts();
  el.style.fontFamily = SANS;
  const root = div(el, `left:0;top:0;width:${w}px;height:${h}px;background:#ebe9e6;overflow:hidden`);
  const cap = div(root, 'left:100px;top:52px');
  div(cap, `position:relative;font:500 22px ${MONO};color:#3b6fe0;letter-spacing:.08em`, 'SESSION OVERLOAD');
  const capT = div(cap, `position:relative;margin-top:6px;font:800 56px ${SANS};color:#16171a;white-space:nowrap`);
  const wins = APPS.map((a) => {
    const win = div(
      root,
      `top:208px;height:760px;border-radius:18px;overflow:hidden;background:${a.bg};box-shadow:0 30px 60px -30px rgba(0,0,0,.25),0 0 0 1px rgba(0,0,0,.06)`,
    );
    const inner = div(win, 'left:0;top:0;width:1104px;height:760px');
    div(
      inner,
      'left:18px;top:16px;display:flex;gap:8px',
      '<i style="width:12px;height:12px;border-radius:6px;background:#ddd;display:block"></i><i style="width:12px;height:12px;border-radius:6px;background:#ddd;display:block"></i><i style="width:12px;height:12px;border-radius:6px;background:#ddd;display:block"></i>',
    );
    const side = div(inner, `left:0;top:44px;width:250px;height:716px;background:${a.side};border-right:1px solid #ececec`);
    div(
      side,
      `left:20px;top:8px;font:700 19px ${SANS};color:#222`,
      a.key === 'DSH'
        ? 'deepseek <span style="font:500 11px sans-serif;background:#4d6bfe;color:#fff;border-radius:4px;padding:1px 5px">Harness</span>'
        : a.label,
    );
    div(
      side,
      `left:20px;top:44px;width:210px;height:36px;border-radius:8px;background:#fff;border:1px solid #e4e4e4;font:500 15px ${SANS};color:#333;display:flex;align-items:center;justify-content:center`,
      a.newt,
    );
    div(side, `left:20px;top:98px;font:500 13px ${SANS};color:#999`, 'Today');
    LIST[a.key].forEach((s, i) =>
      div(
        side,
        `left:20px;top:${122 + i * 33}px;width:210px;height:28px;border-radius:6px;font:400 16px ${SANS};color:#333;line-height:28px;padding-left:8px;${i === 0 ? 'background:#e9e9e7' : ''}`,
        s,
      ),
    );
    const pill = div(
      side,
      `left:20px;bottom:18px;height:38px;padding:0 16px;border-radius:19px;background:#111;color:#fff;font:700 18px ${SANS};line-height:38px`,
    );
    div(
      inner,
      `left:250px;width:854px;top:300px;text-align:center;font:${a.serif ? "400 34px Georgia, 'Noto Serif', serif" : '700 30px ' + SANS};color:#222`,
      a.head,
    );
    const box = div(
      inner,
      `left:300px;top:380px;width:754px;height:110px;border-radius:16px;border:1px solid #e2e2e2;background:#fff;box-shadow:0 4px 14px rgba(0,0,0,.04)`,
    );
    div(box, `left:18px;top:16px;font:400 17px ${SANS};color:#aaa`, a.hint);
    div(box, `right:14px;bottom:14px;width:34px;height:34px;border-radius:9px;background:${a.send}`);
    const label = div(root, `top:980px;font:500 24px ${SANS};color:#888`, a.label);
    return { win, pill, label, a };
  });
  const q = div(root, `left:0;top:1310px;width:${w}px;text-align:center`);
  const q1 = div(q, `position:relative;font:700 88px ${SANS};color:#55565b;height:112px;line-height:112px`);
  const q2 = div(q, `position:relative;font:800 108px ${SANS};color:#16171a;height:140px;line-height:140px;margin-top:0`);
  const q3 = div(q, `position:relative;font:500 34px ${MONO};color:#3b6fe0;margin-top:44px;letter-spacing:.02em`);
  // the windows spring up from below, one after another (Anime.js)
  const up = APPS.map(() => ({ y: 500, o: 0 }));
  const mo = timeline();
  up.forEach((u, i) => mo.add(u, { y: 0, ease: spring({ bounce: 0.18, duration: 520 }) }, 11.93 + i * 0.08).add(u, { o: 1, duration: 200 }, 11.93 + i * 0.08));
  return (lt) => {
    const t = lt + T0;
    mo.seek(t);
    capT.textContent = typed('上次聊到哪了?', t, 12.0, 16);
    const capA = 1;
    cap.style.opacity = capA;
    // widths 4:1:1 → 1:4:1 → 1:1:4, a carousel
    const unit = (1720 - 64) / 6;
    const focus = keys(
      t,
      [
        [12.95, 0],
        [13.27, 1],
        [13.95, 1],
        [14.27, 2],
      ],
      (x) => 1 - Math.pow(1 - x, 3),
    );
    const ws = [0, 1, 2].map((i) => unit * (1 + 3 * Math.max(0, 1 - Math.abs(focus - i))));
    let x = 100;
    const scroll = keys(
      t,
      [
        [14.92, 0],
        [15.2, 790],
        [15.5, 960],
        [15.8, 990],
      ],
      (x) => x * (2 - x),
    );
    root.style.transform = `translateY(${-scroll}px)`;
    root.style.height = h + 1400 + 'px';
    wins.forEach((o, i) => {
      const r = up[i].o;
      o.win.style.left = x + 'px';
      o.win.style.width = ws[i] + 'px';
      o.win.style.transform = `translateY(${up[i].y}px)`;
      o.win.style.opacity = r;
      o.label.style.left = x + 'px';
      o.label.style.transform = o.win.style.transform;
      o.label.style.opacity = r;
      const on = Math.max(0, 1 - Math.abs(focus - i));
      o.label.style.color = on > 0.5 ? '#16171a' : '#999';
      o.label.style.fontWeight = on > 0.5 ? '700' : '500';
      const n = Math.round(o.a.from + (o.a.to - o.a.from) * out3(prog(t, 11.95 + i * 0.1, 1.15)));
      o.pill.textContent = `${n} 个会话`;
      x += ws[i] + 32;
    });
    // the question, typed line by line
    const l1 = '对管理不同 App 的',
      l2 = 'Session 会话感到厌烦了吗?';
    const soft = (el, text, a, cps) => {
      // typed with the last few characters still fading in
      const n = (t - a) * cps,
        cs = Array.from(text);
      el.innerHTML = cs
        .map((c, i) => {
          const o = clamp((n - i) / 3);
          return o <= 0 ? '' : `<span style="opacity:${o.toFixed(2)}">${c === ' ' ? '&nbsp;' : c}</span>`;
        })
        .join('');
    };
    soft(q1, l1, 14.95, 26);
    soft(q2, l2, 15.3, 42);
    q3.textContent = '42 + 67 + 118 = 227 个会话，散在三个 App 里';
    q3.style.opacity = out3(prog(t, 15.7, 0.25));
    const out = Math.pow(prog(t, 17.05, 0.28), 2);
    root.style.filter = out > 0 ? `blur(${out * 16}px)` : '';
    root.style.opacity = 1 - out;
  };
}
