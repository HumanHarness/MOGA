// The Node runner shares only the blank tab's API. Its implementation needs Vite's browser modules.
type Files = Record<string, string | null>;
export type MirrorTab = {
  exercise(seed: number, tab: string): Promise<Files>;
  /** In a worker: files made straight in storage (made-exercise.ts). */
  makeFiles(seed: number): Promise<{ steps: number; seen: string[] }>;
  /** In a worker: one of two tabs that share large files (shared-exercise.ts). */
  openShared(): Promise<void>;
  makeShared(name: string, mib: number, fill: number): Promise<void>;
  askedMidway(name: string): Promise<{ wrote: string[]; now: Awaited<ReturnType<MirrorTab['sharedNow']>> }>;
  shareFiles(seed: number): Promise<string[]>;
  heardMidway(): Promise<{ saved: boolean; own: string }>;
  tellShared(): Promise<void>;
  sharedNow(): Promise<{ here: Record<string, string>; stored: Record<string, string>; inMemory: string[]; unsaved: boolean }>;
  deletedWaiting(): Promise<{ how: string; stored: string[] }>;
  deletionTest(): Promise<string>;
  madeAgain(): Promise<Record<string, string>[]>;
  /** In a worker, where a handle can hold a file. */
  heldInTheWay(): Promise<{ held: Record<string, string>; waiting: string[]; unsaved: boolean; after: Record<string, string>; saved: boolean }>;
  reopen(names: string[]): Promise<Files>;
};
