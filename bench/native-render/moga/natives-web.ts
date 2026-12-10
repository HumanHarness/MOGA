// The display list's natives in a page (the native engine in the stage, runtime/native-engine.ts): what loadNatives
// reads from disk, asked of the stage server (/native/natives.json: each component.json and the type scale) and
// imported as modules (each frame.js, kit.js, m3e-shape's icons and point tables). `root` is the server's root URL.
import type { NativeSource } from './display-list.ts';

export async function nativeSource(root: string): Promise<NativeSource> {
  const at = (p: string) => new URL(p, root).href;
  const r = await fetch(at('native/natives.json'));
  if (!r.ok) throw new Error(`natives: ${r.status}`);
  const { components, css, shapeSchema } = (await r.json()) as { components: { tag: string; spec: any }[]; css: string; shapeSchema: any };
  const [kit, icons, shapes, frames] = await Promise.all([
    import(at('bench/native-render/components/kit.js')),
    import(at('examples/sample/components/m3e-shape/icons.ts')),
    import(at('examples/sample/components/m3e-shape/shapes.ts')),
    Promise.all(
      components.map(async (c) => (c.spec.script ? (await import(at(`bench/native-render/components/${c.tag}/${c.spec.script}`))).frame : undefined)),
    ),
  ]);
  return {
    components: components.map((c, i) => ({ ...c, frame: frames[i] })),
    kit,
    icons: icons.ICONS,
    css,
    shapePoints: shapes.shapePoints,
    shapeSchema: shapeSchema ?? undefined,
  };
}
