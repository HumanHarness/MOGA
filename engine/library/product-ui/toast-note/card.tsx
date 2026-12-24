export const params = {
  look: { type: 'string', default: 'banner', group: 'Look' },
  title: { type: 'string', default: 'Render finished', group: 'Text', translate: true },
  body: { type: 'string', default: 'Launch film, cut 3 is ready to share', group: 'Text', translate: true },
  stamp: { type: 'string', default: 'now', group: 'Text', translate: true },
  letter: { type: 'string', default: 'S', group: 'Text' },
  action: { type: 'string', default: 'Undo', group: 'Text', translate: true },
  enter: { type: 'string', default: 'drop', group: 'Look' },
  width: { type: 'number', default: 400, min: 1, group: 'Box' },
  height: { type: 'number', default: 90, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <Rect
      id="shadow-near"
      blur={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 1 * sc;
      }}
      fill="rgba(0, 0, 0, 0.127)"
      h={height}
      radius={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const r = look === 'banner' ? 22 * sc : look === 'toast' ? height / 2 : 6 * sc;
        return r;
      }}
      w={width}
      y={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 1 * sc;
      }}
    />
    {/* the deep shadow: a notification popping out of a screen casts a longer one */}
    <Rect
      id="shadow-far"
      blur={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 15 * sc;
      }}
      fill="light-dark(rgba(0, 0, 0, 0.319), rgba(0, 0, 0, 0.782))"
      h={height}
      radius={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const r = look === 'banner' ? 22 * sc : look === 'toast' ? height / 2 : 6 * sc;
        return r;
      }}
      w={width}
      when={enter !== 'pop'}
      y={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 10 * sc;
      }}
    />
    <Rect
      id="shadow-pop"
      blur={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 30 * sc;
      }}
      fill="light-dark(rgba(0, 0, 0, 0.484), rgba(0, 0, 0, 0.782))"
      h={height}
      radius={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        const r = look === 'banner' ? 22 * sc : look === 'toast' ? height / 2 : 6 * sc;
        return r;
      }}
      w={width}
      when={enter === 'pop'}
      y={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return 24 * sc;
      }}
    />
    {/* a banner is frosted: what is behind it blurred and saturated, then its surface at 86 % over that */}
    <Grade id="frost" blur={30} saturation={1.8} when={look === 'banner'}>
      <Rect id="frost-shape" fill="#000" h={height} radius={22 * (width / 330)} w={width} />
    </Grade>
    <Rect
      id="banner-plate"
      fill="{md.sys.color.surface-container-lowest}"
      h={height}
      opacity={0.86}
      radius={22 * (width / 330)}
      w={width}
      when={look === 'banner'}
    />
    <Rect id="toast-plate" fill="{md.sys.color.surface-container-highest}" h={height} radius={height / 2} w={width} when={look === 'toast'} />
    <Rect id="snackbar-plate" fill="{md.sys.color.inverse-surface}" h={height} radius={6 * (height / 34)} w={width} when={look === 'snackbar'} />
    {/* a hairline inside its edge and one outside it (not on a snackbar) */}
    <Rect
      id="inner-line"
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
      w={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return width - 0.5 * sc;
      }}
      when={look !== 'snackbar'}
    />
    <Rect
      id="outer-line"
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
      w={(t) => {
        const sc = look === 'banner' ? width / 330 : height / (look === 'toast' ? 40 : 34);
        return width + 0.5 * sc;
      }}
      when={look !== 'snackbar'}
    />
    {/* banner: icon, then title and time over two lines of body */}
    <Row id="banner" align="center" gap={11 * (width / 330)} when={look === 'banner'}>
      <Layer id="banner-icon" h={38 * (width / 330)} w={38 * (width / 330)}>
        <Rect
          id="banner-tile"
          fill="{md.sys.color.primary}"
          h={38 * (width / 330)}
          radius={9 * (width / 330)}
          w={38 * (width / 330)}
          x={19 * (width / 330)}
          y={19 * (width / 330)}
        />
        <Text
          id="banner-letter"
          color="{md.sys.color.on-primary}"
          font="flex"
          size={38 * 0.46 * (width / 330)}
          text={letter}
          weight={700}
          x={19 * (width / 330)}
          y={19 * (width / 330)}
        />
        <Draw id="draw" in={[ref('banner-tile'), ref('banner-letter')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
      <Column id="banner-text" align="start" gap={1 * (width / 330)}>
        <Row id="banner-head" align="end" justify="between" w={width - 28 * (width / 330) - 49 * (width / 330)}>
          <Text id="banner-title" color="{md.sys.color.on-surface}" font="flex" lineHeight={1.3} size={15 * (width / 330)} text={title} weight={650} />
          <Text
            id="banner-time"
            color="{md.sys.color.on-surface-variant}"
            font="flex"
            lineHeight={1.27}
            size={11.5 * (width / 330)}
            text={stamp}
            weight={400}
            y={-1.17 * (width / 330)}
          />
        </Row>
        <Text
          id="banner-body"
          align="left"
          color="{md.sys.color.on-surface}"
          font="flex"
          lineHeight={1.28}
          size={14 * (width / 330)}
          text={body}
          w={width - 28 * (width / 330) - 49 * (width / 330)}
          weight={400}
          when={!empty(body)}
          wrap={true}
        />
      </Column>
    </Row>
    {/* toast: a round icon and the title, centred in the pill */}
    <Row id="toast" align="center" gap={10 * (height / 40)} when={look === 'toast'} x={-6 * (height / 40)}>
      <Layer id="toast-icon" h={36 * (height / 40)} w={36 * (height / 40)}>
        <Ellipse id="toast-dot" fill="{md.sys.color.primary}" h={36 * (height / 40)} w={36 * (height / 40)} x={18 * (height / 40)} y={18 * (height / 40)} />
        <Text
          id="toast-letter"
          color="{md.sys.color.on-primary}"
          font="flex"
          size={36 * 0.46 * (height / 40)}
          text={letter}
          weight={700}
          x={18 * (height / 40)}
          y={18 * (height / 40)}
        />
        <Draw id="draw" in={[ref('toast-dot'), ref('toast-letter')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
      <Text id="toast-title" color="{md.sys.color.on-surface}" font="flex" lineHeight={1.3} size={15 * (height / 40)} text={title} weight={650} />
    </Row>
    {/* snackbar: the body at the left, the action at the right */}
    <Text
      id="snackbar-body"
      color="{md.sys.color.inverse-on-surface}"
      font="flex"
      lineHeight={1.28}
      size={14.5 * (height / 34)}
      text={body}
      weight={400}
      when={look === 'snackbar'}
      x={(t) => -width / 2 + 16 * (height / 34) + size('snackbar-body').w / 2}
    />
    <Text
      id="snackbar-action"
      color="{md.sys.color.inverse-primary}"
      font="flex"
      lineHeight={1.28}
      size={14.5 * (height / 34)}
      text={action}
      weight={600}
      when={look === 'snackbar' && !empty(action)}
      x={(t) => width / 2 - 16 * (height / 34) - size('snackbar-action').w / 2}
    />
  </Group>
);
