import { load } from './engine.mjs';
import fs from 'node:fs';
const film = load(new URL('./sample.vf.xml', import.meta.url));
const props = film.properties();
console.log(
  `properties found: ${props.length} (keyframed ${props.filter((p) => p.kind === 'keys').length}, formulas ${props.filter((p) => p.kind === 'expr').length})`,
);
for (const p of props.filter((p) => p.path.startsWith('#')))
  console.log(' ', p.path, p.prop, p.kind, p.kind === 'keys' ? p.keys.map((k) => `${k.t}s→${k.v}(${k.ease})`).join(' ') : p.value);
fs.writeFileSync(process.env.OUT + '/props.json', JSON.stringify(props, null, 1));
fs.writeFileSync(process.env.OUT + '/before.png', film.draw(60).toBuffer('image/png'));
// a person drags controls in the UI: these are the edits it sends
film.set('#card', 'fill', '#FFD8E4');
film.setKey('#title', 'reveal', 0.3, 0);
film.set('#subtitle', 'size', '56');
film.setKey('#dot', 'x', 1, 1800);
fs.writeFileSync(process.env.OUT + '/after.png', film.draw(60).toBuffer('image/png'));
fs.writeFileSync(process.env.OUT + '/after.vf.xml', film.source());
console.log('--- source after the edits (written back into the same text) ---');
console.log(
  film
    .source()
    .split('\n')
    .filter((l) => /card|title|subtitle|dot/.test(l))
    .join('\n'),
);
