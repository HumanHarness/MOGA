// The builds of the sample projects' components, by the content they were made from (web/vite.config.ts).
declare module 'virtual:moga-prebuilt' {
  const builds: Record<string, string>;
  export default builds;
}
