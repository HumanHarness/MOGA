// Where each key applies and which preset it comes from (docs/decisions/timeline.md §7.6, #2167). Pure data and
// functions, no NSH: shortcuts.ts binds them, Settings lists them, and test/key-presets.test.ts checks every preset.
//
// A key belongs to a scope: everywhere, track compositions, layer compositions or the graph view. The graph view, when
// it is here, comes first, then the open composition's kind, then everywhere, so one key can do the track action on a
// track composition and the layer action on a layer composition. An action may sit in several scopes with a key in
// each (split is B in both kinds of composition under MOGA's keys, Ctrl/⌘+K on tracks under Premiere's and
// Ctrl/⌘+Shift+D on layers under After Effects').
//
// Presets are data, one JSON file each under presets/keys/: `sections` maps a scope to `{ action: keys }`, `null` where
// the product has no key for it. MOGA's own file lists every action of every scope; another preset covers the scopes it
// names, and an action it leaves out keeps no key there. A person's own keys (`scope:action`) sit on top of the chosen
// preset and survive a switch of preset.

/** One key action (shortcuts.ts ACTIONS). */
/** `repeat`: a held key keeps doing it (stepping), else once per press. `always`: in a text field too (Escape).
 * `over`: before the focused control's own binding of the keys (a text field's Ctrl+= and Ctrl+−). `overClicked`:
 * before the press of a button a click focused (Space plays after a click on a menu button), not one Tab focused.
 * `passThrough`: the page still gets the keys (⌘C still copies text that is selected). */
export type Action = {
  id: string;
  label: string;
  run: () => void;
  repeat?: boolean;
  always?: boolean;
  over?: boolean;
  overClicked?: boolean;
  passThrough?: boolean;
};

export type Scope = 'all' | 'tracks' | 'layers' | 'graph';
/** In the order Settings lists them. */
export const SCOPES: readonly Scope[] = ['all', 'tracks', 'layers', 'graph'];

/** Keys as a preset writes them: one for every platform, or per platform (`mac`: macOS and iOS, also in a browser on a
 * Mac; `web`: in a browser; `other`: the rest), `null` for none. */
export type PresetKeys = string | null | { mac?: string | null; web?: string | null; other: string | null };

export type Preset = {
  name: string;
  /** Where its keys were read. */
  source?: string;
  /** Why a key departs from the product's own, by action. */
  notes?: Record<string, string>;
  /** Keys it takes, in the scopes it covers, from an action that has them everywhere (Premiere's Ctrl/⌘+K splits a
   * clip on a track composition, where everywhere else it opens the palette). */
  over?: string[];
  sections: Partial<Record<Scope, Record<string, PresetKeys>>>;
};

/** The presets a scope can choose from, its default first. Scopes not listed keep MOGA's. */
export const CHOICES: Partial<Record<Scope, readonly string[]>> = {
  tracks: ['jianying', 'moga', 'premiere', 'resolve', 'finalcut'],
  layers: ['moga', 'aftereffects'],
};
/** The preset a scope has until one is chosen: 剪映's on track compositions, the editor most people come from, so no
 * key there is one MOGA made up; MOGA's elsewhere. */
export const presetOf = (scope: Scope, chosen: Partial<Record<Scope, string>>) => chosen[scope] ?? CHOICES[scope]?.[0] ?? 'moga';

/** Where the person is, for which scope's key wins. */
export type Where = { graph: boolean; tracks: boolean };

/** The scopes that apply here, first the one whose key wins. */
export const scopesHere = (w: Where): Scope[] => [...(w.graph ? (['graph'] as const) : []), w.tracks ? 'tracks' : 'layers', 'all'];

/** The platform a preset's per-platform keys are read for. */
export type Os = { web: boolean; apple: boolean };

