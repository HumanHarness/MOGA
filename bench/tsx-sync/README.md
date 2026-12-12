# TSX sync A/B (throwaway)

The evidence behind [the TSX format decision](../../docs/decisions/tsx-format.md#sync): five ways to sync a TSX
composition that two copies edit at once, run on the same twelve scenarios. Not part of MOGA; nothing imports it.

```sh
cd bench/tsx-sync && pnpm install
node ab.ts                    # the table; --verbose prints every merged file
BIG=<file.tsx> node ab.ts     # also times a parse and an edit on a large file
node roundtrip.ts <file.tsx>… # structure → printed file → structure is the same
```

- `codec.ts`: a TSX file as a structure (elements by id path, attributes by name, the comment lines above an element,
  top-level statements), a diff between two versions as changes, the changes applied to any version of the text as
  splices, and the structure as JSON and printed back as TSX. Prettier stands in for the canonical printer.
- `ab.ts`: the strategies (whole file, line three-way merge, Yjs text, structure through the room, structure as JSON
  through MOGA's own `core/sync-patch.ts`) and the scenarios with what each must keep.
- `roundtrip.ts`: the invariant the recommended design rests on.
