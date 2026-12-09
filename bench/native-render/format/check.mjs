// Diagnostics for the film format, written the way rustc writes them: a code, the line and column, the source line
// with a caret under the exact span, and a help line with the fix. Every fix that is certain (a misspelt name, an
// ease, keyframes out of order) is machine-applicable: `--fix` applies them, so a model rarely has to think about one.
//   node check.mjs film.vf.xml [--fix] [--json]
import fs from 'node:fs';

const COMMON = { id: 'name', x: 'num', y: 'num', rotate: 'num', scale: 'num', opacity: 'num', fill: 'color', start: 'time', end: 'time' };
export const SCHEMA = {
  film: { width: 'num', height: 'num', fps: 'num', duration: 'time', background: 'color' },
  repeat: { id: 'name', count: 'num' },
  group: COMMON,
  rect: { ...COMMON, w: 'num', h: 'num', radius: 'num' },
  ellipse: { ...COMMON, rx: 'num', ry: 'num' },
  text: { ...COMMON, size: 'num', weight: 'num', align: 'enum:left|center|right', reveal: 'num' },
};
const EASES = ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'spring', 'back'];
const VARS = ['i', 't', 'f', 'n'];
const MATH = Object.getOwnPropertyNames(Math);

const lev = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
const near = (w, list) => {
  const best = list.map((x) => [x, lev(w, x)]).sort((a, b) => a[1] - b[1])[0];
  return best && best[1] <= Math.max(1, Math.floor(w.length / 3)) ? best[0] : null;
};

const NUM = /^-?\d*\.?\d+$/,
  TIME = /^-?\d*\.?\d+(s|ms|f)$/,
  COLOR = /^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl)a?\(.*\)|\{md\.[\w.]+\})$/i;
const secs = (s, fps) => (s.endsWith('ms') ? parseFloat(s) / 1000 : s.endsWith('f') ? parseFloat(s) / fps : parseFloat(s));

