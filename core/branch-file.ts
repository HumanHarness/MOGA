// A branch travels as immutable UTF-8 files. Their names are SHA-256 of their exact bytes, including JSON whitespace.
export const BRANCH_FILE = /^\.branches\/(?:objects\/([0-9a-f]{64})\.txt|records\/([0-9a-f]{64})\.json)$/;

export function branchHash(rel: string): string | undefined {
  const match = BRANCH_FILE.exec(rel);
  return match?.[1] ?? match?.[2];
}
