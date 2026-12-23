# PR and issue labels

Every PR carries exactly one **risk** label, and any number of **area** labels. Issues take area labels and the usual `bug`, `enhancement`, `documentation`. The labels are defined in [`.github/labels.json`](../../.github/labels.json) (the same risk labels in `HumanHarness/moga-site`), and the `pr-risk-label` check enforces the rules below.

## Risk: pick one

| Label         | When                                                                                                                                                                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `risk:high`   | A failure can lose or corrupt a person's data, stop the app or the Hub starting, or cannot be undone by reverting the code. Storage and persistence (history, OPFS, chats, `moga.json`), a document or package format, cache keys or versions, the boot path, a D1 migration, sign-in and secrets, deploy config (`wrangler.jsonc`). |
| `risk:medium` | Changes behaviour on a core path, and a revert undoes it: rendering, the preview, the operation registry, what MCP answers, performance-sensitive code, a new dependency, a wide refactor.                                                                                                                                           |
| `risk:low`    | Docs, tests, copy, examples, a Studio change confined to one view. Touches no stored data and nothing that runs at startup.                                                                                                                                                                                                          |

When two fit, take the higher. A small diff can still be `risk:high`: a one-line cache version bump invalidates every person's cache at once.

`migration` marks a PR that changes a D1 schema or an on-disk format. Rolling the code back does not roll the data back, so it is always `risk:high` and the PR says how old code reads the new data (or why it never has to).

[`.github/risk-paths.txt`](../../.github/risk-paths.txt) lists paths that are `risk:high` by default. The check warns when a PR touches one without `risk:high`; that is fine when the PR says why the change is safe. Add a path there when an incident shows it was riskier than it looked.

## Area: pick every one that fits

`area:storage`, `area:cache`, `area:boot`, `area:render`, `area:studio`, `area:agent`, `area:hub`, `area:deploy`, `area:security`. Their descriptions are in `labels.json`.

## What an agent does

1. **Label every PR when you open it**, in the same turn: `gh api -X POST repos/<owner>/<repo>/issues/<n>/labels -f 'labels[]=risk:medium' -f 'labels[]=area:render'`. Fill the template's **Risk** section to match. Relabel when the change grows.
2. **For `risk:high`:**
   - The PR's Risk section names what can break, how a person would notice, and the rollback: the version to go back to and the command.
   - Merge and deploy it **alone**: no other PR in the same deploy, so a regression points at one change.
   - Before deploying, note the version that is live now (`wrangler deployments list --config <config>`; for the desktop app the release tag). Put it in a PR comment: that is the rollback target.
   - After deploying, check it in production (open the web Studio cold and after a reload, open a project, run the path the PR changed) and say in the PR what you checked.
   - If it goes wrong, roll back first (`wrangler rollback <version-id> --config <config>`), then investigate.
3. **For `risk:medium`:** say in the Risk section how to undo it (usually a revert) and what to look at hardest.
4. **Issues:** add the area labels when you file one; a bug that lost data or stopped the app is also `risk:high`, so the fix inherits it.

## Before merging

For changes covered by `moga-ci`, check the actual `check`, `web`, `studio-native` and `ui-perf` jobs, not only the PR's top-level mergeable flag. On a stacked PR, checks on the old base do not qualify after retargeting. If the base advanced since the checked merge candidate, update the PR branch and require a fresh run before merging. The checkout in the job log identifies the merge candidate; the PR head alone does not identify the tested base. After merging, read the main push CI for the resulting commit. For a path-based skip, confirm the changed files match the exclusions in `scripts/changes.ts` and the `changes` job succeeded. An affected job must run and pass.

## Making the labels

Labels already exist on both repos. To add or change one, edit `labels.json` (GitHub caps a description at 100 characters), then sync it (creates or updates, never deletes):

```sh
jq -c '.[]' .github/labels.json | while read -r l; do
  n=$(jq -r .name <<<"$l"); c=$(jq -r .color <<<"$l"); d=$(jq -r .description <<<"$l")
  gh api -X PATCH "repos/HumanHarness/MOGA/labels/$(jq -rn --arg n "$n" '$n|@uri')" -f color="$c" -f description="$d" >/dev/null 2>&1 ||
    gh api -X POST repos/HumanHarness/MOGA/labels -f name="$n" -f color="$c" -f description="$d" >/dev/null
done
```