/** One preset entry's keys on this platform; undefined when the preset does not list the action. */
export function keysOn(k: PresetKeys | undefined, os: Os): string | null | undefined {
  if (k === undefined || k === null || typeof k === 'string') return k;
  if (os.web && k.web !== undefined) return k.web;
  if (os.apple && k.mac !== undefined) return k.mac;
  return k.other;
}

/** Writes keys the one way: lower case, no spaces (`Mod + K` is `mod+k`). */
export const normal = (keys: string) => keys.trim().toLowerCase().replace(/\s+/g, '');

/** A person's own key for `action` in `scope`, as stored. */
export const slot = (scope: Scope, action: string) => `${scope}:${action}`;

/** The keys `action` has in `scope`: the person's own, else the chosen preset's, else none. Under a preset other than
 * MOGA an action the preset does not list has no key. */
export function keysIn(
  scope: Scope,
  action: string,
  presets: Record<string, Preset>,
  chosen: Partial<Record<Scope, string>>,
  own: Record<string, string>,
  os: Os,
): string | null {
  const mine = own[slot(scope, action)];
  if (mine !== undefined) return mine || null;
  return presetKeys(scope, action, presets, chosen, os);
}

/** The keys the chosen preset gives `action` in `scope` (what "reset" goes back to). */
export function presetKeys(scope: Scope, action: string, presets: Record<string, Preset>, chosen: Partial<Record<Scope, string>>, os: Os) {
  const id = presetOf(scope, chosen);
  const p = presets[id]?.sections[scope] ? presets[id] : presets.moga;
  return keysOn(p?.sections[scope]?.[action], os) ?? null;
}

/** Whether the preset chosen for `scope` takes `keys` there from everywhere (Preset.over). */
export function takes(
  scope: Scope,
  keys: string,
  presets: Record<string, Preset>,
  chosen: Partial<Record<Scope, string>>,
  same: (a: string, b: string) => boolean,
) {
  const p = presets[presetOf(scope, chosen)];
  return !!p?.sections[scope] && !!p.over?.some((k) => same(k, keys));
}

/** The scopes an action has a place in (MOGA's file lists every action of every scope). */
export function scopesOf(action: string, moga: Preset): Scope[] {
  return SCOPES.filter((s) => moga.sections[s] && action in moga.sections[s]!);
}

/** The actions of a scope, in MOGA's order. */
export const actionsIn = (scope: Scope, moga: Preset) => Object.keys(moga.sections[scope] ?? {});

/** The person's own keys from before scopes (`{ action: keys }`): each now in every scope the action has. */
export function migrate(stored: Record<string, string>, moga: Preset): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(stored)) {
    if (k.includes(':')) out[k] = v;
    else for (const s of scopesOf(k, moga)) out[slot(s, k)] ??= v;
  }
  return out;
}

/** Two keys on one scope, or a scope's key also used everywhere unless `over` says the scope takes it: [scope, keys,
 * the actions on it]. `same` says whether two key texts are one keystroke (`plus` and `=`). The graph view and the
 * compositions never meet, so only everywhere is checked against each. */
export function clashes(
  keysOfScope: (scope: Scope) => [action: string, keys: string | null][],
  same: (a: string, b: string) => boolean = (a, b) => a === b,
  over: (scope: Scope, keys: string) => boolean = () => false,
): [Scope, string, string[]][] {
  const out: [Scope, string, string[]][] = [];
  const all = keysOfScope('all').filter((e): e is [string, string] => !!e[1]);
  for (const s of SCOPES) {
    const mine = keysOfScope(s).filter((e): e is [string, string] => !!e[1]);
    const seen: [string, string][] = [];
    for (const [a, k] of mine) {
      const hit = seen.filter(([, j]) => same(j, k)).map(([b]) => b);
      if (s !== 'all' && !over(s, k)) hit.push(...all.filter(([, j]) => same(j, k)).map(([b]) => b));
      if (hit.length) out.push([s, k, [...hit, a]]);
      seen.push([a, k]);
    }
  }
  return out;
}
