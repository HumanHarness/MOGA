// Keeps an input method's candidate bar still while it composes in the chat box (NSH's RichEditor) on the web.
//
// The RichEditor takes typing through a hidden textarea at the caret: 1px wide, holding the text of the caret's block.
// Its text wraps at every character, so each key of a composition puts the caret a line lower and the textarea scrolls
// (a beat later, on the next frame); the browser places the candidate bar at the composition's first character, which
// goes up and down with that scrolling. While a composition lasts, the textarea here is one unwrapped line placed so
// its caret is where the RichEditor put the textarea, wide enough that the composition grows to the right without
// scrolling, as it does in a plain text field. When the composition ends the RichEditor's own layout comes back.

/** NSH's field inside an inert box: the textarea a RichEditor types through (a TextField's field is not inert). */
const PROXY = '.nsh-inert > textarea.nsh-field';
/** NSH's own inline styles of a field that a composition takes over, by field, to give back when it ends. */
const held = new WeakMap<HTMLTextAreaElement, Map<string, [mine: string, theirs: string]>>();

/** What a hidden copy of the field takes to measure its text as the field draws it. */
const TEXT = ['font', 'letter-spacing', 'word-spacing', 'font-kerning', 'font-feature-settings', 'font-variant-ligatures', 'text-transform', 'tab-size'];

let mirror: HTMLSpanElement | undefined;

/** How wide `text` is in `field`'s typography. */
function widthOf(field: HTMLTextAreaElement, text: string): number {
  if (!mirror) {
    mirror = document.createElement('span');
    mirror.setAttribute('aria-hidden', 'true');
    Object.assign(mirror.style, { position: 'fixed', left: '-9999px', top: '0', visibility: 'hidden', whiteSpace: 'pre', pointerEvents: 'none' });
    document.body.append(mirror);
  }
  const s = getComputedStyle(field);
  for (const p of TEXT) mirror.style.setProperty(p, s.getPropertyValue(p));
  mirror.textContent = text;
  return mirror.getBoundingClientRect().width;
}

function hold(field: HTMLTextAreaElement) {
  release(field);
  const at = field.selectionStart ?? field.value.length;
  const lines = field.value.slice(0, at).split('\n');
  const left = widthOf(field, lines.at(-1)!);
  const line = parseFloat(getComputedStyle(field).lineHeight) || field.getBoundingClientRect().height;
  const up = (lines.length - 1) * line;
  const set = new Map<string, [string, string]>();
  const put = (p: string, v: string) => {
    const theirs = field.style.getPropertyValue(p);
    field.style.setProperty(p, v);
    // as the browser keeps it (lengths rounded), to tell later whether NSH has set it since
    set.set(p, [field.style.getPropertyValue(p), theirs]);
  };
  put('white-space', 'pre');
  put('overflow', 'hidden');
  put('left', `${-left}px`);
  put('top', `${-up}px`);
  put('right', 'auto');
  put('bottom', 'auto');
  // room for the line up to the caret and a composition as wide as the window
  put('width', `${left + innerWidth}px`);
  put('height', `${up + line}px`);
  held.set(field, set);
  field.scrollTop = 0;
  field.scrollLeft = 0;
}

/** Gives the field back its own styles, except where NSH placed it again meanwhile. */
function release(field: HTMLTextAreaElement) {
  const set = held.get(field);
  if (!set) return;
  held.delete(field);
  for (const [p, [mine, theirs]] of set) {
    if (field.style.getPropertyValue(p) !== mine) continue;
    if (theirs) field.style.setProperty(p, theirs);
    else field.style.removeProperty(p);
  }
}

const proxy = (t: EventTarget | null) => (t instanceof HTMLTextAreaElement && t.matches(PROXY) ? t : null);

/** Starts holding RichEditor textareas still while they compose; on the page for good. */
export function steadyComposition() {
  document.addEventListener(
    'compositionstart',
    (e) => {
      const f = proxy(e.target);
      if (f) hold(f);
    },
    true,
  );
  for (const type of ['compositionend', 'blur']) {
    document.addEventListener(
      type,
      (e) => {
        const f = proxy(e.target);
        if (f) release(f);
      },
      true,
    );
  }
}
