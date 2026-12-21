// The keys' state: every preset (presets/keys/*.json), the one chosen per scope and the person's own keys, both kept
// on this device, and the keys an action has in a scope now (key-presets.ts says how they combine; shortcuts.ts binds
// them).
import { keymap, platform, signal, Storage } from 'nsh';
import { t as tr } from 'nsh/i18n';
import MOGA_KEYS from './presets/keys/moga.json';
import RESOLVE_KEYS from './presets/keys/resolve.json';
import PREMIERE_KEYS from './presets/keys/premiere.json';
import AE_KEYS from './presets/keys/aftereffects.json';
import FINALCUT_KEYS from './presets/keys/finalcut.json';
import JIANYING_KEYS from './presets/keys/jianying.json';
import { CHOICES, keysIn, presetOf, migrate, presetKeys, scopesHere, scopesOf, type Preset, type Scope } from './key-presets';
import { graphHere } from './features/graph-tools';
import { rows } from './features/timeline-rows';

/** Every preset by id (presets/keys/<id>.json). */
export const PRESETS: Record<string, Preset> = {
  moga: MOGA_KEYS as Preset,
  resolve: RESOLVE_KEYS as Preset,
  premiere: PREMIERE_KEYS as Preset,
  aftereffects: AE_KEYS as Preset,
  finalcut: FINALCUT_KEYS as Preset,
  jianying: JIANYING_KEYS as Preset,
};
/** The platform the presets' per-platform keys are read for (⌘ in mod's label: a Mac, in a browser too). */
const hereOs = () => ({ web: platform.os === 'web', apple: /⌘/.test(shown('mod+a') ?? '') });

/** The preset `scope` uses now. */
export const presetNow = (scope: Scope) => presetOf(scope, chosen());
/** The preset chosen for each scope that has a choice (CHOICES); the scope's default when none (presetOf). Kept on
 * this device. */
export const chosen = signal<Partial<Record<Scope, string>>>({});
/** The person's own keys, by `scope:action`; '' takes a key away. An action without one has its preset's. */
export const custom = signal<Record<string, string>>({});
void Storage.getItem('moga.keys').then((v) => {
  try {
    if (v) custom.set(migrate(JSON.parse(v), PRESETS.moga!));
  } catch {
    /* a broken entry: the presets' keys */
  }
});
void Storage.getItem('moga.keys.presets').then((v) => {
  try {
    if (v) chosen.set(JSON.parse(v));
  } catch {
    /* a broken entry: MOGA's keys */
  }
});

/** The scopes action `id` has a place in. */
export const scopesOfAction = (id: string) => scopesOf(id, PRESETS.moga!);
/** Where the person is: over the graph view, and on a track composition or a layer composition. */
export const scopesNow = () => scopesHere({ graph: !!graphHere(), tracks: rows()?.layout === 'tracks' });

/** The keys of action `id` in `scope` now; '' when it has none there. */
export const keysAt = (scope: Scope, id: string) => keysIn(scope, id, PRESETS, chosen(), custom(), hereOs()) ?? '';
/** What the chosen preset gives action `id` in `scope` (where its reset goes back to); '' when none. */
export const presetKeysAt = (scope: Scope, id: string) => presetKeys(scope, id, PRESETS, chosen(), hereOs()) ?? '';

/** The keys as this platform writes them (⇧→ on a Mac), or null for one that is not a keystroke. */
export function shown(keys: string): string | null {
  if (!keys) return null;
  try {
    return keymap.label(keys);
  } catch {
    return null;
  }
}
/** Two key texts are one keystroke (`plus` and `=`, `Mod+K` and `mod+k`). */
export const same = (a: string, b: string) => (shown(a) ?? a) === (shown(b) ?? b);

/** Chooses `preset` for `scope`; the person's own keys stay on top. */
export function choosePreset(scope: Scope, preset: string) {
  if (!CHOICES[scope]?.includes(preset)) return;
  const next = { ...chosen(), [scope]: preset };
  if (preset === CHOICES[scope]![0]) delete next[scope];
  chosen.set(next);
  void Storage.setItem('moga.keys.presets', JSON.stringify(next));
}

/** Clears the person's own keys in `scope`: back to the chosen preset's. */
export function resetScope(scope: Scope) {
  const next = Object.fromEntries(Object.entries(custom()).filter(([k]) => !k.startsWith(`${scope}:`)));
  custom.set(next);
  void Storage.setItem('moga.keys', JSON.stringify(next));
}

/** Action `id`'s keys here as this platform writes them (⇧C), for a tooltip; '' when it has none here. */
export function keysHere(id: string): string {
  const has = scopesOfAction(id);
  const s = scopesNow().find((x) => has.includes(x)) ?? has[0];
  return (s && shown(keysAt(s, id))) || '';
}

/** A tooltip names the action even when the person has cleared its keys. */
export function withKeys(label: string, id: string) {
  const keys = keysHere(id);
  return keys ? tr('preview.with_keys', { label, keys }) : label;
}
