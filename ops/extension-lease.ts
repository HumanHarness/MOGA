import type { Grantable } from '../core/extension-manifest.ts';

/** An extension at work in one project, as one version of it was enabled. Made by openLease
 * (ops/extension-access.ts), which counts no other. */
export class Lease {
  readonly extension: string;
  readonly project: string;
  /** The version and the grant it was opened with: either changing ends it. */
  readonly hash: string;
  readonly grant: string;
  readonly operations: readonly Grantable[];
  readonly #over = new AbortController();
  constructor(extension: string, project: string, hash: string, grant: string, operations: readonly Grantable[]) {
    this.extension = extension;
    this.project = project;
    this.hash = hash;
    this.grant = grant;
    this.operations = operations;
  }
  /** Aborts when it ends in this process. One ended by another process is found at the next call. */
  get signal(): AbortSignal {
    return this.#over.signal;
  }
  /** Ends it: the panel closed, or the Studio went to another project. */
  end() {
    this.#over.abort();
  }
}
