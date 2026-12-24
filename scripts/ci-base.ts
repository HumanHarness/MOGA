// The commit a push run compares with (ci.yml `changes`): the last one of its branch whose push run was green, so that a
// green run has checked everything since then. The commit before the push is not enough: a run that failed, or that a
// newer push cancelled while it waited, checked nothing, and the next run would leave its change out.
// Prints nothing when GitHub or git cannot say; changes.ts then selects every check.
import { execFileSync } from 'node:child_process';

export async function greenBase(repo: string, branch: string, token: string, cwd = process.cwd()): Promise<string> {
  const query = new URLSearchParams({ branch, event: 'push', status: 'success', per_page: '1' });
  const response = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/ci.yml/runs?${query}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
  const { workflow_runs } = (await response.json()) as { workflow_runs: { head_sha: string }[] };
  const sha = workflow_runs[0]?.head_sha;
  if (!sha) throw new Error(`no green push run on ${branch}`);
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('GitHub returned no commit');
  // CI clones two commits: the green one is usually older
  execFileSync('git', ['fetch', '--quiet', '--no-tags', '--depth=1', 'origin', sha], { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
  return sha;
}

if (import.meta.main) {
  const { GITHUB_REPOSITORY, GITHUB_REF_NAME, GH_TOKEN } = process.env;
  try {
    console.log(await greenBase(GITHUB_REPOSITORY!, GITHUB_REF_NAME!, GH_TOKEN!));
  } catch (e) {
    console.error(`No green commit to compare with: ${(e as Error).message}`);
  }
}
