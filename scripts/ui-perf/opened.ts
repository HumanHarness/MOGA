// Which composition the Studio opened on, for the checks that go on from there (scripts/ui-budget.ts). The preview's tab
// says it: `tab-tsx-compositions/<name>.tsx` for one in TSX, which the engine's page draws, `tab-composition-<name>` for
// one still in JSON, on the DOM stage. Nothing here waits for a frame: openStudio (scripts/ui-perf/studio.ts) has waited
// for `stage-ready`, which the engine's page brings once it has loaded the composition and drawn its first frame.

export type Opened = { kind: 'tsx' | 'json'; composition: string };

/** The composition whose tab is among these testIDs; null while no tab is there. */
export function openedIn(testIDs: string[]): Opened | null {
  for (const id of testIDs) {
    const tsx = /^tab-tsx-compositions\/(.+)\.tsx$/.exec(id);
    if (tsx) return { kind: 'tsx', composition: tsx[1]! };
    const json = /^tab-composition-(.+)$/.exec(id);
    if (json) return { kind: 'json', composition: json[1]! };
  }
  return null;
}

/** Waits for the tab of the composition the Studio opened on, which must be in TSX. One still in JSON fails at
 * once: opening the project converts it (ops/registry/convert-project.ts), so it is a fault, and measuring the DOM
 * stage in its place would hide it. `why` reads what the log says of the conversion. */
export async function openedInTsx(
  look: { testIDs: () => Promise<string[]>; why: () => Promise<string> },
  { limit = 15_000, pause = 100 } = {},
): Promise<string> {
  const end = Date.now() + limit;
  for (;;) {
    const at = openedIn(await look.testIDs());
    if (at?.kind === 'json') throw new Error(`the Studio opened ${at.composition} still in JSON, not converted to TSX: ${await look.why()}`);
    if (at) return at.composition;
    if (Date.now() >= end) throw new Error(`the Studio shows no composition's tab in ${limit / 1000} s`);
    await new Promise((r) => setTimeout(r, pause));
  }
}
