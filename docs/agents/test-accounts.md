# Test accounts on the Hub

MOGA keeps one person per plan on each Hub, so an agent can check what a plan allows (cloud projects, storage, devices at once, public links, billing) as a real account would, without anyone signing in for it. UAT (uat-hub.trymoga.app, WorkOS Staging) and production (hub.trymoga.app, WorkOS Production) each have a set of their own, since they share no data or sign-in:

| Account                   | Plan   | Production               | UAT                          |
| ------------------------- | ------ | ------------------------ | ---------------------------- |
| `test-free@trymoga.app`   | Free   | `MOGA_TEST_FREE_TOKEN`   | `MOGA_UAT_TEST_FREE_TOKEN`   |
| `test-plus@trymoga.app`   | Plus   | `MOGA_TEST_PLUS_TOKEN`   | `MOGA_UAT_TEST_PLUS_TOKEN`   |
| `test-pro@trymoga.app`    | Pro    | `MOGA_TEST_PRO_TOKEN`    | `MOGA_UAT_TEST_PRO_TOKEN`    |
| `test-studio@trymoga.app` | Studio | `MOGA_TEST_STUDIO_TOKEN` | `MOGA_UAT_TEST_STUDIO_TOKEN` |

Test on UAT day to day, and on production only for a check after a deploy (the change works where people use it), cleaning up at once.

They are WorkOS users with no password: trymoga.app forwards their mail to the team, so a person signs one in with an email sign-in code. Each token is that account's Hub session, kept until it signs out. Free has no Plus trial left, and the paid plans never end (set with `hub_plan` by a person who runs that Hub).

## Using one

```sh
eval "$(node scripts/test-account.ts free --uat)"   # UAT; leave out --uat for production
node cli/moga.ts hub_me                         # check: test-free, plan free
node cli/moga.ts cloud_projects
```

`scripts/test-account.ts` writes the session into a MOGA home under the temp folder and prints the exports, never the token, so your own sign-in stays as it is. Everything then goes as that account: the CLI, `moga serve` and the Studio started from that shell.

- Clean up what you made: delete each cloud project, package or link you created for a test (`cloud_delete`, `hub_delete`), so the next agent starts from the same state. Leave the account and its plan as you found them; if a test needs another plan, use the account that has it.
- Never print a token, put one in a file in the repository, a PR, a log or a screenshot: anyone holding it acts as that account.
- These are real accounts on the real Hub: no load tests, and no publishing to the Marketplace from them unless the test is about publishing (then delete what you published).

## Making or renewing the tokens

A person runs the wizard once per Hub, from the repo root, signing in, when it asks, as someone who runs that Hub (org-moga-admin in MOGA's WorkOS organization; on UAT, in the Staging organization). It installs the checkout's dependencies itself, and keeps your UAT sign-in apart from the production one:

```sh
bash scripts/test-accounts.sh                                   # production, as ~/.moga
bash scripts/test-accounts.sh uat   # UAT (your own sign-in kept in ~/.moga-uat)
```

It hands you each account's sign-in link to open in a private window (a window signed in as you would confirm it as you), where you sign in with Continue with email, then Email sign-in code (the code arrives in the forwarded inbox). It checks the session is that account, and not a staff member, before it writes `MOGA_TEST_<PLAN>_TOKEN` (or `MOGA_UAT_TEST_<PLAN>_TOKEN`) into `.env.test-accounts` (ignored by Git), and sets each account's plan. Then add the values as environment variables of the Claude Code cloud environment, and of any machine whose agents need them. Running it again replaces the tokens; sign the old ones out to end them. `scripts/test-account.ts` checks the same with the Hub before it hands out a session.

The accounts themselves are made in WorkOS (the WorkOS MCP `createUser` in the MOGA project's Production or Staging environment, or its dashboard), with an email only.
