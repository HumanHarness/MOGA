// One independently built module per installed 0.x definition. No composition, placement or theme belongs on the wire.
import type { ComponentSchema } from './types.ts';

export const BUILD_FORMAT = 1;
export type ComponentBuild =
  | { tag: string; schema: ComponentSchema; code: string; error?: never }
  | { tag: string; schema?: ComponentSchema; error: string; code?: never };
export type PackageBuilds = { format: number; hash: string; name: string; version: string; items: ComponentBuild[] };

export function readBuilds(value: unknown, hash: string): PackageBuilds {
  const b = value as PackageBuilds;
  if (
    b?.format !== BUILD_FORMAT ||
    b.hash !== hash ||
    typeof b.name !== 'string' ||
    typeof b.version !== 'string' ||
    !Array.isArray(b.items) ||
    !b.items.every(
      (i) =>
        typeof i?.tag === 'string' &&
        (typeof i.error === 'string' ? i.code === undefined : i.error === undefined && typeof i.code === 'string' && !!i.schema?.properties),
    )
  )
    throw new Error('Invalid component builds for ' + hash);
  return b;
}

export function modulesOf(b: PackageBuilds): Record<string, string> | undefined {
  const modules = Object.fromEntries(b.items.flatMap((i) => (typeof i.code === 'string' ? [[i.tag, i.code]] : [])));
  return Object.keys(modules).length ? modules : undefined;
}
