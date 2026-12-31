// Where the Studio's page is on this computer, for the links an agent hands a person (`link`): the address, key and all,
// of the `moga serve` these operations run in or found. The desktop app's own MOGA says none: its links open the app.
let page: string | undefined;

/** Says the page is served at `url`. */
export const servedAt = (url: string) => void (page = url);
export const studioPage = (): string | undefined => (process.env.MOGA_DESKTOP === '1' ? undefined : page);
