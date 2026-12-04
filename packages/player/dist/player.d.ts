// @moga/player 0.1.0: plays a MOGA component outside MOGA (https://trymoga.app). MIT License, (c) 2026 HumanHarness.
// Built from packages/player/player.ts in github.com/humanharness/moga; the spec it follows is docs/motion-spec.md there.
export type Theme = 'light' | 'dark';
export type Token = { type?: string; value: unknown; dark?: unknown };
export type ThemePreset = { name: string; tokens: Record<string, Token>; css?: string };
export type Schema = { title?: string; description?: string; properties: Record<string, { type?: string; default?: unknown }> };
export type Ctx = {
  theme: Theme; fps: number; frame: number; width: number; height: number; duration: number; seed: number;
  random: (i: number) => number; colors: Record<string, string>;
  ease: (ease: unknown, s: number, dur?: number) => number;
  tween: (a: unknown, b: unknown, ease: unknown, s: number, dur?: number) => unknown;
  token: (name: string) => unknown;
  wait: (w: Promise<unknown>) => void;
};
export type ComponentClass = CustomElementConstructor;
export type MountOptions = {
  props?: Record<string, unknown>; width?: number; height?: number; duration?: number; fps?: number;
  theme?: Theme; preset?: ThemePreset; seed?: number; loop?: boolean; fit?: boolean;
};
export type Player = {
  readonly element: HTMLElement;
  seek(t: number): void; frame(n: number): void; play(): void; pause(): void;
  set(o: Pick<MountOptions, 'props' | 'theme' | 'preset' | 'duration' | 'fit'>): void;
  readonly time: number; ready(): Promise<void>; destroy(): void;
};
export declare function defineMotion(tag: string, component: ComponentClass, schema: Schema): {
  tag: string; schema: Schema; mount(host: HTMLElement, o?: MountOptions): Player;
};
export declare function mount(host: HTMLElement, tag: string, component: ComponentClass, schema: Schema, o?: MountOptions): Player;
