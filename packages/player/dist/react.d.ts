import type { CSSProperties, ReactElement } from 'react';
import type { MountOptions, Player, Schema } from './player.js';
export type MotionDef = { tag: string; schema: Schema; mount(host: HTMLElement, o?: MountOptions): Player };
export type MotionProps = MountOptions & {
  motion: MotionDef; time?: number; frame?: number; playing?: boolean;
  onPlayer?: (p: Player | null) => void; className?: string; style?: CSSProperties;
};
export declare function Motion(p: MotionProps): ReactElement;
