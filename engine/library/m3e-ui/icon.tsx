// <icon> (the stage's Lucide icons, packages/m3e/m3e-button/icons.ts), written by generate/m3e-ui.ts: a Lucide icon
// (lucide.dev, ISC licence) by name, a 24 × 24 stroke drawing scaled to `size`, centred where it is placed. The other
// M3 Expressive layers draw their icons with it; an unknown name draws nothing. A layer that
// picks the icon by its own parameter passes `index` (its number in this list, from 1) instead of the name. Names: bot, folder, send, server, terminal, thumbs-up, thumbs-down, x, check, plus, minus, search, settings, house, menu, chevron-down, chevron-up, chevron-left, chevron-right, arrow-left, arrow-right, arrow-up, arrow-down, star, heart, share, share-2, bell, mail, message-circle, message-square, user, users, camera, image, video, play, pause, square, circle, trash-2, pencil, copy, download, upload, link, external-link, lock, lock-open, eye, eye-off, calendar, clock, map-pin, phone, globe, file, file-text, folder-open, code, git-branch, git-pull-request, cpu, database, cloud, wifi, sun, moon, zap, sparkles, rocket, bookmark, tag, funnel, list, layout-grid, ellipsis, ellipsis-vertical, refresh-cw, rotate-ccw, info, circle-alert, circle-help, circle-check, circle-x, mic, volume-2, music, headphones, shopping-cart, credit-card, gift, trending-up, trending-down, chart-column, chart-line, chart-pie, activity, layers, palette, sliders-horizontal, log-in, log-out, wand-sparkles, compass, flask-conical.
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
  <Group id="icon" scale={size / 24}>
    <Group id="box" x={-12} y={-12}>
      <Group id="bot" when={index !== 0 ? index === 1 : name === 'bot'}>
        <Path id="bot-0" d="M12 8V4H8" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="bot-1"
          d="M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="bot-2" d="M2 14h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="bot-3" d="M20 14h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="bot-4" d="M15 13v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="bot-5" d="M9 13v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="folder" when={index !== 0 ? index === 2 : name === 'folder'}>
        <Path
          id="folder-0"
          d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="send" when={index !== 0 ? index === 3 : name === 'send'}>
        <Path
          id="send-0"
          d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="send-1" d="m21.854 2.147-10.94 10.939" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="server" when={index !== 0 ? index === 4 : name === 'server'}>
        <Path
          id="server-0"
          d="M4 2h16a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-4a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="server-1"
          d="M4 14h16a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-4a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="server-2" d="M6 6L6.01 6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="server-3" d="M6 18L6.01 18" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="terminal" when={index !== 0 ? index === 5 : name === 'terminal'}>
        <Path id="terminal-0" d="M12 19h8" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="terminal-1" d="m4 17 6-6-6-6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="thumbs-up" when={index !== 0 ? index === 6 : name === 'thumbs-up'}>
        <Path
          id="thumbs-up-0"
          d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="thumbs-up-1" d="M7 10v12" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="thumbs-down" when={index !== 0 ? index === 7 : name === 'thumbs-down'}>
        <Path
          id="thumbs-down-0"
          d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="thumbs-down-1" d="M17 14V2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="x" when={index !== 0 ? index === 8 : name === 'x'}>
        <Path id="x-0" d="M18 6 6 18" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="x-1" d="m6 6 12 12" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="check" when={index !== 0 ? index === 9 : name === 'check'}>
        <Path id="check-0" d="M20 6 9 17l-5-5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="plus" when={index !== 0 ? index === 10 : name === 'plus'}>
        <Path id="plus-0" d="M5 12h14" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="plus-1" d="M12 5v14" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="minus" when={index !== 0 ? index === 11 : name === 'minus'}>
        <Path id="minus-0" d="M5 12h14" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="search" when={index !== 0 ? index === 12 : name === 'search'}>
        <Path id="search-0" d="m21 21-4.34-4.34" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="search-1" d="M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="settings" when={index !== 0 ? index === 13 : name === 'settings'}>
        <Path
          id="settings-0"
          d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="settings-1" d="M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="house" when={index !== 0 ? index === 14 : name === 'house'}>
        <Path
          id="house-0"
          d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="house-1"
          d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="menu" when={index !== 0 ? index === 15 : name === 'menu'}>
        <Path id="menu-0" d="M4 5h16" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="menu-1" d="M4 12h16" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="menu-2" d="M4 19h16" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="chevron-down" when={index !== 0 ? index === 16 : name === 'chevron-down'}>
        <Path id="chevron-down-0" d="m6 9 6 6 6-6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="chevron-up" when={index !== 0 ? index === 17 : name === 'chevron-up'}>
        <Path id="chevron-up-0" d="m18 15-6-6-6 6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="chevron-left" when={index !== 0 ? index === 18 : name === 'chevron-left'}>
        <Path id="chevron-left-0" d="m15 18-6-6 6-6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="chevron-right" when={index !== 0 ? index === 19 : name === 'chevron-right'}>
        <Path id="chevron-right-0" d="m9 18 6-6-6-6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="arrow-left" when={index !== 0 ? index === 20 : name === 'arrow-left'}>
        <Path id="arrow-left-0" d="m12 19-7-7 7-7" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="arrow-left-1" d="M19 12H5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="arrow-right" when={index !== 0 ? index === 21 : name === 'arrow-right'}>
        <Path id="arrow-right-0" d="M5 12h14" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="arrow-right-1" d="m12 5 7 7-7 7" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="arrow-up" when={index !== 0 ? index === 22 : name === 'arrow-up'}>
        <Path id="arrow-up-0" d="m5 12 7-7 7 7" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="arrow-up-1" d="M12 19V5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="arrow-down" when={index !== 0 ? index === 23 : name === 'arrow-down'}>
        <Path id="arrow-down-0" d="M12 5v14" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="arrow-down-1" d="m19 12-7 7-7-7" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="star" when={index !== 0 ? index === 24 : name === 'star'}>
        <Path
          id="star-0"
          d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="heart" when={index !== 0 ? index === 25 : name === 'heart'}>
        <Path
          id="heart-0"
          d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="share" when={index !== 0 ? index === 26 : name === 'share'}>
        <Path id="share-0" d="M12 2v13" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="share-1" d="m16 6-4-4-4 4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="share-2"
          d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="share-2" when={index !== 0 ? index === 27 : name === 'share-2'}>
        <Path id="share-2-0" d="M15 5a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="share-2-1" d="M3 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="share-2-2" d="M15 19a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="share-2-3" d="M8.59 13.51L15.42 17.49" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="share-2-4" d="M15.41 6.51L8.59 10.49" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="bell" when={index !== 0 ? index === 28 : name === 'bell'}>
        <Path id="bell-0" d="M10.268 21a2 2 0 0 0 3.464 0" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="bell-1"
          d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="mail" when={index !== 0 ? index === 29 : name === 'mail'}>
        <Path id="mail-0" d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="mail-1"
          d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="message-circle" when={index !== 0 ? index === 30 : name === 'message-circle'}>
        <Path
          id="message-circle-0"
          d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="message-square" when={index !== 0 ? index === 31 : name === 'message-square'}>
        <Path
          id="message-square-0"
          d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="user" when={index !== 0 ? index === 32 : name === 'user'}>
        <Path
          id="user-0"
          d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="user-1" d="M8 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="users" when={index !== 0 ? index === 33 : name === 'users'}>
        <Path
          id="users-0"
          d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="users-1" d="M16 3.128a4 4 0 0 1 0 7.744" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="users-2" d="M22 21v-2a4 4 0 0 0-3-3.87" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="users-3" d="M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="camera" when={index !== 0 ? index === 34 : name === 'camera'}>
        <Path
          id="camera-0"
          d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="camera-1" d="M9 13a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="image" when={index !== 0 ? index === 35 : name === 'image'}>
        <Path
          id="image-0"
          d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="image-1" d="M7 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="image-2"
          d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="video" when={index !== 0 ? index === 36 : name === 'video'}>
        <Path
          id="video-0"
          d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="video-1"
          d="M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="play" when={index !== 0 ? index === 37 : name === 'play'}>
        <Path
          id="play-0"
          d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="pause" when={index !== 0 ? index === 38 : name === 'pause'}>
        <Path
          id="pause-0"
          d="M15 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="pause-1"
          d="M6 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="square" when={index !== 0 ? index === 39 : name === 'square'}>
        <Path
          id="square-0"
          d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="circle" when={index !== 0 ? index === 40 : name === 'circle'}>
        <Path
          id="circle-0"
          d="M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="trash-2" when={index !== 0 ? index === 41 : name === 'trash-2'}>
        <Path id="trash-2-0" d="M10 11v6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="trash-2-1" d="M14 11v6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="trash-2-2"
          d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="trash-2-3" d="M3 6h18" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="trash-2-4"
          d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="pencil" when={index !== 0 ? index === 42 : name === 'pencil'}>
        <Path
          id="pencil-0"
          d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="pencil-1" d="m15 5 4 4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="copy" when={index !== 0 ? index === 43 : name === 'copy'}>
        <Path
          id="copy-0"
          d="M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="copy-1"
          d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="download" when={index !== 0 ? index === 44 : name === 'download'}>
        <Path id="download-0" d="M12 15V3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="download-1"
          d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="download-2" d="m7 10 5 5 5-5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="upload" when={index !== 0 ? index === 45 : name === 'upload'}>
        <Path id="upload-0" d="M12 3v12" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="upload-1" d="m17 8-5-5-5 5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="upload-2"
          d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="link" when={index !== 0 ? index === 46 : name === 'link'}>
        <Path
          id="link-0"
          d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="link-1"
          d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="external-link" when={index !== 0 ? index === 47 : name === 'external-link'}>
        <Path id="external-link-0" d="M15 3h6v6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="external-link-1" d="M10 14 21 3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="external-link-2"
          d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="lock" when={index !== 0 ? index === 48 : name === 'lock'}>
        <Path
          id="lock-0"
          d="M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-7a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="lock-1" d="M7 11V7a5 5 0 0 1 10 0v4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="lock-open" when={index !== 0 ? index === 49 : name === 'lock-open'}>
        <Path
          id="lock-open-0"
          d="M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-7a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="lock-open-1" d="M7 11V7a5 5 0 0 1 9.9-1" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="eye" when={index !== 0 ? index === 50 : name === 'eye'}>
        <Path
          id="eye-0"
          d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="eye-1" d="M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="eye-off" when={index !== 0 ? index === 51 : name === 'eye-off'}>
        <Path
          id="eye-off-0"
          d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="eye-off-1" d="M14.084 14.158a3 3 0 0 1-4.242-4.242" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="eye-off-2"
          d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="eye-off-3" d="m2 2 20 20" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="calendar" when={index !== 0 ? index === 52 : name === 'calendar'}>
        <Path id="calendar-0" d="M8 2v3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="calendar-1" d="M16 2v3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="calendar-2"
          d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="calendar-3" d="M3 9h18" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="clock" when={index !== 0 ? index === 53 : name === 'clock'}>
        <Path
          id="clock-0"
          d="M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="clock-1" d="M12 6v6l4 2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="map-pin" when={index !== 0 ? index === 54 : name === 'map-pin'}>
        <Path
          id="map-pin-0"
          d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="map-pin-1" d="M9 10a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="phone" when={index !== 0 ? index === 55 : name === 'phone'}>
        <Path
          id="phone-0"
          d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="globe" when={index !== 0 ? index === 56 : name === 'globe'}>
        <Path
          id="globe-0"
          d="M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="globe-1"
          d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="globe-2" d="M2 12h20" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="file" when={index !== 0 ? index === 57 : name === 'file'}>
        <Path
          id="file-0"
          d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="file-1" d="M14 2v5a1 1 0 0 0 1 1h5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="file-text" when={index !== 0 ? index === 58 : name === 'file-text'}>
        <Path
          id="file-text-0"
          d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="file-text-1" d="M14 2v5a1 1 0 0 0 1 1h5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="file-text-2" d="M10 9H8" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="file-text-3" d="M16 13H8" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="file-text-4" d="M16 17H8" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="folder-open" when={index !== 0 ? index === 59 : name === 'folder-open'}>
        <Path
          id="folder-open-0"
          d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="code" when={index !== 0 ? index === 60 : name === 'code'}>
        <Path id="code-0" d="m16 18 6-6-6-6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="code-1" d="m8 6-6 6 6 6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="git-branch" when={index !== 0 ? index === 61 : name === 'git-branch'}>
        <Path id="git-branch-0" d="M15 6a9 9 0 0 0-9 9V3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="git-branch-1"
          d="M15 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="git-branch-2"
          d="M3 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="git-pull-request" when={index !== 0 ? index === 62 : name === 'git-pull-request'}>
        <Path
          id="git-pull-request-0"
          d="M15 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="git-pull-request-1"
          d="M3 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="git-pull-request-2" d="M13 6h3a2 2 0 0 1 2 2v7" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="git-pull-request-3" d="M6 9L6 21" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="cpu" when={index !== 0 ? index === 63 : name === 'cpu'}>
        <Path id="cpu-0" d="M12 20v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-1" d="M12 2v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-2" d="M17 20v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-3" d="M17 2v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-4" d="M2 12h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-5" d="M2 17h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-6" d="M2 7h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-7" d="M20 12h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-8" d="M20 17h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-9" d="M20 7h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-10" d="M7 20v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="cpu-11" d="M7 2v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="cpu-12"
          d="M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="cpu-13"
          d="M9 8h6a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="database" when={index !== 0 ? index === 64 : name === 'database'}>
        <Path
          id="database-0"
          d="M3 5a9 3 0 1 0 18 0a9 3 0 1 0 -18 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="database-1" d="M3 5V19A9 3 0 0 0 21 19V5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="database-2" d="M3 12A9 3 0 0 0 21 12" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="cloud" when={index !== 0 ? index === 65 : name === 'cloud'}>
        <Path
          id="cloud-0"
          d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="wifi" when={index !== 0 ? index === 66 : name === 'wifi'}>
        <Path id="wifi-0" d="M12 20h.01" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="wifi-1" d="M2 8.82a15 15 0 0 1 20 0" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="wifi-2" d="M5 12.859a10 10 0 0 1 14 0" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="wifi-3" d="M8.5 16.429a5 5 0 0 1 7 0" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="sun" when={index !== 0 ? index === 67 : name === 'sun'}>
        <Path id="sun-0" d="M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sun-1" d="M12 2v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sun-2" d="M12 20v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sun-3" d="m4.93 4.93 1.41 1.41" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sun-4" d="m17.66 17.66 1.41 1.41" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sun-5" d="M2 12h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sun-6" d="M20 12h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sun-7" d="m6.34 17.66-1.41 1.41" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sun-8" d="m19.07 4.93-1.41 1.41" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="moon" when={index !== 0 ? index === 68 : name === 'moon'}>
        <Path
          id="moon-0"
          d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="zap" when={index !== 0 ? index === 69 : name === 'zap'}>
        <Path
          id="zap-0"
          d="M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="sparkles" when={index !== 0 ? index === 70 : name === 'sparkles'}>
        <Path
          id="sparkles-0"
          d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="sparkles-1" d="M20 2v4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sparkles-2" d="M22 4h-4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sparkles-3" d="M2 20a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="rocket" when={index !== 0 ? index === 71 : name === 'rocket'}>
        <Path
          id="rocket-0"
          d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="rocket-1"
          d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="rocket-2"
          d="M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="rocket-3"
          d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="bookmark" when={index !== 0 ? index === 72 : name === 'bookmark'}>
        <Path
          id="bookmark-0"
          d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="tag" when={index !== 0 ? index === 73 : name === 'tag'}>
        <Path
          id="tag-0"
          d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="tag-1"
          d="M7 7.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="funnel" when={index !== 0 ? index === 74 : name === 'funnel'}>
        <Path
          id="funnel-0"
          d="M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="list" when={index !== 0 ? index === 75 : name === 'list'}>
        <Path id="list-0" d="M3 5h.01" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="list-1" d="M3 12h.01" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="list-2" d="M3 19h.01" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="list-3" d="M8 5h13" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="list-4" d="M8 12h13" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="list-5" d="M8 19h13" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="layout-grid" when={index !== 0 ? index === 76 : name === 'layout-grid'}>
        <Path
          id="layout-grid-0"
          d="M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="layout-grid-1"
          d="M15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="layout-grid-2"
          d="M15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="layout-grid-3"
          d="M4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="ellipsis" when={index !== 0 ? index === 77 : name === 'ellipsis'}>
        <Path
          id="ellipsis-0"
          d="M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="ellipsis-1"
          d="M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="ellipsis-2" d="M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="ellipsis-vertical" when={index !== 0 ? index === 78 : name === 'ellipsis-vertical'}>
        <Path
          id="ellipsis-vertical-0"
          d="M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="ellipsis-vertical-1"
          d="M11 5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="ellipsis-vertical-2"
          d="M11 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="refresh-cw" when={index !== 0 ? index === 79 : name === 'refresh-cw'}>
        <Path
          id="refresh-cw-0"
          d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="refresh-cw-1" d="M21 3v5h-5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="refresh-cw-2"
          d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="refresh-cw-3" d="M8 16H3v5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="rotate-ccw" when={index !== 0 ? index === 80 : name === 'rotate-ccw'}>
        <Path
          id="rotate-ccw-0"
          d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="rotate-ccw-1" d="M3 3v5h5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="info" when={index !== 0 ? index === 81 : name === 'info'}>
        <Path
          id="info-0"
          d="M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="info-1" d="M12 16v-4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="info-2" d="M12 8h.01" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="circle-alert" when={index !== 0 ? index === 82 : name === 'circle-alert'}>
        <Path
          id="circle-alert-0"
          d="M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="circle-alert-1" d="M12 8L12 12" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="circle-alert-2" d="M12 16L12.01 16" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="circle-help" when={index !== 0 ? index === 83 : name === 'circle-help'}>
        <Path
          id="circle-help-0"
          d="M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="circle-help-1"
          d="M9 9.5a3 2.5 0 016 0c0 2-2 2-3 3.5"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="circle-help-2" d="M12 17h.01" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="circle-check" when={index !== 0 ? index === 84 : name === 'circle-check'}>
        <Path
          id="circle-check-0"
          d="M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="circle-check-1" d="m16 9-5.5 5.5L8 12" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="circle-x" when={index !== 0 ? index === 85 : name === 'circle-x'}>
        <Path
          id="circle-x-0"
          d="M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="circle-x-1" d="m15 9-6 6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="circle-x-2" d="m9 9 6 6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="mic" when={index !== 0 ? index === 86 : name === 'mic'}>
        <Path id="mic-0" d="M12 19v3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="mic-1" d="M19 10v2a7 7 0 0 1-14 0v-2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="mic-2"
          d="M12 2h0a3 3 0 0 1 3 3v7a3 3 0 0 1 -3 3h0a3 3 0 0 1 -3 -3v-7a3 3 0 0 1 3 -3Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="volume-2" when={index !== 0 ? index === 87 : name === 'volume-2'}>
        <Path
          id="volume-2-0"
          d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="volume-2-1" d="M16 9a5 5 0 0 1 0 6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="volume-2-2" d="M19.364 18.364a9 9 0 0 0 0-12.728" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="music" when={index !== 0 ? index === 88 : name === 'music'}>
        <Path
          id="music-0"
          d="M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="music-1" d="M15 16a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="music-2" d="M3 19a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="headphones" when={index !== 0 ? index === 89 : name === 'headphones'}>
        <Path
          id="headphones-0"
          d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="shopping-cart" when={index !== 0 ? index === 90 : name === 'shopping-cart'}>
        <Path
          id="shopping-cart-0"
          d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="shopping-cart-1"
          d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="shopping-cart-2"
          d="M16 20a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="shopping-cart-3"
          d="M6 20a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="credit-card" when={index !== 0 ? index === 91 : name === 'credit-card'}>
        <Path
          id="credit-card-0"
          d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="credit-card-1" d="M2 10L22 10" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="credit-card-2" d="M6 14h2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="gift" when={index !== 0 ? index === 92 : name === 'gift'}>
        <Path id="gift-0" d="M12 7v14" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="gift-1"
          d="M20 11v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="gift-2"
          d="M7.5 7a1 1 0 0 1 0-5A4.8 8 0 0 1 12 7a4.8 8 0 0 1 4.5-5 1 1 0 0 1 0 5"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="gift-3"
          d="M4 7h16a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="trending-up" when={index !== 0 ? index === 93 : name === 'trending-up'}>
        <Path id="trending-up-0" d="M16 7h6v6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="trending-up-1" d="m22 7-8.5 8.5-5-5L2 17" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="trending-down" when={index !== 0 ? index === 94 : name === 'trending-down'}>
        <Path id="trending-down-0" d="M16 17h6v-6" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="trending-down-1" d="m22 17-8.5-8.5-5 5L2 7" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="chart-column" when={index !== 0 ? index === 95 : name === 'chart-column'}>
        <Path id="chart-column-0" d="M3 3v16a2 2 0 0 0 2 2h16" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="chart-column-1" d="M18 17V9" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="chart-column-2" d="M13 17V5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="chart-column-3" d="M8 17v-3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="chart-line" when={index !== 0 ? index === 96 : name === 'chart-line'}>
        <Path id="chart-line-0" d="M3 3v16a2 2 0 0 0 2 2h16" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="chart-line-1" d="m19 9-5 5-4-4-3 3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="chart-pie" when={index !== 0 ? index === 97 : name === 'chart-pie'}>
        <Path
          id="chart-pie-0"
          d="M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="chart-pie-1" d="M21.21 15.89A10 10 0 1 1 8 2.83" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="activity" when={index !== 0 ? index === 98 : name === 'activity'}>
        <Path
          id="activity-0"
          d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="layers" when={index !== 0 ? index === 99 : name === 'layers'}>
        <Path
          id="layers-0"
          d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="layers-1"
          d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="layers-2"
          d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="palette" when={index !== 0 ? index === 100 : name === 'palette'}>
        <Path
          id="palette-0"
          d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="palette-1"
          d="M13 6.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="palette-2"
          d="M17 10.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="palette-3"
          d="M6 12.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="palette-4"
          d="M8 7.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="sliders-horizontal" when={index !== 0 ? index === 101 : name === 'sliders-horizontal'}>
        <Path id="sliders-horizontal-0" d="M10 5H3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sliders-horizontal-1" d="M12 19H3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sliders-horizontal-2" d="M14 3v4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sliders-horizontal-3" d="M16 17v4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sliders-horizontal-4" d="M21 12h-9" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sliders-horizontal-5" d="M21 19h-5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sliders-horizontal-6" d="M21 5h-7" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sliders-horizontal-7" d="M8 10v4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="sliders-horizontal-8" d="M8 12H3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="log-in" when={index !== 0 ? index === 102 : name === 'log-in'}>
        <Path id="log-in-0" d="m10 17 5-5-5-5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="log-in-1" d="M15 12H3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="log-in-2"
          d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="log-out" when={index !== 0 ? index === 103 : name === 'log-out'}>
        <Path id="log-out-0" d="m16 17 5-5-5-5" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="log-out-1" d="M21 12H9" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path
          id="log-out-2"
          d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="wand-sparkles" when={index !== 0 ? index === 104 : name === 'wand-sparkles'}>
        <Path
          id="wand-sparkles-0"
          d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="wand-sparkles-1" d="m14 7 3 3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="wand-sparkles-2" d="M5 6v4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="wand-sparkles-3" d="M19 14v4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="wand-sparkles-4" d="M10 2v2" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="wand-sparkles-5" d="M7 8H3" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="wand-sparkles-6" d="M21 16h-4" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="wand-sparkles-7" d="M11 3H9" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
      <Group id="compass" when={index !== 0 ? index === 105 : name === 'compass'}>
        <Path
          id="compass-0"
          d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path
          id="compass-1"
          d="M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
      <Group id="flask-conical" when={index !== 0 ? index === 106 : name === 'flask-conical'}>
        <Path
          id="flask-conical-0"
          d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2"
          fill="transparent"
          stroke={color}
          strokeWidth={stroke}
          lineCap="round"
          lineJoin="round"
        />
        <Path id="flask-conical-1" d="M6.453 15h11.094" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
        <Path id="flask-conical-2" d="M8.5 2h7" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />
      </Group>
    </Group>
  </Group>
);
