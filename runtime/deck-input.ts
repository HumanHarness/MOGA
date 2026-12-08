// Navigation belongs to the viewer, not the composition. Leave authored controls and browser zoom alone.
const interactive = 'a[href],button,input,select,textarea,summary,[contenteditable],[role="button"],[role="link"],[tabindex],video[controls],audio[controls]';

export function bindDeckInput(viewport: HTMLElement, actions: { turn(step: -1 | 1): void; toggle(): void; replay(): void }) {
  const authoredControl = (e: Event) => e.composedPath().some((el) => el !== viewport && el instanceof Element && el.matches(interactive));
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || authoredControl(e)) return;
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        actions.turn(-1);
        break;
      case 'ArrowRight':
      case 'ArrowDown':
        actions.turn(1);
        break;
      case ' ':
        actions.toggle();
        break;
      case 'r':
      case 'R':
        actions.replay();
        break;
      default:
        return;
    }
    e.preventDefault();
  });
  viewport.addEventListener('click', (e) => {
    if (!e.defaultPrevented && !authoredControl(e)) actions.toggle();
  });

  let origin: Touch | undefined;
  viewport.addEventListener(
    'touchstart',
    (e) => {
      origin = e.touches.length === 1 && !authoredControl(e) ? e.touches[0] : undefined;
    },
    { passive: true },
  );
  viewport.addEventListener('touchcancel', () => (origin = undefined), { passive: true });
  viewport.addEventListener(
    'touchend',
    (e) => {
      const start = origin;
      origin = undefined;
      if (!start || e.touches.length || e.defaultPrevented) return;
      const end = Array.from(e.changedTouches).find((p) => p.identifier === start.identifier);
      if (!end) return;
      const x = end.clientX - start.clientX;
      const y = end.clientY - start.clientY;
      const delta = Math.abs(x) >= Math.abs(y) ? x : y;
      if (Math.abs(delta) < 45) return;
      // A swipe turns once; don't let a synthesized click also toggle playback.
      e.preventDefault();
      actions.turn(delta < 0 ? 1 : -1);
    },
    { passive: false },
  );
}
