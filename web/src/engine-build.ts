const build = import.meta.env.PROD && (import.meta.env.MOGA_ENGINE_BUILD as { path: string; digest: string } | null);
let download: (() => Promise<ArrayBuffer>) | undefined;
export const engine = build
  ? {
      path: build.path,
      async load() {
        const { engineDownload } = await import('../../ops/engine-download.ts');
        download ??= engineDownload(build.path, build.digest);
        return download();
      },
    }
  : undefined;
