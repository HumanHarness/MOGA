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
  <Group
    id="card"
    y={(t) => {
      const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
      const k = t <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * t) * (cos(8.31187 * t) + 1.13389 * sin(8.31187 * t));
      const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.4), 0.4), 0, 1) : 0;
      return (from === 'bottom' ? 1 : -1) * (height * (enter === 'pop' ? 0.35 : 1.4) * (1 - k) + height * 1.4 * out);
    }}
    scale={(t) => {
      const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
      const k = t <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * t) * (cos(8.31187 * t) + 1.13389 * sin(8.31187 * t));
      const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.4), 0.4), 0, 1) : 0;
      return (enter === 'pop' ? 0.7 + 0.3 * k : 0.94 + 0.06 * k) - 0.04 * out;
    }}
    blur={(t) => {
      const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
      const k = t <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * t) * (cos(8.31187 * t) + 1.13389 * sin(8.31187 * t));
      const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.4), 0.4), 0, 1) : 0;
      return max(0, (1 - clamp(k, 0, 1)) * 10 * sc + out * 6 * sc);
    }}
    opacity={(t) => {
      const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
      const k = t <= 0 ? 0 : 1 - pow(2.718281828, -9.42478 * t) * (cos(8.31187 * t) + 1.13389 * sin(8.31187 * t));
      const out = duration > 0 ? clamp(ease('inOutCubic', t - (duration - 0.4), 0.4), 0, 1) : 0;
      return min(clamp(t / 0.18, 0, 1), 1 - out);
    }}
  >
    <Rect
      id="shadow-near"
      y={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 1 * sc;
      }}
      w={width}
      h={height}
      radius={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const r = look === 'banner' ? 22 * sc : look === 'toast' ? height / 2 : 6 * sc;
        return r;
      }}
      fill="rgba(0, 0, 0, 0.127)"
      blur={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 1 * sc;
      }}
    />
    {/* the deep shadow: a notification popping out of a screen casts a longer one */}
    <Rect
      id="shadow-far"
      when={enter !== 'pop'}
      y={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 10 * sc;
      }}
      w={width}
      h={height}
      radius={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const r = look === 'banner' ? 22 * sc : look === 'toast' ? height / 2 : 6 * sc;
        return r;
      }}
      fill="light-dark(rgba(0, 0, 0, 0.319), rgba(0, 0, 0, 0.782))"
      blur={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 15 * sc;
      }}
    />
    <Rect
      id="shadow-pop"
      when={enter === 'pop'}
      y={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 24 * sc;
      }}
      w={width}
      h={height}
      radius={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const r = look === 'banner' ? 22 * sc : look === 'toast' ? height / 2 : 6 * sc;
        return r;
      }}
      fill="light-dark(rgba(0, 0, 0, 0.484), rgba(0, 0, 0, 0.782))"
      blur={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 30 * sc;
      }}
    />
    {/* a banner is frosted: what is behind it blurred and saturated, then its surface at 86 % over that */}
    <Grade id="frost" when={look === 'banner'} blur={30} saturation={1.8}>
      <Rect id="frost-shape" w={width} h={height} radius={22 * (width / 330)} fill="#000" />
    </Grade>
    <Rect
      id="banner-plate"
      when={look === 'banner'}
      w={width}
      h={height}
      radius={22 * (width / 330)}
      fill="{md.sys.color.surface-container-lowest}"
      opacity={0.86}
    />
    <Rect id="toast-plate" when={look === 'toast'} w={width} h={height} radius={height / 2} fill="{md.sys.color.surface-container-highest}" />
    <Rect id="snackbar-plate" when={look === 'snackbar'} w={width} h={height} radius={6 * (height / 34)} fill="{md.sys.color.inverse-surface}" />
    {/* a hairline inside its edge and one outside it (not on a snackbar) */}
    <Rect
      id="inner-line"
      when={look !== 'snackbar'}
      w={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return width - 0.5 * sc;
      }}
      h={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return height - 0.5 * sc;
      }}
      radius={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const r = look === 'banner' ? 22 * sc : look === 'toast' ? height / 2 : 6 * sc;
        return max(0, r - 0.25 * sc);
      }}
      stroke="light-dark(rgba(255, 255, 255, 0.6), rgba(255, 255, 255, 0.12))"
      strokeWidth={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 0.5 * sc;
      }}
    />
    <Rect
      id="outer-line"
      when={look !== 'snackbar'}
      w={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return width + 0.5 * sc;
      }}
      h={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return height + 0.5 * sc;
      }}
      radius={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const r = look === 'banner' ? 22 * sc : look === 'toast' ? height / 2 : 6 * sc;
        return r + 0.25 * sc;
      }}
      stroke="{md.sys.color.outline-variant}"
      strokeWidth={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 0.5 * sc;
      }}
    />
    {/* banner: icon, then title and time over two lines of body */}
    <Row id="banner" when={look === 'banner'} gap={11 * (width / 330)} align="center">
      <Group id="banner-icon" w={38 * (width / 330)} h={38 * (width / 330)}>
        <Rect
          id="banner-tile"
          x={19 * (width / 330)}
          y={19 * (width / 330)}
          w={38 * (width / 330)}
          h={38 * (width / 330)}
          radius={9 * (width / 330)}
          fill="{md.sys.color.primary}"
        />
        <Text
          id="banner-letter"
          text={letter}
          font="flex"
          size={38 * 0.46 * (width / 330)}
          weight={700}
          color="{md.sys.color.on-primary}"
          x={19 * (width / 330)}
          y={19 * (width / 330)}
        />
      </Group>
      <Column id="banner-text" gap={1 * (width / 330)} align="start">
        <Row id="banner-head" w={width - 28 * (width / 330) - 49 * (width / 330)} justify="between" align="end">
          <Text id="banner-title" text={title} font="flex" size={15 * (width / 330)} weight={650} lineHeight={1.3} color="{md.sys.color.on-surface}" />
          <Text
            id="banner-time"
            text={stamp}
            font="flex"
            size={11.5 * (width / 330)}
            weight={400}
            lineHeight={1.27}
            color="{md.sys.color.on-surface-variant}"
            y={-1.17 * (width / 330)}
          />
        </Row>
        <Text
          id="banner-body"
          when={!empty(body)}
          text={body}
          font="flex"
          size={14 * (width / 330)}
          weight={400}
          lineHeight={1.28}
          w={width - 28 * (width / 330) - 49 * (width / 330)}
          wrap
          align="left"
          color="{md.sys.color.on-surface}"
        />
      </Column>
    </Row>
    {/* toast: a round icon and the title, centred in the pill */}
    <Row id="toast" when={look === 'toast'} x={-6 * (height / 40)} gap={10 * (height / 40)} align="center">
      <Group id="toast-icon" w={36 * (height / 40)} h={36 * (height / 40)}>
        <Ellipse id="toast-dot" x={18 * (height / 40)} y={18 * (height / 40)} w={36 * (height / 40)} h={36 * (height / 40)} fill="{md.sys.color.primary}" />
        <Text
          id="toast-letter"
          text={letter}
          font="flex"
          size={36 * 0.46 * (height / 40)}
          weight={700}
          color="{md.sys.color.on-primary}"
          x={18 * (height / 40)}
          y={18 * (height / 40)}
        />
      </Group>
      <Text id="toast-title" text={title} font="flex" size={15 * (height / 40)} weight={650} lineHeight={1.3} color="{md.sys.color.on-surface}" />
    </Row>
    {/* snackbar: the body at the left, the action at the right */}
    <Text
      id="snackbar-body"
      when={look === 'snackbar'}
      text={body}
      font="flex"
      size={14.5 * (height / 34)}
      weight={400}
      lineHeight={1.28}
      color="{md.sys.color.inverse-on-surface}"
      x={(t) => -width / 2 + 16 * (height / 34) + size('snackbar-body').w / 2}
    />
    <Text
      id="snackbar-action"
      when={look === 'snackbar' && !empty(action)}
      text={action}
      font="flex"
      size={14.5 * (height / 34)}
      weight={600}
      lineHeight={1.28}
      color="{md.sys.color.inverse-primary}"
      x={(t) => width / 2 - 16 * (height / 34) - size('snackbar-action').w / 2}
    />
  </Group>
);
