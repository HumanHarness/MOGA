import { AudioPlayer } from 'nsh';
import { fileUrl } from '../api';
import { heardVolume } from './volume';
import { isClock, windowOf } from '../../core/tsx-time.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';

// The TSX engine reports picture time. Monitor a project music track on that clock.
export function monitorMusic(tree: TsxTree, start: number, end: number, failed: () => void, element?: string) {
  const root = tree.root[0]!;
  for (const item of root.children) {
    const el = isClock(item) ? item.children[0]! : item;
    if (el.tag !== 'Audio' || (element !== undefined && el.id !== element)) continue;
    const src = valueOf(el.attrs.src ?? '');
    if (src.kind !== 'text' || !/^\/?media\//.test(src.text) || /[\\?#%]|(?:^|\/)\.\.?(?:\/|$)/.test(src.text)) continue;
    const span = windowOf(tree, [root.id, item.id]);
    if ('why' in span || span.end <= start || span.start >= end) continue;
    const offset = valueOf(el.attrs.offset ?? '{0}'),
      level = valueOf(el.attrs.volume ?? '{1}');
    if (offset.kind !== 'number' || offset.n < 0 || level.kind !== 'number' || level.n <= 0) continue;
    let player: AudioPlayer | undefined,
      started = false,
      last = 0;
    try {
      const p = new AudioPlayer(fileUrl(src.text.replace(/^\//, '')), { volume: Math.min(1, level.n * heardVolume()) });
      player = p;
      const stop = () => {
        player?.dispose();
        player = undefined;
      };
      const fail = () => {
        if (player) {
          stop();
          failed();
        }
      };
      p.on('error', fail);
      p.preload();
      return {
        stop,
        tick(t: number) {
          if (!player || t < span.start) return;
          if (t >= span.end) return stop();
          const pos = offset.n + t - span.start;
          p.volume = Math.min(1, level.n * heardVolume());
          if (!started) {
            started = true;
            last = t;
            p.seek(pos);
            void p.play().catch(fail);
          } else if (p.state === 'playing' && t - last > 0.5 && Math.abs(p.currentTime - pos) > 0.32) {
            last = t;
            p.seek(pos);
          }
        },
      };
    } catch {
      player?.dispose();
      failed();
      return;
    }
  }
}
