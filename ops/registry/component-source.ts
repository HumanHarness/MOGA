// The same TSX placement for package compositions, market previews and standalone stills.
import { PREVIEW_FRAME } from '../component-build.ts';

export function componentSource(from: string, { duration, fps }: { duration: number; fps: number }, theme = 'light', attrs = '') {
  const { width, height } = PREVIEW_FRAME;
  // Definitions draw around their placement. Keep the origin on the wrapper so x and y can be parameters.
  return `import Sample from "${from}";\nexport default (<Composition id="preview" width={${width}} height={${height}} duration={${duration}} fps={${fps}} theme="${theme}" background="{md.sys.color.surface}">
  <Group id="centre" x={${width / 2}} y={${height / 2}}>
    <Sample id="item"${attrs} />
  </Group>
</Composition>);\n`;
}
