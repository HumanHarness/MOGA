// OpenH264, the software H.264 encoder of the Linux app's ffmpeg (scripts/linux-ffmpeg.sh), which has no x264.
/** OpenH264 at the constant quality of a CRF: it has none of its own, so its QP is held at both ends under a rate it
 * never meets. The same fit and rate as the engine's (engine/src/encode/ffmpeg.rs openh264_qp_for_crf). */
export function openh264Args(crf: number): string[] {
  const qp = String(Math.min(51, Math.max(1, Math.round(1.2 * crf - 4.5))));
  return ['-profile:v', 'high', '-rc_mode', 'bitrate', '-b:v', '200M', '-qmin', qp, '-qmax', qp];
}
