// Stand-in for the M3 Expressive kit: framework-free custom elements, purely property driven.
// Each component publishes a static `schema` (the inspector and lint read it) and renders from attributes only.
class M3Button extends HTMLElement {
  static schema = {
    label: { type: 'string', default: 'Button' },
    variant: { type: 'enum', values: ['filled', 'tonal', 'outlined'], default: 'filled' },
    pressed: { type: 'number', min: 0, max: 1, default: 0, animatable: true },
  };
  static get observedAttributes() {
    return ['label', 'variant', 'pressed'];
  }
  attributeChangedCallback() {
    this.renderAt();
  }
  connectedCallback() {
    this.renderAt();
  }
  renderAt() {
    const p = +(this.getAttribute('pressed') || 0),
      v = this.getAttribute('variant') || 'filled';
    const bg =
      v === 'filled' ? 'var(--color-primary)' : v === 'tonal' ? 'color-mix(in srgb, var(--color-primary) 18%, var(--color-surfaceContainer))' : 'transparent';
    const fg = v === 'filled' ? 'var(--color-onPrimary)' : 'var(--color-primary)';
    // M3 Expressive shape morph: fully round at rest, squarer while pressed
    const r = 999 - p * (999 - 16);
    this.style.cssText = `display:inline-flex;align-items:center;justify-content:center;height:96px;padding:0 56px;font-family:inherit;font-size:36px;font-weight:600;line-height:1;white-space:nowrap;border-radius:${Math.min(r, 48)}px;background:${bg};color:${fg};${v === 'outlined' ? 'box-shadow:inset 0 0 0 3px var(--color-primary);' : ''}transform:scale(${1 - p * 0.04})`;
    this.textContent = this.getAttribute('label') || 'Button';
  }
}
customElements.define('m3-button', M3Button);
(window as unknown as { MG_COMPONENTS: Record<string, typeof HTMLElement> }).MG_COMPONENTS = { 'm3-button': M3Button };
