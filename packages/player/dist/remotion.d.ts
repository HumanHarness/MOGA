import type { ReactElement } from 'react';
import type { MotionProps } from './react.js';
export type MotionClipProps = Omit<MotionProps, 'time' | 'frame' | 'playing' | 'width' | 'height' | 'fps'>;
export declare function MotionClip(p: MotionClipProps): ReactElement;
