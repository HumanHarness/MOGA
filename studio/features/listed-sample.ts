/** A card when listed, null when absent, undefined when the list cannot tell us yet. Rising excludes
 * projects without a recent gain even when there are no further pages. */
export function listedSample<T extends { name: string }>(projects: T[], name: string, more: boolean, rising: boolean): T | null | undefined {
  return projects.find((c) => c.name === name) ?? (more || rising ? undefined : null);
}

/** hub_search matches descriptions and partial names too, including the other language's sample. */
export async function searchSample<T extends { name: string }>(name: string, limit: number, read: (offset: number) => Promise<T[]>): Promise<T | null> {
  for (let offset = 0; ; offset += limit) {
    const page = await read(offset);
    const sample = listedSample(page, name, page.length === limit, false);
    if (sample !== undefined) return sample;
  }
}
