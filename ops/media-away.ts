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
export const liveMedia = (dir: string): LiveMedia => {
  const away = inCloud.get(dir);
  return away ? { ...source(dir), away } : source(dir);
};
/** Folders that hold a project's documents without its media (the Hub's calls, hub/engine/run.ts): the size of each file left in the cloud. */
const inCloud = new Map<string, Record<string, number>>();
/** Whether `dir` is such a folder. */
export const mediaInCloud = (dir: string) => inCloud.has(dir);
/** The media of the project in `dir` is in the cloud, not here: a file named there is not missing. Until the returned call. */
export function leftInCloud(dir: string, sizes: Record<string, number>) {
  inCloud.set(dir, sizes);
  return () => void inCloud.delete(dir);
}
