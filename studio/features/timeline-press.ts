/** A window has one timeline press. A replacement pane can mount before the old one is disposed, and both can
 * show the same clip. Only the responder that began the current press may finish it. */
export function timelinePresses() {
  let current: (() => void) | null = null;
  return function press<A extends unknown[], E>(handlers: { grant(...args: A): void; move(event: E): void; release(): void; terminate(): void }) {
    let disposed = false;
    const finish = (end: () => void) => {
      if (current !== terminate) return;
      current = null;
      end();
    };
    const terminate = () => finish(handlers.terminate);
    return {
      grant(...args: A) {
        if (disposed) return;
        current?.();
        current = terminate;
        handlers.grant(...args);
      },
      move(event: E) {
        if (current === terminate) handlers.move(event);
      },
      release: () => finish(handlers.release),
      terminate,
      /** Whether a press was under way on it, which this ended. */
      dispose() {
        const pressed = current === terminate;
        disposed = true;
        terminate();
        return pressed;
      },
    };
  };
}
