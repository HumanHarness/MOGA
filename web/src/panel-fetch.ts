// ops/panel/fetch.ts in the tab: a page cannot look a name up or see where it leads, and no extension's view runs here.
const none = (): never => {
  throw new Error('An extension’s requests need the MOGA desktop app');
};
export const send = none;
export const answer = none;
export const save = none;
