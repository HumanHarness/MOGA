// PROTOTYPE, throwaway: builds the Home + tabs prototype into one HTML file that opens with a double click.
//   node studio/prototype/home-tabs/build.ts   →   out/home-tabs/home-tabs.html
// It inlines the Studio's own colour tokens (studio/theme.json), Lucide icons (the Studio's icon set) and the pictures in
// ./img (stills rendered from examples/ and screenshots of the real project view).
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const repo = path.resolve(here, '../../..');
const theme = JSON.parse(fs.readFileSync(path.join(repo, 'studio/theme.json'), 'utf8')).cssVars;
const vars = (o: Record<string, string>) =>
  Object.entries(o)
    .map(([k, v]) => `--${k}:${v};`)
    .join('');
const css = `:root{${vars(theme.theme)}${vars(theme.light)}} :root.dark{${vars(theme.dark)}}`;

const ICONS =
  'house clock cloud store folder folder-plus folder-open plus search settings x layout-grid list ellipsis users chevron-down chevron-right download star flame trending-up app-window copy pencil trash folder-input sparkles message-square shapes video sun moon external-link check play panel-left monitor globe smartphone link arrow-left arrow-right rotate-cw lock hard-drive heart sliders-horizontal arrow-down-wide-narrow upload'.split(
    ' ',
  );
const icons: Record<string, string> = {};
for (const name of ICONS) {
  const src = fs.readFileSync(path.join(repo, `node_modules/lucide-react/dist/esm/icons/${name}.mjs`), 'utf8');
  const obj = src.slice(src.indexOf('const __iconData = ') + 19, src.indexOf('\n};') + 2);
  const parts = (new Function(`return ${obj}`)() as { node: [string, Record<string, string>][] }).node;
  icons[name] = parts
    .map(
      ([tag, a]) =>
        `<${tag} ${Object.entries(a)
          .filter(([k]) => k !== 'key')
          .map(([k, v]) => `${k}="${v}"`)
          .join(' ')}/>`,
    )
    .join('');
}
const imgs: Record<string, string> = {};
for (const f of fs.readdirSync(path.join(here, 'img')))
  imgs[f.replace(/\.\w+$/, '')] = `data:image/jpeg;base64,${fs.readFileSync(path.join(here, 'img', f)).toString('base64')}`;
const mark = fs.readFileSync(path.join(repo, 'studio/art/moga-mark.svg'), 'utf8').replace('<svg ', '<svg fill="currentColor" ');

const html = fs
  .readFileSync(path.join(here, 'index.html'), 'utf8')
  .replace('/*@THEME*/', css)
  .replace('/*@ICONS*/', `const ICONS=${JSON.stringify(icons)};const IMG=${JSON.stringify(imgs)};const MARK=${JSON.stringify(mark)};`);
const out = path.join(repo, 'out/home-tabs/home-tabs.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(out, `${Math.round(html.length / 1024)} KB`);
