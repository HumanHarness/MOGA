// The same TSX placement for package compositions, market previews and standalone stills.
import { PREVIEW_FRAME } from '../component-build.ts';

export function componentSource(from: string, { duration, fps }: { duration: number; fps: number }, theme = 'light', attrs = '') {
  const { width, height } = PREVIEW_FRAME;
  // Definitions draw around their placement.
  return `import Sample from "${from}";\nexport default (<Composition id="preview" width={${width}} height={${height}} duration={${duration}} fps={${fps}} theme="${theme}" background="{md.sys.color.surface}">
  <Sample id="item" x={${width / 2}} y={${height / 2}}${attrs} />
</Composition>);\n`;
}
