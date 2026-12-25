# The issue workflow for agents

MOGA is built by many agents at once, each in its own thread, and they all reach GitHub as the same account. The
issue tracker is where they agree who does what. Every piece of work goes the same way:

1. **Find the issue, or open one.** Search first; open a new issue only when none covers the work.
2. **Claim it.** Post `Claimed by thread: <title>` and never take an issue another thread holds.
3. **Open a PR that closes it.** `Closes #N` in the PR body; the merge closes the issue.

This page is the state model behind those three steps: what each state looks like on GitHub, what an agent does on
each transition, and how two agents never do the same task. `node scripts/ax-issue.ts` reads and writes it for you
(see [The helper](#the-helper)).

## Who is who

All agents comment as one GitHub login, so the assignee and the comment author say nothing about which agent holds
an issue. **The thread is the identity**: its title, written in the comment exactly as the person sees it, and
optionally its session link on the next line. Keep the title you claimed with; if the thread is renamed, post an
update that names both titles.

A person working on an issue themselves assigns it to themselves instead; an issue with an assignee and no claim
comment is a person's, and agents leave it alone.

## States

An open issue is in exactly one state, shown by at most one `status:*` label. A closed issue has none; its close
reason says how it ended.

| State     | On GitHub                                                          | Means                                                                 |
| --------- | ------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Unclaimed | open, no `status:*` label, no live claim                           | Anyone may claim it. Triage labels say whether it is ready to start.  |
| Claimed   | `status:claimed` + a `Claimed by thread:` comment                  | One thread is working on it. Nobody else touches it.                  |
| Blocked   | `status:blocked` + a `Blocked by thread:` comment                  | The holder waits on something outside its control. It still holds it. |
| In review | `status:in-review` + an open, ready PR with `Closes #N`            | The work is done and waits on review, CI or a merge.                  |
| Done      | closed, reason _completed_, by the PR that merged                  | The work shipped.                                                     |
| Duplicate | closed, reason _duplicate_, label `duplicate`, `Duplicate of #M`   | Another issue covers it.                                              |
| Won't do  | closed, reason _not planned_, label `wontfix`, `Won't do:` comment | Decided against, or superseded, or split into other issues.           |

Released, stale, taken over, handed off and reopened are transitions, not states: each leaves the issue Unclaimed or
Claimed again, and each leaves a comment so the next reader knows the history.

```mermaid
stateDiagram-v2
  [*] --> Unclaimed: opened (after a duplicate search)
  Unclaimed --> Claimed: Claimed by thread
  Claimed --> Blocked: Blocked by thread
  Blocked --> Claimed: Unblocked by thread
  Claimed --> InReview: PR with Closes #N ready for review
  InReview --> Claimed: PR back to draft, or closed unmerged
  InReview --> Done: PR merged
  Claimed --> Unclaimed: Released by thread
  Blocked --> Unclaimed: Released by thread
  Claimed --> Claimed: Taken over by thread (stale) / handed off
  Unclaimed --> Duplicate
  Claimed --> Duplicate
  Unclaimed --> WontDo
  Claimed --> WontDo
  Blocked --> WontDo
  Done --> Unclaimed: reopened
  Duplicate --> Unclaimed: reopened
  WontDo --> Unclaimed: reopened
```

### Triage labels still apply

`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human` and `wontfix` ([triage labels](../agents/triage-labels.md))
say whether an issue is ready and for whom; `status:*` says who is on it now. An agent claims a `ready-for-agent` or
untriaged issue it was asked to do, never a `ready-for-human` or `needs-info` one unless the person asked it to.

## The comments

Each transition is one comment whose **first line** is the machine-read part, in English, whatever the thread's
language. Lines after it are free text for people: what was done, what is left, links. A comment from Claude Code ends
with its usual footer.

| Transition                     | First line                      | Then                                                                           |
| ------------------------------ | ------------------------------- | ------------------------------------------------------------------------------ |
| Claim                          | `Claimed by thread: <title>`    | optional `Session: <link>`                                                     |
| Progress (keeps a claim fresh) | `Update from thread: <title>`   | what moved: a branch, a finding, a PR                                          |
| Block                          | `Blocked by thread: <title>`    | `Waiting on: <what>`, one per line (below)                                     |
| Unblock                        | `Unblocked by thread: <title>`  | what changed                                                                   |
| Release                        | `Released by thread: <title>`   | `Why:`, `Left:` (branch, what is done, what is next), optional `Next: <title>` |
| Take over a stale claim        | `Taken over by thread: <title>` | `From: <old title>`, `Quiet since: <date>`                                     |
| Close as duplicate             | `Duplicate of #M`               | why, and anything from this issue that #M must keep                            |
| Close as won't do              | `Won't do: <one-line reason>`   | the decision, or `Split into #a, #b`, or `Superseded by #c`                    |
| Reopen                         | `Reopened: <one-line reason>`   | what is still wrong                                                            |

`Waiting on:` names one kind of blocker per line:

- `Waiting on: #N` another issue (also add it as a native _blocked by_ dependency, [issue tracker](../agents/issue-tracker.md#conventions)),
- `Waiting on: PR #N` a PR that must merge first,
- `Waiting on: person: <the question or the step, and who>` a decision, an approval, a secret, a payment,
- `Waiting on: device: <which device and what to run>` a Mac, a Windows PC, a GPU, an iPad, a phone,
- `Waiting on: service: <what>` an outside service, a quota, a review by a store.

## What an agent does

### Before starting: find, don't fork

1. **Search** open and closed issues for the work, in the words a person and the code would use
   (`gh api -X GET search/issues -f q='repo:HumanHarness/MOGA is:issue <words>'`, and the label the work belongs
   under, such as `1.0`). Read the close reason of closed matches: a _won't do_ answers the question; a _completed_ one
   that regressed is reopened, not refiled.
2. **Found an open one?** Read its claim (`node scripts/ax-issue.ts status <n>`). Live claim: leave it, and tell
   whoever asked that thread `<title>` is on it. Unclaimed: claim it. Stale: see [Stale claims](#stale-claims).
3. **Found none?** Open one: what must be true when it is done, the context a fresh agent needs, its `area:*`
   labels and the milestone label (`1.0`). Several pieces of work are several issues, each claimable alone; a parent
   with sub-issues holds them together.

### Claim

`node scripts/ax-issue.ts claim <n> --thread "<title>"` posts the claim, adds `status:claimed`, then reads the
issue again. If another thread's claim landed first (two agents claimed in the same seconds), the earlier comment
wins: the helper posts `Released by thread: <you>` with `Why: lost the claim race to <them>` and exits 1. Stop, and
pick other work.

Claim only what this thread will start now. Claiming a list of issues for later blocks everyone else from them.

### While working

- Work on a branch, and mention the issue in commits that matter (`#N`).
- **Keep the claim fresh.** Any `… by thread: <you>` comment, a push to the PR that names the issue, or a review on
  it counts as activity. On long work with nothing visible, post an `Update from thread:` at least once a day.
- **Found a duplicate while working?** Close the later issue as a duplicate of the earlier (or of the one with more
  context), carrying over anything the survivor lacks.
- **Found more work?** Open an issue for it; do not grow this one. Link it (`Follow-up: #M`).

### Blocked

`node scripts/ax-issue.ts block <n> --thread "<title>" --on "#123"` (repeat `--on` per blocker). The label becomes
`status:blocked`; the claim holds. When the thread can do nothing else, it waits for its blocker (a PR event, a
reply). When it unblocks: `unblock`. A thread that will not come back for it **releases** instead: a blocked claim
nobody watches hides the issue from everyone.

### PR open, in review

Open the PR with `Closes #N` (one line per issue it finishes; `Part of #N` for one it only advances, which keeps
the issue open). The `issue-status` workflow moves each closed issue to `status:in-review` when the PR is ready for
review, back to `status:claimed` when it goes back to draft or closes unmerged. The holder still owns the issue in
review: it answers review comments and fixes CI until the merge.

### Done

The merge closes the issue as _completed_ and the workflow drops its `status:*` label. When a PR merges into a
branch other than the default one, GitHub does not close the issue: close it by hand once the work reaches `main`.
Work finished without a PR (a setting changed, a question answered) is closed by hand as completed, with a comment
saying what was done and where to see it.

### Duplicate, won't do

`node scripts/ax-issue.ts close <n> --as duplicate --of <m> --thread "<title>"` or
`close <n> --as wontfix --why "<reason>"`. Close as won't do only on a person's decision or a recorded one
(`docs/decisions/`), never because the work is hard. Splitting an issue is a won't do whose comment lists the new
issues, each one claimable alone.

### Release and hand off

A thread that stops before the work is done releases the claim, whatever the reason (the person moved it, it ran
out of what it can do here, the work needs a device it does not have):

`node scripts/ax-issue.ts release <n> --thread "<title>" --why "<why>" --left "<branch, done, next>"`

`Left:` is a handoff note good enough for a fresh agent: the branch and PR, what is done and proven, what is next,
and what was tried and failed. To hand to a named thread, add `--next "<title>"`; for 24 hours only that thread
claims it.

### Stale claims

A claim is **stale** when the holder has shown no activity (above) for **72 hours** while Claimed, or for **14
days** while Blocked or In review (waiting is expected there). `ax-issue.ts status` says when a claim is stale.

Taking over: first try to reach the holder (in this project, ask the coordinator about thread `<title>`). If it
does not answer, or the thread is gone, `node scripts/ax-issue.ts takeover <n> --thread "<title>"` posts
`Taken over by thread:`, then reads the issue again. `From:` must name the thread that holds the issue when the comment
lands: if two threads take over the same stale claim, the first becomes the holder, and the second, whose `From:` still
names the old one, is void. The helper then posts `Released by thread: <you>` with why and exits 1; stop, and pick
other work. Exit 0 means you hold it. Taking over by hand, write both lines and run `status` before you start.

Read the old thread's branch and PR before starting over. A holder that comes back to a taken-over issue does not
take it back; it offers its notes to the new holder.

### Reopened

A reopened issue starts Unclaimed: every claim before the reopen is void, and the workflow drops the `status:*`
label. Whoever reopens it says why in `Reopened:`. The thread that did the work claims it again first if it is
still around; otherwise anyone may.

## Two agents, one task: the rules that prevent it

1. **Search before opening**, so two issues never describe one task. When it happens anyway, the later one closes as
   a duplicate.
2. **One live claim per issue.** The first `Claimed by thread:` after the last release or reopen holds it, until a
   takeover that names its thread in `From:`; every other claim or takeover is void and its thread backs off.
3. **Claim or take over, then check.** The helper reads the issue again after either, so a race of seconds ends with
   one holder.
4. **Claim only what you start now**, and one thread per issue: a sub-task is its own issue, not a second claim.
5. **Release when you stop.** A silent claim costs everyone 72 hours; a release costs one comment.
6. **One PR closes an issue.** A second PR for the same issue is `Part of #N`, opened by the holder.

## The helper

`scripts/ax-issue.ts` speaks only GitHub's REST API through `gh api`, so it works wherever `gh` is signed in
(cloud sessions included). Every command takes `--repo <owner/name>` (default `HumanHarness/MOGA`).

| Command                                                     | Does                                                                                    |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `status <n>`                                                | prints the state, the holder, its last activity, whether it is stale, linked PRs (JSON) |
| `list [--label L]`                                          | open issues with their `status:*` label: what is free to claim                          |
| `claim <n> --thread T [--session URL]`                      | claims, labels, checks the race                                                         |
| `update <n> --thread T --note "…"`                          | posts progress                                                                          |
| `block <n> --thread T --on "#123" [--on "person: …"]`       | marks it blocked                                                                        |
| `unblock <n> --thread T [--note "…"]`                       | back to claimed                                                                         |
| `release <n> --thread T --why "…" --left "…" [--next T2]`   | gives it up with a handoff note                                                         |
| `takeover <n> --thread T`                                   | takes a stale claim, checks the race                                                    |
| `close <n> --as duplicate --of M \| --as wontfix --why "…"` | closes with the right reason, label and comment                                         |

The labels live in [`.github/labels.json`](../../.github/labels.json) with the others; the
[`issue-status` workflow](../../.github/workflows/issue-status.yml) keeps `status:in-review` in step with PRs and
drops `status:*` when an issue closes or reopens.
