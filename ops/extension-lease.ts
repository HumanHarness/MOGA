import type { Grantable } from '../core/extension-manifest.ts';

/** The attributes the person bound to a panel's parameters: all its edits may reach. A view binds none: its edits may
 * reach every element of the project's compositions. */
export type Reach = { path: string; element: string; attrs: readonly string[] };

/** An extension at work in one project, as one version of it was enabled. Made by openLease
 * (ops/extension-access.ts), which counts no other. */
export class Lease {
  readonly extension: string;
  readonly project: string;
  /** The version and the grant it was opened with: either changing ends it. */
  readonly hash: string;
  readonly grant: string;
  readonly operations: readonly Grantable[];
  /** The hosts the person let it reach. */
  readonly hosts: readonly string[];
  /** What its set_tsx_attrs may write now; null while the person has bound nothing. Asked again under the project's lock,
   * so binding something else stops an edit still on its way. */
  reach: Reach | 'compositions' | null = null;
  readonly #over = new AbortController();
  constructor(extension: string, project: string, hash: string, grant: string, operations: readonly Grantable[], hosts: readonly string[] = []) {
    this.extension = extension;
    this.project = project;
    this.hash = hash;
    this.grant = grant;
    this.operations = operations;
    this.hosts = hosts;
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
