// What closing the last window does (docs/decisions/shared-serve.md#tray). While an export runs here, or an agent, a
// reply, a job or a project with unsent changes needs the serve, the app stays with its interface unloaded, and quits
// by itself once that is over; with nothing being done it quits. On a Mac an app stays without a window anyway, so
// nothing here quits it. The rule alone, so a test can walk it (test/last-window-monkey.test.ts) and
// formal/shared-serve/Tray.tla stands for it; ./tray.tsx gives it the app.

/** What the serve is being used for, as it answers (server/shared-serve.ts). */
export type Work = {
  /** agents connected over MCP */
  agents: number;
  /** replies, renders, transcriptions and downloads at work, this app's exports among them */
  jobs: number;
  /** projects with changes on their way to their room */
  unsent: number;
};
export type Why = 'export' | 'work';

export type AppHost = {
  /** The system keeps an app without a window (a Mac's Dock). */
  dock: boolean;
  /** Project windows open. */
  windows(): number;
  /** Videos this app is still to export: the app gives them to the serve one after another, so they end with it. */
  exports(): number;
  /** Null when no serve answers. */
  work(): Promise<Work | null>;
  /** Whether the app stays when its last window closes. */
  stay(on: boolean): void;
  /** Tells the person the app is still there, and why. */
  say(why: Why): void;
  /** Asks whether to quit and lose the exports. */
  ask(): Promise<boolean>;
  quit(): void;
};

/** Looks in a row that no serve answers before there is taken to be none: another starts in that time. */
const SILENT = 15;

export function lastWindow(app: AppHost) {
  let silent = 0;
  let asking = false;
  const why = (w: Work | null): Why | null => (app.exports() ? 'export' : w && (w.agents || w.jobs || w.unsent) ? 'work' : null);
  return {
    /** A window is to close: `open` says whether it still is, `close` closes it. */
    async close(open: () => boolean, close: () => void): Promise<void> {
      if (app.windows() > 1) return close();
      const w = await app.work();
      if (!open()) return;
      // another may have opened while the serve was asked
      const kept = app.windows() > 1 ? null : why(w);
      app.stay(!!kept);
      silent = 0;
      close();
      if (kept && !app.dock) app.say(kept);
    },
    /** Every so often while no window is open. */
    async look(): Promise<void> {
      if (app.dock || app.windows()) return;
      const w = await app.work();
      silent = w ? 0 : silent + 1;
      if (app.windows() || asking) return;
      if (!why(w) && (w || silent >= SILENT)) app.quit();
    },
    /** The person asked to quit. False when they would rather not. */
    async quit(): Promise<boolean> {
      if (asking) return false;
      if (!app.windows() && app.exports()) {
        asking = true;
        const sure = await app.ask().finally(() => (asking = false));
        if (!sure) return false;
      }
      app.quit();
      return true;
    },
  };
}
