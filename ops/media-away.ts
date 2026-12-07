// What live sync knows of a project's media on its way (ops/live-sync.ts gives it here when it loads): kept in the
// document model so browsing and checking media read it without depending on sync (design/axioms.json, DP17 above
// DP1). Nothing when no project is live here.
export type LiveMedia = {
  incoming?: Record<string, { done: number; total: number; name?: string }>;
  fetching?: Record<string, { done: number; total: number }>;
  away?: Record<string, number>;
};
let source: (dir: string) => LiveMedia = () => ({});
/** Live sync names how to read it. */
export function liveMediaFrom(read: (dir: string) => LiveMedia) {
  source = read;
}
/** The media files of a project on their way, as live sync knows them. */
export const liveMedia = (dir: string): LiveMedia => source(dir);
