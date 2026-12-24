// Mediabunny for the pages the stage server serves (engine-media.ts), from the installed package. The web version's
// site has no such folder: there it is part of the build (web/src/mediabunny-load.ts, web/vite.config.ts).
const MEDIABUNNY = '/node_modules/mediabunny/dist/bundles/mediabunny.min.mjs';
export const loadMediabunny = () => import(/* @vite-ignore */ MEDIABUNNY as string) as Promise<typeof import('mediabunny')>;
