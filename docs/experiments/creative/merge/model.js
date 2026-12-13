globalThis.Merge = (() => {
  const labels = { framing: '构图', camera: '运镜', words: '文字', music: '音乐' };
  const fields = Object.keys(labels);
  const ids = ['A', 'B', 'C', 'D'];
  const example = '用 A 的构图、B 的运镜、C 的文字和 D 的音乐';
  const freeze = (x) => {
    if (x && typeof x === 'object') {
      Object.values(x).forEach(freeze);
      Object.freeze(x);
    }
    return x;
  };
  const sources = {
    A: {
      framing: { side: '右', colors: ['#ffe5af', '#fb8055', '#9c3741', '#482439'] },
      camera: { name: '固定', scale: 1, pan: 0 },
      words: { text: '日出之前', side: '左' },
      music: { name: '暖流', notes: [220, 330, 440, 330, 220, 330, 440, 495] },
    },
    B: {
      framing: { side: '左', colors: ['#c5e3ee', '#81b9c8', '#326786', '#123348'], rig: 'orbit' },
      camera: { name: '推近横移', rig: 'orbit' },
      words: { text: '向北出发', side: '右' },
      music: { name: '夜航', notes: [330, 392, 330, 294, 330, 392, 494, 440] },
    },
    C: {
      framing: { side: '左', colors: ['#e3d8ff', '#be94d2', '#744889', '#2c254e'] },
      camera: { name: '拉远', scale: 0.84, pan: 0 },
      words: { text: '追逐峰影', side: '右' },
      music: { name: '余晖', notes: [330, 294, 262, 220, 330, 294, 262, 196] },
    },
    D: {
      framing: { side: '右', colors: ['#e4f2bc', '#a2c680', '#468675', '#143f3a'] },
      camera: { name: '轻推', scale: 1.12, pan: 0 },
      words: { text: '林间微光', side: '左' },
      music: { name: '山风', notes: [262, 392, 523, 494, 440, 330, 392, 523] },
    },
  };
  const rigs = { orbit: { path: 'arc', scale: 1.28 } };
  const paths = { arc: { pan: 48 } };
  freeze(sources);
  function parse(input) {
    const s = input.replace(/\s+/g, '').replace(/^用/, '').replace(/。$/, '');
    const result = {};
    for (const part of s.split(/[、，,和]/)) {
      const m = /^([A-D])的(构图|运镜|文字|音乐)$/i.exec(part);
      if (!m) throw Error('无法确定「' + part + '」的来源，请按“A 的构图”填写，每项只选一个方向。');
      const k = fields.find((k) => labels[k] === m[2]);
      if (result[k]) throw Error(m[2] + '有多个来源，请只选一个方向。');
      result[k] = m[1].toUpperCase();
    }
    const missing = fields.filter((k) => !result[k]);
    if (missing.length) throw Error('还需指定' + missing.map((k) => labels[k]).join('、') + '的来源。');
    return result;
  }
  function plan(requested, choices = {}) {
    for (const k of fields) if (!ids.includes(requested[k])) throw Error('来源无效');
    const { framing: f, camera: c, words: w } = requested;
    const frame = sources[f].framing;
    const text = sources[w].words;
    const issues = [],
      decisions = {},
      effective = { ...requested };
    function choose(key, title, options) {
      const value = choices[key];
      if (!Object.hasOwn(options, value)) {
        issues.push({ key, title, options });
        return;
      }
      decisions[key] = { value, label: options[value] };
      return value;
    }
    const rig = sources[c].camera.rig;
    if (rig && frame.rig !== rig) {
      const action = choose('rig', f + ' 缺少 ' + c + ' 运镜依赖的相机控制器', {
        bring: '带入 ' + c + ' 控制器和轨迹',
        fallback: '改用 ' + f + ' 的' + sources[f].camera.name + '镜头',
      });
      if (action === 'fallback') effective.camera = f;
    }
    let subject = frame.side,
      side = text.side;
    if (subject === side) {
      const free = side === '右' ? '左' : '右';
      const action = choose('layout', w + ' 文字与 ' + f + ' 主体都在' + side + '侧', {
        words: '文字移到' + free + '侧',
        subject: '主体移到' + free + '侧，调整构图',
      });
      if (action === 'words') side = free;
      if (action === 'subject') subject = free;
    }
    const camera = sources[effective.camera].camera;
    const controller = rigs[camera.rig];
    const path = paths[controller?.path];
    const scene = {
      framing: { side: subject, colors: frame.colors },
      camera: { name: camera.name, scale: controller?.scale ?? camera.scale, pan: path?.pan ?? camera.pan },
      words: { ...text, side },
      music: sources[effective.music].music,
    };
    const trace = {
      framing: ['山景', subject + '侧主体'],
      camera: controller ? [camera.name, '控制器 ' + camera.rig, '轨迹 ' + controller.path] : [camera.name, '无外部依赖'],
      words: [text.text, side + '侧标题'],
      music: [scene.music.name, '8 音符 · 4 秒'],
    };
    return freeze({ requested: { ...requested }, effective, issues, decisions, trace, scene: issues.length ? null : scene });
  }
  function session() {
    let pending;
    const saved = [];
    function cancel() {
      pending = undefined;
    }
    function preview(request, choices) {
      cancel();
      const draft = plan(request, choices);
      if (!draft.scene) throw Error('请先解决冲突');
      pending = draft;
      return draft;
    }
    function create() {
      if (!pending) throw Error('请先预览');
      const direction = freeze({ id: 'M' + (saved.length + 1), ...pending });
      saved.push(direction);
      cancel();
      return direction;
    }
    return { cancel, preview, create, list: () => saved.slice() };
  }
  return freeze({ ids, labels, fields, sources, example, parse, plan, session });
})();
