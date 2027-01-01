// Writes the desktop app's icons (studio/icons/<name>.svg) from Lucide, the one icon family of the MOGA UI, and the
// few MOGA draws itself in Lucide's grid (OWN). The app tints them from theme tokens. Add a name here, run
// `node scripts/studio-icons.ts`, commit the SVGs.
// studio/ui/icons.ts is written from these lists, so an icon drawn by hand is named here too (DRAWN), or it is lost.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = path.resolve(import.meta.dirname, '..');
export const ICONS = [
  // composition icons (core/labels.ts)
  'rocket',
  'party-popper',
  'megaphone',
  'presentation',
  'smartphone',
  'heart',
  'zap',
  'gift',
  'trophy',
  'lightbulb',
  'message-square',
  'hash',
  'folder',
  'folder-open',
  'house',
  'pin',
  'pin-off',
  'folder-plus',
  'folder-input',
  'hard-drive',
  'user-plus',
  'folder-code',
  'layout-grid',
  'list',
  'list-filter',
  'file-code',
  'file',
  'globe',
  'cloud',
  'cloud-upload',
  'cloud-check',
  'cloud-alert',
  'cloud-off',
  'cloud-download',
  'folder-cog',
  'badge-check',
  'ruler',
  'arrow-up',
  'arrow-up-left',
  'bot',
  'user',
  'log-in',
  'key-round',
  'ellipsis',
  'plug',
  'upload',
  'users',
  'bookmark',
  'undo-2',
  'git-compare',
  'message-square-plus',
  'message-square-text',
  'sticky-note',
  'eye',
  'eye-off',
  'focus',
  'crosshair',
  'zoom-in',
  'zoom-out',
  'hand',
  'type',
  'image',
  'rectangle-horizontal',
  'component',
  'check-check',
  'signal-low',
  'skip-forward',
  'chevron-left',
  'search',
  'trash',
  'rotate-ccw-clock',
  'clock',
  'square-pen',
  'app-window',
  'mic',
  'shapes',
  'play',
  'pause',
  'sun',
  'moon',
  'thumbs-up',
  'thumbs-down',
  'quote',
  'at-sign',
  'slash',
  'square',
  'x',
  'scan',
  'crop',
  'film',
  'layers',
  'layers-plus',
  'box',
  'clapperboard',
  'plus',
  'check',
  'wrench',
  'sparkles',
  'store',
  'shield-check',
  'circle-exclamation-point',
  'chevron-down',
  'list-video',
  'layout-template',
  'settings',
  'gallery-vertical-end',
  'puzzle',
  'panel-bottom',
  'panel-left',
  'panel-right',
  'panel-top',
  'video',
  'camera',
  'chevron-up',
  'camera-off',
  'switch-camera',
  'carets-to-axis-dashed-horizontal',
  'chevron-right',
  'mouse-pointer-click',
  'palette',
  'keyboard',
  'chart-column-stacked',
  'refresh-cw',
  'repeat',
  'copy',
  'star',
  'server',
  'sliders-horizontal',
  'panels-top-left',
  'download',
  'info',
  'external-link',
  'ticket',
  'log-out',
  'mail-check',
  'circle-check',
  'bell',
  // the chat's tool calls (studio/features/calls.tsx)
  'scan-eye',
  'wand-sparkles',
  'file-pen',
  'combine',
  'audio-lines',
  'chart-no-axes-gantt',
  'move',
  'pencil-line',
  'pen-tool',
  'terminal',
  'file-text',
  'list-checks',
  'captions',
  'captions-off',
  'message-circle-question-mark',
  'circle',
  'circle-dot',
  'square-check',
  'pipette',
  'swatch-book',
  'braces',
  'unlink',
  // an orchestrator and its assignments (studio/features/chat.tsx)
  'split',
  'clipboard-paste',
  'arrow-down-a-z',
  'timer',
  'calendar-plus',
  'calendar-clock',
  'arrow-up-narrow-wide',
  'arrow-down-wide-narrow',
  'grip-vertical',
  // the product site's (trymoga.app) icons, which it copies from here so both draw the same marks
  'arrow-right',
  'arrow-down',
  'gauge',
  'languages',
  'trending-up',
  'flame',
  'square-dashed',
  'scissors',
  'save',
  'hexagon',
  'monitor',
  'droplet',
  'contrast',
  'rows-3',
  'rows-2',
  'frame',
  'maximize',
  'maximize-2',
  'minimize-2',
  'network',
  'lasso',
  'tag',
  // the Marketplace's detail view and its links (studio/features/market-detail.tsx)
  'arrow-left',
  'share-2',
  'link',
  // the Marketplace's media: 音乐, and a sound card's play and pause (studio/features/market-media.tsx)
  'music',
  // a panel's right-click moves (studio/ui/panel.tsx): beside a panel, to the window's edge
  'arrow-left-to-line',
  'arrow-right-to-line',
  'arrow-down-to-line',
  // a project's menu on the start screen (studio/features/launch-menus.ts): duplicate it, show its folder, take it off the list
  'copy-plus',
  'folder-search',
  'list-x',
  // the preview's listening volume (preview-volume.tsx)
  'volume-2',
  'volume-1',
  'volume-x',
  // a code element's or component's params, and their keyframes (features/params.tsx)
  'diamond',
  'diamond-plus',
  'magnet',
  'spline',
  'rotate-ccw',
  'redo-2',
  // the graph view: a layer's nodes and their wires (studio/features/graph-view.tsx)
  'workflow',
  // Team: buying it and its members (studio/features/team-flow.tsx, org-page.tsx)
  'credit-card',
  'mail',
  'minus',
  'crown',
  'receipt',
  'lock',
  // the preview's camera tools: select, orbit, pan (hand) and dolly (studio/features/camera-tool.tsx)
  'mouse-pointer-2',
  'rotate-3d',
  'move-3d',
  // a text's unit order and spread (studio/features/units-header.tsx)
  'arrow-right-left',
  'shuffle',
  'chart-spline',
  // a track composition's editing tools and actions (studio/features/timeline-tools.tsx)
  'unfold-horizontal',
  'move-horizontal',
  'chevrons-right',
  'square-split-horizontal',
  'fold-horizontal',
  'between-horizontal-start',
  'replace',
];
/** MOGA's own marks, on Lucide's 24 px grid with its 2 px round stroke, where no Lucide icon says it plainly enough.
 * Each is one thing only, so no two of them are told apart by a detail: `send` an upward arrow (the chat's composer,
 * replies, the feedback bar), `chat-spark` talking with MOGA's AI (the chat panel), `feedback-pin` feedback pinned on
 * the frame (the feedback panel, 批注 buttons), `agent-spark` the built-in agent a batch of feedback goes to, whose
 * other side is Lucide's `plug`, agents outside MOGA over MCP (studio/features/hand-feedback.tsx). Each is centred in
 * its 24 px box, so it sits in the middle of a round button. */
