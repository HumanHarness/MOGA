import { THREE_VERSION } from '../core/page-domains.ts';

/** Where a page finds three.js: beside the stage on the desktop (ops/stage-server.ts serves MOGA's copy); the web's
 * stage frame has no address of its own, so it loads the same version from a CDN. */
export function threeRoot(base: string): string {
  return /^https?:/.test(base) ? `${base}node_modules/three/` : `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/`;
}