export function check(src) {
  const out = [];
  const at = (offset) => {
    const before = src.slice(0, offset).split('\n');
    return { line: before.length, col: before.at(-1).length + 1 };
  };
  const diag = (level, code, msg, offset, len, help, fix) => out.push({ level, code, msg, ...at(offset), offset, len, help, fix });
  const tagRe = /<!--[\s\S]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
  const stack = [],
    ids = new Map();
  let fps = 60,
    duration = Infinity;
  for (let m; (m = tagRe.exec(src));) {
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const open = stack.pop();
      if (!open) diag('error', 'E007', `closing tag \`</${m[1]}>\` has no opening tag`, m.index, m[0].length, 'remove it');
      else if (open.tag !== m[1])
        diag('error', 'E007', `\`</${m[1]}>\` closes \`<${open.tag}>\``, m.index, m[0].length, `write \`</${open.tag}>\` here`, {
          offset: m.index,
          len: m[0].length,
          text: `</${open.tag}>`,
        });
      continue;
    }
    const tag = m[2],
      tagAt = m.index + 1;
    if (!m[4]) stack.push({ tag, offset: m.index });
    let schema = SCHEMA[tag];
    if (!schema) {
      const s = near(tag, Object.keys(SCHEMA));
      diag(
        'error',
        'E001',
        `unknown element \`<${tag}>\``,
        tagAt,
        tag.length,
        s ? `did you mean \`${s}\`?` : `elements: ${Object.keys(SCHEMA).join(', ')}`,
        s && { offset: tagAt, len: tag.length, text: s, closing: tag },
      );
      if (!s) continue;
      schema = SCHEMA[s];
    }
    const attrsAt = m.index + 1 + tag.length;
    for (const a of m[3].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) {
      const [, name, value] = a,
        nameAt = attrsAt + a.index + a[0].indexOf(name),
        valAt = attrsAt + a.index + a[0].indexOf('"') + 1;
      const type = schema[name];
      if (!type) {
        const s = near(name, Object.keys(schema));
        diag(
          'error',
          'E002',
          `\`<${tag}>\` has no property \`${name}\``,
          nameAt,
          name.length,
          s ? `did you mean \`${s}\`?` : `properties of <${tag}>: ${Object.keys(schema).join(', ')}`,
          s && { offset: nameAt, len: name.length, text: s },
        );
        continue;
      }
      if (tag === 'film') {
        if (name === 'fps') fps = +value;
        if (name === 'duration') duration = secs(value, fps);
      }
      if (name === 'id') {
        if (ids.has(value))
          diag(
            'error',
            'E006',
            `id \`${value}\` is used twice`,
            valAt,
            value.length,
            `the first is on line ${at(ids.get(value)).line}; ids name one element so a person can edit it`,
          );
        ids.set(value, valAt);
        continue;
      }
      const v = value.trim();
      if (/^\{[\s\S]*\}$/.test(v)) {
        // a formula
        const body = v.slice(1, -1);
        for (const w of body.matchAll(/[A-Za-z_]\w*/g))
          if (!VARS.includes(w[0]) && !MATH.includes(w[0]) && !/^['"]/.test(body[w.index - 1] ?? '')) {
            const called = /^\s*\(/.test(body.slice(w.index + w[0].length));
            const s = near(w[0], called ? MATH.filter((k) => typeof Math[k] === 'function') : [...VARS, ...MATH.filter((k) => typeof Math[k] === 'number')]);
            diag(
              'error',
              'E005',
              `\`${w[0]}\` is not defined in a formula`,
              valAt + 1 + w.index,
              w[0].length,
              `a formula may use i (copy number), t (seconds), f (frame), n (copies) and Math${s ? `; did you mean \`${s}\`?` : ''}`,
              s && { offset: valAt + 1 + w.index, len: w[0].length, text: s },
            );
          }
        try {
          new Function(...VARS, 'Math', `with (Math) return (${body})`);
        } catch (e) {
          diag('error', 'E005', `formula does not parse: ${e.message}`, valAt, value.length, 'a formula is one JavaScript expression inside { }');
        }
        continue;
      }
      if (/^\s*-?[\d.]+(s|ms|f)\s+\S/.test(v)) {
        // keyframes
        let segAt = valAt,
          last = -Infinity;
        const keys = [];
        for (const seg of value.split(';')) {
          const segStart = segAt + (seg.length - seg.trimStart().length),
            parts = seg.trim().split(/\s+/);
          segAt += seg.length + 1;
          if (!seg.trim()) continue;
          if (!TIME.test(parts[0])) {
            diag(
              'error',
              'E004',
              `keyframe needs a time first, found \`${parts[0]}\``,
              segStart,
              parts[0].length,
              'write it as `<time> <value> [ease]`, e.g. `0.6s 1 spring`',
            );
            continue;
          }
          let ease = parts.length > 2 ? parts.at(-1) : null;
          if (ease && !EASES.includes(ease)) {
            const s = near(ease, EASES);
            const off = segStart + seg.trim().lastIndexOf(ease);
            diag(
              'error',
              'E008',
              `unknown ease \`${ease}\``,
              off,
              ease.length,
              s ? `did you mean \`${s}\`?` : `eases: ${EASES.join(', ')}`,
              s && { offset: off, len: ease.length, text: s },
            );
          }
          const t = secs(parts[0], fps);
          if (t < last)
            diag('error', 'E009', `keyframe at ${parts[0]} comes after a later one`, segStart, parts[0].length, 'keyframes are sorted by time', {
              sortKeys: { offset: valAt, len: value.length },
            });
          if (t > duration)
            diag('warning', 'W101', `keyframe at ${parts[0]} is after the film ends (${duration}s)`, segStart, parts[0].length, 'it is never seen');
          last = Math.max(last, t);
          keys.push(parts);
          const val = parts.slice(1, ease ? -1 : undefined).join(' ');
          typecheck(val, segStart + seg.trim().indexOf(val, parts[0].length));
        }
        if (keys.length === 1)
          diag('warning', 'W102', `\`${name}\` has one keyframe, so it never moves`, valAt, value.length, `write the value alone: ${name}="${keys[0][1]}"`, {
            offset: valAt,
            len: value.length,
            text: keys[0][1],
          });
        continue;
      }
      typecheck(v, valAt);
      function typecheck(val, off) {
        if (type === 'num' && !NUM.test(val))
          diag(
            'error',
            'E003',
            `\`${name}\` takes a number, found \`${val}\``,
            off,
            val.length,
            val.endsWith('px') ? `drop the unit: \`${parseFloat(val)}\`` : 'a number, keyframes (`0s 0; 1s 1`) or a formula (`{sin(t)}`)',
            val.endsWith('px') && { offset: off, len: val.length, text: String(parseFloat(val)) },
          );
        if (type === 'color' && !COLOR.test(val))
          diag(
            'error',
            'E003',
            `\`${name}\` takes a colour, found \`${val}\``,
            off,
            val.length,
            'a colour: `#6750A4`, `rgb(…)`, `hsl(…)` or a token `{md.sys.color.primary}`',
          );
        if (type === 'time' && !TIME.test(val))
          diag(
            'error',
            'E003',
            `\`${name}\` takes a time, found \`${val}\``,
            off,
            val.length,
            NUM.test(val) ? `add the unit: \`${val}s\`` : 'a time: `1.5s`, `500ms` or `90f`',
            NUM.test(val) && { offset: off, len: val.length, text: `${val}s` },
          );
        if (type.startsWith('enum:') && !type.slice(5).split('|').includes(val)) {
          const opts = type.slice(5).split('|'),
            s = near(val, opts);
          diag(
            'error',
            'E003',
            `\`${name}\` is one of ${opts.join(', ')}, found \`${val}\``,
            off,
            val.length,
            s ? `did you mean \`${s}\`?` : '',
            s && { offset: off, len: val.length, text: s },
          );
        }
      }
    }
  }
  for (const open of stack)
    diag(
      'error',
      'E007',
      `\`<${open.tag}>\` is never closed`,
      open.offset,
      open.tag.length + 1,
      `close it with \`</${open.tag}>\` or write \`<${open.tag} … />\``,
    );
  return out;
}

