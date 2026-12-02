// Where MOGA's people are: the maker's X, the Discord server, the Bilibili space and the QQ group. Settings shows them
// as a row of marks at the foot of its sections and a page of its own; trymoga.app lists the same. No NSH here, so the
// tests read it too. A QQ group has no web address, so it carries its number for copying instead of a link.
import type { PlatformMark } from './ui/platforms';

export type Social = {
  id: 'x' | 'discord' | 'bilibili' | 'qq';
  mark: PlatformMark;
  /** What the row says under the name: the handle, the invite, the space, or the group's number. */
  handle: string;
  /** Opened in the browser; a QQ group has none and is copied instead. */
  url?: string;
  /** Copied to the clipboard (the QQ group's number). */
  copy?: string;
};

export const SOCIALS: Social[] = [
  { id: 'x', mark: 'x', handle: '@DoodleBear_Kuma', url: 'https://x.com/DoodleBear_Kuma' },
  { id: 'discord', mark: 'discord', handle: 'discord.gg/RVgbsjwgs9', url: 'https://discord.gg/RVgbsjwgs9' },
  { id: 'bilibili', mark: 'bilibili', handle: 'space.bilibili.com/12236936', url: 'https://space.bilibili.com/12236936' },
  { id: 'qq', mark: 'qq', handle: '768722529', copy: '768722529' },
];
