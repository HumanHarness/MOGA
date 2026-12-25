// The frame rate of what is on screen, for clocks, ticks and steps that count frames.
import { scopedComputed } from '../scope';
import { timeline } from '../store';
import { tsxFormat } from './tsx-open';

/** The frame rate of what is on screen: the composition (one in TSX by its own `fps`), else 30. */
export const frameRate = scopedComputed(() => timeline()?.fps || tsxFormat()?.fps || 30);
