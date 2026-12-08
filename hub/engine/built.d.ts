// What engine/build.ts writes and bundles in (hub/engine/dist): the repo files the operations read, and every
// operation's validator compiled. Named, not imported by path, so the source type-checks before a build.
declare module 'moga-engine:repo-files' {
  const files: Record<string, string>;
  export default files;
}
declare module 'moga-engine:validators' {
  export const KEYS: Record<string, string>;
}
