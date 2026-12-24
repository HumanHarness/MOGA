/** Priority classes, most pressing first (docs/decisions/resources.md#classes). */
export const CLASSES = ['now', 'ahead', 'asked', 'later', 'upkeep'] as const;
export type MemoryClass = (typeof CLASSES)[number];
