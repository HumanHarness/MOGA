# What did the person like in that version? · #1272

FR1 / DP1. An agent can recover what someone judged and why after another edit. Only a person can choose what to keep.

Run `node example.mjs` to see the agent's JSON and three independent preservation choices. Run `node check.mjs` for the checks. Node 24, no dependencies.

Times are in seconds on the composition clock (t) and ISO 8601 for authorship (at). The title had a 12 px gap in v1. Mei liked the 32 px gap in v2. The team adopted v3 with a 20 px gap and Mei reopened the feedback. The verdict still describes v2. Even if v2 disappears, the saved measurements and words survive. A missing version and a deleted element are distinct. Only open feedback whose target is gone lapses.

## Integration boundary

- This in-memory experiment uses one composition, one element path and one measured feature. The caller supplies trusted identity, time, visible feedback and immutable version lookups. In MOGA, use the existing reader filters, target placement and history. The snapshots mirror the before/after fields in `Attempt`. Nothing here changes #1231 or #1223.
- Keep adoption independent. Existing `pick_variant` in `ops/registry/elements.ts` marks every other composition bad. This experiment never calls it. Undecided means no verdict for Taste.
- Preservation returns data for a person to inspect. An Example uses the judged version. A taste rule proposal needs separate checking and acceptance. A Note needs fresh wording and an existing target in the chosen destination version. Only the Note payload belongs in a future source edit. Recheck that version at write time. No project files, TASTE.md or TSX are written.
