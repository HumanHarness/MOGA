import { Canvas, token, View, type JSX } from 'nsh';

// The 28 pt field has radius-xs. With space-2 on each side its concentric
// selection has radius-sm (4 + 4). Keep the same corners at every depth.
export const TREE_SELECTION = 'rounded-(--radius-sm)';
export const NODE_HEIGHT = 40;

/** The lane belongs to the whole subtree, including any expanded editors.
 * Adjacent lanes meet half a point beyond the row. Only a sibling below
 * needs the straight continuation past the tangent of the quarter circle. */
export function Branch(props: { last: boolean; nested?: boolean; anchor?: number; children: JSX.Element | JSX.Element[] }) {
  return (
    <View class={props.nested ? 'ml-(--space-7)' : ''}>
      <Canvas
        class="absolute left-0 top-0 bottom-0 w-8"
        style={{ pointerEvents: 'none' }}
        draw={(cx, size) => {
          const x = props.nested ? 15.5 : 16.5,
            y = (props.anchor ?? NODE_HEIGHT / 2) + 0.5;
          const radius = 6,
            handle = radius * (4 / 3) * Math.tan(Math.PI / 8);
          cx.strokeStyle = token('muted-foreground') as string;
          cx.globalAlpha = 0.42;
          cx.lineWidth = 1;
          cx.beginPath();
          cx.moveTo(x, -0.5);
          cx.lineTo(x, y - radius);
          cx.bezierCurveTo(x, y - radius + handle, x + radius - handle, y, x + radius, y);
          cx.lineTo(28, y);
          if (!props.last) {
            cx.moveTo(x, y - radius);
            cx.lineTo(x, size.height + 0.5);
          }
          cx.stroke();
          cx.globalAlpha = 1;
        }}
      />
      {props.children}
    </View>
  );
}