const OWN: Record<string, string> = {
  send: '<path d="M12 19V5.5" stroke-width="2.5"/><path d="m6 11 6-6 6 6" stroke-width="2.5"/>',
  'chat-spark':
    '<path d="M22 17a2 2 0 0 1-2 2H6.83a2 2 0 0 0-1.42.59l-2.2 2.2A.71.71 0 0 1 2 21.29V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/><path d="M12 5Q12.65 9.85 17.5 10.5Q12.65 11.15 12 16Q11.35 11.15 6.5 10.5Q11.35 9.85 12 5z" fill="#000" stroke="none"/>',
  'feedback-pin':
    '<path d="M21 13.5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6.5"/><path d="M17.5 13s-4-3.4-4-6.6a4 4 0 0 1 8 0c0 3.2-4 6.6-4 6.6z"/><circle cx="17.5" cy="6.4" r="1.2"/>',
  'agent-spark':
    '<path d="M10 2.5c.65 4.6 2.9 6.85 7.5 7.5-4.6.65-6.85 2.9-7.5 7.5-.65-4.6-2.9-6.85-7.5-7.5 4.6-.65 6.85-2.9 7.5-7.5z"/><path d="M18.5 15c.25 1.6.9 2.25 2.5 2.5-1.6.25-2.25.9-2.5 2.5-.25-1.6-.9-2.25-2.5-2.5 1.6-.25 2.25-.9 2.5-2.5z"/>',
};
/** Icons also drawn filled, as `<name>-filled`: a model's star in the model picker once it is a favorite
 * (studio/features/model-picker.tsx), and the keyframe the playhead is on (studio/features/params.tsx). */
