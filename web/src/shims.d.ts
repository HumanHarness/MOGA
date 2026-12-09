// The polyfill plugin's process shim, imported by the engine worker (worker-globals.ts); it ships without types.
declare module 'vite-plugin-node-polyfills/shims/process' {
  const process: NodeJS.Process;
  export default process;
}

declare module 'virtual:moga-deck-stage' {
  const stage: { css: string; script: string };
  export default stage;
}
