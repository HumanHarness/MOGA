// The Node runner shares only the blank tab's API. Its implementation needs Vite's browser modules.
type Files = Record<string, string | null>;
export type MirrorTab = {
  exercise(seed: number, tab: string): Promise<Files>;
  /** In a worker: files made straight in storage (made-exercise.ts). */
  makeFiles(seed: number): Promise<{ steps: number; seen: string[] }>;
  deletionTest(): Promise<string>;
  madeAgain(): Promise<Record<string, string>[]>;
  reopen(names: string[]): Promise<Files>;
};
