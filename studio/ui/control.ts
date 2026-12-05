// The heights controls share, so a field and the controls beside it line up: a small control (32), the usual field or
// button (40), and a search bar on its own (48).
export type ControlSize = 'sm' | 'md' | 'lg';
export const CONTROL_HEIGHT: Record<ControlSize, string> = { sm: 'h-8', md: 'h-10', lg: 'h-12' };
