import { scoped } from '../scope';
import type { CacheStrip } from './cache-strip';

export const cacheStrip = scoped<{ project: string; composition: string; value: CacheStrip } | null>(null);
