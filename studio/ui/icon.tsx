// The one icon component: Lucide SVGs tinted from a theme token.
import { Image, token } from 'nsh';
import { ICONS, type IconName } from './icons';
import type { Label } from './labels';

export type Tone =
  | 'foreground'
  | 'background'
  | 'muted-foreground'
  | 'primary'
  | 'primary-foreground'
  | 'on-primary-container'
  | 'secondary-foreground'
  | 'on-secondary-container'
  | 'good-foreground'
  | 'bad-foreground'
  | 'good'
  | 'bad'
  | 'good-strong'
  | 'destructive'
  | 'destructive-foreground'
  | 'on-tertiary'
  | 'inverse-on-surface'
  | 'on-tertiary-container'
  | `label-${Label}`
  | `on-label-${Label}-container`
  | `param-${Label}`
  | `on-param-${Label}-container`;

export function Icon(props: { name: IconName; size?: 10 | 12 | 14 | 16 | 18 | 20 | 22 | 24; tone?: Tone }) {
  const size = props.size ?? 20;
  return <Image src={ICONS[props.name]} style={{ width: size, height: size, tintColor: token(props.tone ?? 'foreground') }} />;
}
export type { IconName };
