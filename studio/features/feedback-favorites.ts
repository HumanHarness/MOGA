// The old shortcuts were added automatically. Even after starring a word, keep its old project key untouched.
export const defaults = ['👍', '👎'];
export type Favorites = { added: string[]; hidden: string[] };

export function parseStoredTags(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((t) => typeof t === 'string')) throw new Error('Invalid feedback tags');
  return [...new Set(value.map((t) => t.trim()).filter(Boolean))];
}

export function readFavorites(raw: string | null): Favorites {
  if (raw == null) return { added: [], hidden: [] };
  const value = JSON.parse(raw);
  return { added: parseStoredTags(value.added), hidden: parseStoredTags(value.hidden) };
}

// A default hidden in one old project stays hidden there until explicitly restored. Only explicit choices travel.
export function favorites(saved: Favorites, legacy?: string[]) {
  const initial = defaults.filter((tag) => (!legacy || legacy.includes(tag) || saved.added.includes(tag)) && !saved.hidden.includes(tag));
  return [...new Set([...initial, ...saved.added])];
}

export function changeFavorites(saved: Favorites, tags: string[], keep: boolean): Favorites {
  const added = new Set(saved.added);
  const hidden = new Set(saved.hidden);
  for (const tag of tags) {
    if (keep) {
      added.add(tag);
      hidden.delete(tag);
    } else {
      added.delete(tag);
      if (defaults.includes(tag)) hidden.add(tag);
    }
  }
  return { added: [...added], hidden: [...hidden] };
}

export function completions(tags: string[], active: string[], starred: string[], legacy?: string[]) {
  const old = legacy?.filter((tag) => !defaults.includes(tag)) ?? [];
  const used = new Set([...active, ...tags, ...old]);
  for (const tag of starred) used.delete(tag);
  return [...used];
}
