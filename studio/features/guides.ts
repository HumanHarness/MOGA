// The walk-throughs the guide plays: each step points the cursor at one control (by its testID), says what it is for
// and, with `press`, clicks it so the person sees what really happens. Plain data, so a recording script or an agent
// (show_in_studio { guide }) can play the same steps.

export type GuideStep = {
  /** The control's testID. */
  target: string;
  title: string;
  /** What it is for, said while the cursor rests on it. */
  say: string;
  /** Click it when the person goes on: the same press their own click makes. */
  press?: boolean;
  /** Said once it has been clicked: what changed. */
  after?: string;
  /** A panel to show first, so the control is on screen. */
  open?: string;
};

export const GUIDES: Record<string, { title: string; steps: GuideStep[] }> = {
  studio: {
    title: 'Studio 导览',
    steps: [
      {
        target: 'rail-chat',
        title: '对话',
        say: '在 MOGA 里，做事的是 Agent。你在这里跟它说想要什么，它去改工程，预览马上跟着变。',
        open: 'chat',
      },
      {
        target: 'composer-box',
        title: '告诉它要什么',
        say: '直接写，比如「开头的标题再慢一点」。用 @ 引用素材或画面里的东西，用 / 选命令。',
        open: 'chat',
      },
      {
        target: 'play',
        title: '播放',
        say: '看它做出来的样子。空格键也能播放和暂停。',
        press: true,
        after: '正在播放。再点一下就停在这一帧。',
      },
      {
        target: 'play',
        title: '停下来',
        say: '停在你想说的那一帧上。',
        press: true,
        after: '停住了。现在说的反馈都会带上这个时间点。',
      },
      {
        target: 'stage-frame',
        title: '在画面上指给它看',
        say: '在画面上拖出一个框，或者点一下某个元素，就能对它说「好」「不好」，或者写一句反馈。Agent 会照着改。',
      },
      {
        target: 'rail-timeline',
        title: '时间线',
        say: '每一层在什么时候出现。双指左右滑动来回看，拖选一段可以引用到对话里。',
      },
      {
        target: 'rail-library',
        title: '素材',
        say: '工程里的图片、视频、字体和做好的合成都在这里，也可以把文件直接拖进来。',
        press: true,
        after: '素材面板打开了。拖一个素材到对话框里，就是在跟 Agent 说「用这个」。',
      },
      {
        target: 'rail-comments',
        title: '反馈',
        say: '你留下的每一条反馈都在这里，能看到 Agent 改了没有、改得对不对。',
        press: true,
        after: '面板的标题可以拖到别的地方，或者拖到另一个面板的标题上合成标签。导览到这里结束。',
      },
    ],
  },
};
