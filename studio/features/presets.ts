// The project's presets as the Studio lists them (graph-presets.tsx): their files' names, and the list for the layer the
// graph view shows, read again when a preset came in from elsewhere in the window (a layer's menu, an imported file).
import { op } from '../api';
import { here, scoped, type Win } from '../scope';

export type Fits = { fits: boolean; ports: Record<string, { type: string; candidates: string[] }> } | { why: string };
export type Preset = { path: string; id: string; ports: Record<string, string> | null; why?: string; problems: string[]; fits?: Fits };
type Listed = { path: string; layer: string; rows: Preset[] | null; error?: string };

/** What the graph view's list shows, and for which layer; null while it is closed. */
export const presetList = scoped<Listed | null>(null);

/** Reads the presets, and whether each fits `layer` of the composition at `path`. */
export async function listPresets(path: string, layer: string, w: Win = here()) {
  const list = presetList.of(w);
  const asked = { path, layer, rows: list()?.rows ?? null };
  list.set(asked);
  const got = await op<{ presets: Preset[] }>('list_presets', { path, layer }, w).then(
    (r) => ({ rows: r.presets }),
    (e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }),
  );
  if (list() === asked) list.set({ ...asked, ...got });
}

/** A preset came into the project: the list, where it is open, shows it. */
export function presetsChanged(w: Win = here()) {
  const open = presetList.of(w)();
  if (open) void listPresets(open.path, open.layer, w);
}

/** A preset's name: a letter or digit, then letters, digits, - or _ (ops/tsx-presets.ts). */
export const PRESET_NAME = /^[A-Za-z0-9][\w-]*$/;
export const presetPath = (name: string) => `presets/${name}.layer.tsx`;
/** Its file's name, whether the project's own or in a package. */
export const nameOf = (path: string) =>
  path
    .split('/')
    .pop()!
    .replace(/\.layer\.tsx$/, '');
/** What it is called in a list: one in a package with the package's name. */
export const titleOf = (path: string) => (path.startsWith('packages/') ? `${nameOf(path)} · ${path.split('/').slice(1, 3).join('/')}` : nameOf(path));