const FILLED = ['star', 'diamond'];
const out = path.join(REPO, 'studio/icons');
fs.mkdirSync(out, { recursive: true });
function svg(nodes: string, fill: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="${fill}" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${nodes}</svg>\n`;
}
for (const name of ICONS) {
  const file = path.join(REPO, 'node_modules/lucide-react/dist/esm/icons', name + '.mjs');
  // a renamed icon's old name is a module that re-exports the new one
  const alias = /from '\.\/(.+?\.mjs)'/.exec(fs.readFileSync(file, 'utf8'));
  const mod = await import(pathToFileURL(alias ? path.join(path.dirname(file), alias[1]!) : file).href);
  const nodes = (mod.__iconData.node as [string, Record<string, string>][])
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .filter(([k]) => k !== 'key')
          .map(([k, v]) => `${k}="${v}"`)
          .join(' ')}/>`,
    )
    .join('');
  // drawn black: the app tints them
  fs.writeFileSync(path.join(out, name + '.svg'), svg(nodes, 'none'));
  if (FILLED.includes(name)) fs.writeFileSync(path.join(out, name + '-filled.svg'), svg(nodes, '#000'));
}
// Track composition and one track, on Lucide's 24-unit grid.
const tracks = {
  'track-composition': '<rect x="2" y="3" width="20" height="18" rx="3"/><path d="M6 8h6m-2 4h8M6 16h8" stroke-width="2.35"/>',
  'track-row': '<rect x="1.7" y="7" width="20.6" height="10" rx="2.1"/><path d="M14.5 7.4v9.2"/>',
};
for (const [name, nodes] of Object.entries(tracks)) fs.writeFileSync(path.join(out, name + '.svg'), svg(nodes, 'none'));
// Drawn by hand in studio/icons and kept as they are: a keyframe's two halves, how the value moves into it and out of
// it (core/key-shape.ts), as the timeline's lanes draw them (studio/features/timeline-keys.tsx).
const SIDES = ['linear', 'eased', 'hold', 'smooth'];
const DRAWN = ['movie-camera', 'motion-blur', ...SIDES.flatMap((a) => SIDES.map((b) => `key-${a}-${b}`))];
for (const name of DRAWN) if (!fs.existsSync(path.join(out, name + '.svg'))) throw new Error(`studio/icons/${name}.svg is missing`);
for (const [name, body] of Object.entries(OWN)) fs.writeFileSync(path.join(out, name + '.svg'), svg(body, 'none'));
const NAMES = [...ICONS, ...Object.keys(tracks), ...Object.keys(OWN), ...FILLED.map((n) => `${n}-filled`), ...DRAWN];
// the app imports them by name
const camel = (n: string) => n.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
fs.writeFileSync(
  path.join(REPO, 'studio/ui/icons.ts'),
  `// Generated by scripts/studio-icons.ts: Lucide icons, and MOGA's own few, as SVG assets.\n${NAMES.map((n) => `import ${camel(n)} from '../icons/${n}.svg';`).join('\n')}\n\nexport const ICONS = { ${NAMES.map((n) => `'${n}': ${camel(n)}`).join(', ')} };\nexport type IconName = keyof typeof ICONS;\n`,
);
console.log(`wrote ${NAMES.length} icons to studio/icons/ and studio/ui/icons.ts`);
