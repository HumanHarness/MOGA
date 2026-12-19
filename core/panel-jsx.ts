// What esbuild and TypeScript turn a panel's JSX into (@moga/panel/jsx-runtime).
import type { Element as PanelElement } from './panel-guest.ts';
export { Fragment, jsx, jsxs } from './panel-guest.ts';

export declare namespace JSX {
  type Element = PanelElement;
  type ElementType = (props: any) => PanelElement;
  interface ElementChildrenAttribute {
    children: {};
  }
  // a panel has MOGA's controls and no HTML elements
  interface IntrinsicElements {}
}
