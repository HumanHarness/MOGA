// Where a project is served in the tab: `/p/<id>`, or '' for the one the tab started with. Set by MOGA's start
// (moga.ts), which knows which that is.
export let baseOf: (dir: string) => string = () => '';
export const setBaseOf = (f: (dir: string) => string) => void (baseOf = f);
