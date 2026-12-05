// Which of the server's downloads a job in the Studio follows (imports.tsx). A Hub package is fetched whole as one
// download made of many: the package, then its media's pieces, each a download of its own (ops/hub.ts fetchFromHub).
// The whole is listed as hub:<package>, and only it counts: a piece's own bar would show one piece after another.

/** Whether the server's download at `url` is the one followed as `key`: the same key, or, for one item of a package
 * (hub:<package>:<item>), the package's. */
export const follows = (key: string, url: string | undefined) => !!url && (key === url || (url.startsWith('hub:') && key.startsWith(`${url}:`)));
