// <icon> (the stage's Lucide icons, packages/m3e/m3e-button/icons.ts), written by generate/m3e-ui.ts: a Lucide icon
// (lucide.dev, ISC licence) by name, a 24 × 24 stroke drawing scaled to `size`, centred where it is placed. The other
// M3 Expressive layers draw their icons with it; an unknown name draws nothing. A layer that
// picks the icon by its own parameter passes `index` (its number in this list, from 1) instead of the name. Names: bot, folder, send, server, terminal, thumbs-up, thumbs-down, x, check, plus, minus, search, settings, house, menu, chevron-down, chevron-up, chevron-left, chevron-right, arrow-left, arrow-right, arrow-up, arrow-down, star, heart, share, share-2, bell, mail, message-circle, message-square, user, users, camera, image, video, play, pause, square, circle, trash-2, pencil, copy, download, upload, link, external-link, lock, lock-open, eye, eye-off, calendar, clock, map-pin, phone, globe, file, file-text, folder-open, code, git-branch, git-pull-request, cpu, database, cloud, wifi, sun, moon, zap, sparkles, rocket, bookmark, tag, funnel, list, layout-grid, ellipsis, ellipsis-vertical, refresh-cw, rotate-ccw, info, circle-alert, circle-help, circle-check, circle-x, mic, volume-2, music, headphones, shopping-cart, credit-card, gift, trending-up, trending-down, chart-column, chart-line, chart-pie, activity, layers, palette, sliders-horizontal, log-in, log-out, wand-sparkles, compass, flask-conical.
import IconBox from './icon/box.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2}};

export const params = {
  name: { type: 'string', default: 'heart', group: 'Icon' },
  index: { type: 'number', default: 0, min: 0, group: 'Icon' },
  size: { type: 'number', default: 96, min: 0, group: 'Icon' },
  color: { type: 'color', default: '{md.sys.color.on-surface}', group: 'Icon' },
  stroke: { type: 'number', default: 2, min: 0, group: 'Icon' },
};

export default () => (
  <Group id="icon">
    <IconBox id="box" color={color} index={index} name={name} scale={size / 24} stroke={stroke} />
  </Group>
);