export function format(d, src, file) {
  const line = src.split('\n')[d.line - 1],
    pad = ' '.repeat(String(d.line).length);
  const fixable = d.fix ? ' (fixable)' : '';
  return `${d.level}[${d.code}]: ${d.msg}\n${pad}--> ${file}:${d.line}:${d.col}\n${pad} |\n${d.line} | ${line}\n${pad} | ${' '.repeat(d.col - 1)}${'^'.repeat(Math.max(1, Math.min(d.len, line.length - d.col + 1)))} ${d.help ?? ''}${fixable}\n`;
}

export function fix(src, diags) {
  // apply from the end so offsets stay right; a renamed element renames its closing tag too
  const edits = [];
  for (const d of diags) {
    if (!d.fix) continue;
    if (d.fix.sortKeys) {
      const { offset, len } = d.fix.sortKeys;
      const v = src.slice(offset, offset + len);
      edits.push({
        offset,
        len,
        text: v
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean)
          .sort((a, b) => parseFloat(a) - parseFloat(b))
          .join('; '),
      });
      continue;
    }
    edits.push(d.fix);
    if (d.fix.closing)
      for (const m of src.matchAll(new RegExp(`</${d.fix.closing}\\s*>`, 'g')))
        edits.push({ offset: m.index + 2, len: d.fix.closing.length, text: d.fix.text });
  }
  const seen = new Set();
  for (const e of edits.sort((a, b) => b.offset - a.offset)) {
    if (seen.has(e.offset)) continue;
    seen.add(e.offset);
    src = src.slice(0, e.offset) + e.text + src.slice(e.offset + e.len);
  }
  return src;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2],
    src = fs.readFileSync(file, 'utf8'),
    diags = check(src);
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(diags, null, 1));
    process.exit(diags.some((d) => d.level === 'error') ? 1 : 0);
  }
  if (process.argv.includes('--fix')) {
    const fixed = fix(src, diags);
    fs.writeFileSync(file, fixed);
    const left = check(fixed);
    console.log(`fixed ${diags.filter((d) => d.fix).length} of ${diags.length}; ${left.length} left`);
    for (const d of left) console.log(format(d, fixed, file));
  } else {
    for (const d of diags) console.log(format(d, src, file));
    const e = diags.filter((d) => d.level === 'error').length,
      w = diags.length - e;
    console.log(diags.length ? `${e} error(s), ${w} warning(s); ${diags.filter((d) => d.fix).length} fixable with --fix` : 'ok');
  }
  process.exit(check(fs.readFileSync(file, 'utf8')).some((d) => d.level === 'error') ? 1 : 0);
}
