// Which GPU a Linux machine encodes a preview proxy on through VA-API, by the engine's rule (engine/src/linux_gpu.rs).
import fs from 'node:fs';
import path from 'node:path';

/**
 * The first render node whose kernel driver is Intel's or AMD's, or none (`drm` is /sys/class/drm). Render node numbers
 * change between boots, so they are looked up, not assumed. libva loads the driver `LIBVA_DRIVER_NAME` names whatever
 * node it is given, so none is used when that is NVIDIA's, whose GPU encodes through NVENC.
 */
export function vaapiNode(drm = '/sys/class/drm', driverName = process.env.LIBVA_DRIVER_NAME): string | undefined {
  if (driverName === 'nvidia' || !fs.existsSync(drm)) return;
  const node = fs
    .readdirSync(drm)
    .filter((n) => n.startsWith('renderD'))
    .sort()
    .find((n) => {
      const driver = path.join(drm, n, 'device/driver');
      // a virtual GPU has no driver of its own
      return fs.existsSync(driver) && ['i915', 'xe', 'amdgpu', 'radeon'].includes(path.basename(fs.readlinkSync(driver)));
    });
  return node && `/dev/dri/${node}`;
}
