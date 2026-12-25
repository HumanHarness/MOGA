// <toast-note> (examples/product-ui/components/toast-note): a notification that drops in on a spring and leaves at the
// element's end. Three looks: banner (a frosted system notification: app icon, title and time, two lines of body),
// toast (a compact pill) and snackbar (a dark bar with an action). Drawn in the scheme's own colours, so it follows light
// and dark. It fills a `width` × `height` box centred where it is placed (the stage's element box: size the element to
// the notification), its type scaled with the box (a banner designed 330 wide, a toast 40 high, a snackbar 34 high).
//
// The icon is a letter: the stage's `icon`, or the first letter of `app` or `title`, which the converter works out
// and passes as `letter` (`implied` in engine/convert.ts); a picture as the icon waits for an image parameter, and
// the banner icon's gradient (primary to tertiary) for gradients of colour tokens, so it is primary. The stage's
// `time` is `stamp` here (`renamed`). Its shadows are black, blended in linear light at the opacity that darkens as the
// stage's sRGB blend does. It springs in over half a second (the stage's felt spring, bounce 0.25), sharpening as it
// lands, and leaves over the last 0.4 s.
import ToastNoteCard from './toast-note/card.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2.5}};

export const params = {
  look: { type: 'string', default: 'banner', group: 'Look' },
  title: { type: 'string', default: 'Render finished', group: 'Text', translate: true },
  body: { type: 'string', default: 'Launch film, cut 3 is ready to share', group: 'Text', translate: true },
  stamp: { type: 'string', default: 'now', group: 'Text', translate: true },
  letter: { type: 'string', default: 'S', group: 'Text' },
  action: { type: 'string', default: 'Undo', group: 'Text', translate: true },
  from: { type: 'string', default: 'top', group: 'Look' },
  enter: { type: 'string', default: 'drop', group: 'Look' },
  width: { type: 'number', default: 400, min: 1, group: 'Box' },
  height: { type: 'number', default: 90, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <ToastNoteCard
      id="card"
      action={action}
      blur={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const k = t <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * t) * (cos(8.31187 * t) + 1.13389 * sin(8.31187 * t));
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.4), 0.4), 0, 1) : 0;
        return max(0, (1 - clamp(k, 0, 1)) * 10 * sc + out * 6 * sc);
      }}
      body={body}
      enter={enter}
      height={height}
      letter={letter}
      look={look}
      opacity={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const k = t <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * t) * (cos(8.31187 * t) + 1.13389 * sin(8.31187 * t));
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.4), 0.4), 0, 1) : 0;
        return min(clamp(t / 0.18, 0, 1), 1 - out);
      }}
      scale={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const k = t <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * t) * (cos(8.31187 * t) + 1.13389 * sin(8.31187 * t));
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.4), 0.4), 0, 1) : 0;
        return (enter === 'pop' ? 0.7 + 0.3 * k : 0.94 + 0.06 * k) - 0.04 * out;
      }}
      stamp={stamp}
      title={title}
      width={width}
      y={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const k = t <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * t) * (cos(8.31187 * t) + 1.13389 * sin(8.31187 * t));
        const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.4), 0.4), 0, 1) : 0;
        return (from === 'bottom' ? 1 : -1) * (height * (enter === 'pop' ? 0.35 : 1.4) * (1 - k) + height * 1.4 * out);
      }}
    />
  </Group>
);
