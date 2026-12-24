// A project's own component for the tests that draw one (component-render.test.ts, component-pages.test.ts), and how far
// two pictures of it are apart.
import { PNG } from 'pngjs';

// A ring that fills to `value`, its number in the middle: SVG in a shadow root, drawn only from t and props.
export const RING = `export default class ProgressRing extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    this.attachShadow({ mode: 'open' }).innerHTML = \`<style>
      :host { display: block; position: relative; }
      svg { width: 100%; height: 100%; transform: rotate(-90deg); }
      b { position: absolute; inset: 0; display: grid; place-items: center; font: 700 64px/1 var(--md-sys-typeface-brand, sans-serif); }
    </style><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="none" stroke-width="10" opacity=".2"/>
    <circle class="arc" cx="50" cy="50" r="42" fill="none" stroke-width="10" pathLength="1" stroke-linecap="round"/></svg><b></b>\`;
  }
  renderAt(t, props) {
    if (!this.shadowRoot) this.connectedCallback();
    const root = this.shadowRoot;
    for (const c of root.querySelectorAll('circle')) c.setAttribute('stroke', props.color);
    root.querySelector('.arc').setAttribute('stroke-dasharray', props.value + ' 2');
    root.querySelector('b').textContent = Math.round(props.value * 100) + '%';
    root.querySelector('b').style.color = props.color;
  }
}
`;
export const RING_SCHEMA = {
  title: 'Progress ring',
  description: 'A ring that fills to a value, its percentage in the middle',
  properties: {
    value: {
      type: 'number',
      default: 0,
      minimum: 0,
      maximum: 1,
      'x-m3e-animatable': true,
    },
    color: { type: 'string', default: '{md.sys.color.primary}' },
  },
};

// the share of pixels in the ring's box that differ between two frames
export function differ(a: Buffer, b: Buffer) {
  const A = PNG.sync.read(a),
    B = PNG.sync.read(b);
  let n = 0;
  for (let i = 0; i < A.data.length; i += 4)
    if (Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]) > 48) n++;
  return n / (A.width * A.height);
}
