// What the palette keeps of what was opened lately, per project (palette.tsx writes and reads it back).
import type { El } from './palette-results';

/** How many opened things a project keeps on this computer. */
export const RECENT_MAX = 50;

/** What an element opened lately keeps: enough to draw its row while nothing is typed. */
export const keptOf = (e: El): El => ({
  composition: e.composition,
  id: e.id,
  ...(e.name ? { name: e.name } : {}),
  ...(e.type ? { type: e.type } : {}),
  ...(e.shows ? { shows: e.shows } : {}),
  ...(e.group ? { group: e.group } : {}),
  ...(e.in ? { in: e.in } : {}),
  ...(e.file ? { file: e.file } : {}),
  ...(e.time ? { time: e.time } : {}),
  ...(e.text ? { text: e.text } : {}),
});

/** What was kept: { keys, elements }, or a list of keys alone. */
export function readRecent(v: string | null): { keys: string[]; elements: Record<string, El> } {
  try {
    const got = JSON.parse(v ?? '[]') as unknown;
    const keys = (Array.isArray(got) ? got : ((got as { keys?: unknown })?.keys ?? [])) as unknown[];
    const elements = (!Array.isArray(got) && (got as { elements?: Record<string, El> })?.elements) || {};
    return { keys: keys.filter((k): k is string => typeof k === 'string').slice(0, RECENT_MAX), elements };
  } catch {
    return { keys: [], elements: {} };
  }
}
