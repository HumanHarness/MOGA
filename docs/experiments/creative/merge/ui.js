const { example, labels, fields, ids, parse, plan, session } = Merge;
const $ = (id) => document.getElementById(id);
const store = session();
let request, choices, active, audio, playing;
function poster(scene, frame = 0) {
  const { framing, camera, words } = scene;
  const [sky, sun, hill, dark] = framing.colors;
  const f = frame / 95,
    t = f * f * (3 - 2 * f);
  const z = camera.scale < 1 ? 1 + (1 / camera.scale - 1) * (1 - t) : 1 + (camera.scale - 1) * t;
  const flip = framing.side === '左';
  const x = words.side === '左' ? 44 : 372;
  return `<svg viewBox="0 0 640 360" aria-label="${words.text}" role="img">
  <rect width="640" height="360" fill="${sky}"/>
  <g transform="translate(${flip ? 640 : 0} 0) scale(${flip ? -1 : 1} 1)">
  <g transform="translate(${464 - camera.pan * t} 170) scale(${z}) translate(-464 -170)">
  <circle cx="472" cy="128" r="94" fill="${sun}"/>
  <path fill="${hill}" d="M-160 285 32 201 70 219 144 195 207 233 271 196 319 215 403 142 424 152 461 96 522 174 552 160 740 219V400H-160Z"/>
  <path fill="${sky}" d="M403 142 424 152 461 96 490 133 462 119 452 145 442 134 427 169Z"/>
  <path fill="${dark}" d="M-160 255 48 274 118 268 176 290 299 246 374 239 462 173 493 196 551 110 740 215V400H-160Z"/>
  <path fill="${hill}" d="M480 236 551 110 534 216 483 249 422 260Z"/>
  <path fill="${sky}" opacity=".66" d="M0 302H550L204 310 344 316 0 320Z"/>
  <path stroke="${dark}" stroke-width="3" fill="none" d="M347 73q10 -4 17 3q4 -9 13 -10 M380 87q9 -4 13 2q4 -7 10 -8"/>
  </g></g>
  <g fill="${dark}" font-family="system-ui,sans-serif">
  <text x="${x}" y="110" font-size="13" letter-spacing="3">RIDGE / 04</text>
  <text x="${x}" y="176" font-weight="800" font-size="53">${words.text}</text>
  <rect x="${x}" y="200" width="42" height="4"/></g></svg>`;
}
for (const id of ids) {
  const scene = plan(Object.fromEntries(fields.map((k) => [k, id]))).scene;
  $('sources').insertAdjacentHTML(
    'beforeend',
    `<figure>${poster(scene)}<figcaption><b>${id}</b> · ${scene.framing.side}侧主体 · ${scene.camera.name} · ♫ ${scene.music.name}</figcaption></figure>`,
  );
}
function stop() {
  cancelAnimationFrame(playing);
  playing = null;
  if (audio) audio.close().catch(() => {});
  audio = null;
  $('play').textContent = '播放并试听';
}
function clear(message = '请先选择处理方式，再预览组合。') {
  stop();
  store.cancel();
  active = null;
  $('title').textContent = '组合预览';
  $('screen').innerHTML = '<div></div>';
  $('screen').firstChild.textContent = message;
  $('create').disabled = $('cancel').disabled = $('controls').hidden = true;
  $('provenance').textContent = '';
}
function draw() {
  const frame = Number($('frame').value);
  $('screen').innerHTML = poster(active.scene, frame);
  $('time').textContent = frame + ' / 95';
}
function show(draft) {
  stop();
  active = draft;
  $('title').textContent = draft.id ? '方向 ' + draft.id : '组合预览 · 待确认';
  $('create').disabled = !!draft.id;
  $('cancel').disabled = $('controls').hidden = false;
  $('cancel').textContent = draft.id ? '关闭回看' : '取消';
  $('frame').value = 0;
  draw();
  $('provenance').textContent =
    fields.map((k) => labels[k] + ' ' + draft.effective[k]).join(' · ') +
    Object.values(draft.decisions)
      .map((d) => ' / ' + d.label)
      .join('');
}
function update() {
  const draft = plan(request, choices);
  const blocked = draft.issues.length > 0;
  clear(blocked ? undefined : '来源已确认，点击“预览组合”查看结果。');
  $('error').hidden = true;
  $('preview').disabled = blocked;
  $('status').textContent = blocked ? draft.issues.length + ' 项待处理' : '可以预览';
  $('bindings').replaceChildren();
  for (const k of fields) {
    const row = document.createElement('label');
    row.className = 'labels';
    row.innerHTML = `${labels[k]}<select aria-label="${labels[k]}来源">${ids.map((id) => '<option>' + id + '</option>').join('')}</select>
      <span>${request[k] !== draft.effective[k] ? '改用 ' + draft.effective[k] + ' · ' : ''}${draft.trace[k].join(' → ')}</span>`;
    const sel = row.querySelector('select');
    sel.value = request[k];
    sel.onchange = () => {
      request[k] = sel.value;
      $('prompt').value = '用 ' + fields.map((k) => request[k] + ' 的' + labels[k]).join('、');
      choices = {};
      update();
    };
    $('bindings').append(row);
  }
  $('issues').replaceChildren();
  for (const issue of plan(request).issues) {
    const div = document.createElement('div');
    const done = draft.decisions[issue.key];
    div.className = done ? 'choice' : 'warning';
    div.textContent = done ? '✓ ' + done.label : issue.title;
    const row = document.createElement('div');
    row.className = 'actions';
    for (const [value, label] of Object.entries(done ? { undo: '重选' } : issue.options)) {
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.onclick = () => {
        choices[issue.key] = value;
        update();
      };
      row.append(btn);
    }
    div.append(row);
    $('issues').append(div);
  }
  $('plan').textContent = JSON.stringify(draft, null, 2);
}
function invalidate() {
  clear('拆解新要求后可预览。');
  $('error').hidden = $('preview').disabled = true;
  $('status').textContent = '等待拆解';
  $('bindings').replaceChildren();
  $('issues').replaceChildren();
  $('plan').textContent = '';
}
function read() {
  invalidate();
  choices = {};
  try {
    request = parse($('prompt').value);
  } catch (e) {
    $('error').hidden = false;
    $('error').textContent = e.message;
    return;
  }
  update();
}
document.querySelector('form').onsubmit = (e) => {
  e.preventDefault();
  read();
};
$('prompt').oninput = invalidate;
$('reset').onclick = () => {
  $('prompt').value = example;
  read();
};
$('preview').onclick = () => show(store.preview(request, choices));
$('cancel').onclick = () => clear(active.id ? '已关闭回看。' : '已取消预览，未创建新方向。');
$('create').onclick = () => {
  const d = store.create();
  show(d);
  const btn = document.createElement('button');
  btn.textContent = '回看 ' + d.id + ' · ' + d.scene.words.text + ' / ♫ ' + d.scene.music.name;
  btn.onclick = () => {
    store.cancel();
    show(d);
  };
  $('saved').append(btn);
  $('count').textContent = '已创建 ' + store.list().length + ' 个 · A–D 未修改';
};
$('frame').oninput = () => {
  stop();
  draw();
};
$('play').onclick = () => {
  if (playing) return stop();
  const start = performance.now();
  try {
    audio = new AudioContext();
    const base = audio.currentTime;
    active.scene.music.notes.forEach((hz, i) => {
      const at = base + i * 0.5;
      const osc = audio.createOscillator(),
        gain = audio.createGain();
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.1, at + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.49);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.5);
    });
  } catch {
    $('provenance').textContent += ' · 本次无法试听';
  }
  $('play').textContent = '停止';
  function tick(now) {
    const frame = Math.floor(((now - start) * 24) / 1000);
    $('frame').value = Math.max(0, Math.min(95, frame));
    draw();
    if (frame >= 96) stop();
    else playing = requestAnimationFrame(tick);
  }
  playing = requestAnimationFrame(tick);
};
$('reset').click();
