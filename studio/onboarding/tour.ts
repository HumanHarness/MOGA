// The beginner's tour as data: what to point at, what to say, what the person does there and what proves it happened.
// The guide overlay plays these steps; the recorder (test/tour.test.tsx) runs them in the real app for the tutorial
// video, so a step that stops matching the app fails there. The overlay plays `press` and `none`; `type` and `drop` are
// real in the recording and not yet in the overlay.

export type TourStep = {
  id: string;
  /** What is pointed at: `id:<testID>`. */
  target: string;
  title: string;
  /** One short sentence. */
  body: string;
  /** The card's text once the action happened. */
  after?: string;
  /** The panel to show first, so the target is on screen. */
  open?: string;
  /** What the person does there; `drop` is a file from the computer let go over the target. */
  action?: 'press' | 'type' | 'drop' | 'none';
  /** For `type`. */
  text?: string;
  /** `id:<testID>` of what shows once the step happened. */
  waitFor?: string;
  /** Ms to linger after. */
  hold?: number;
  /** Only where an agent can answer (the engine is ready). */
  needs?: 'agent';
  /** The recorder's own nsh selectors, where a testID cannot say it: where to act inside the target, a shortcut pressed first, what must show, what must go. */
  recorder?: { at?: string; key?: string; shows?: string; gone?: string };
};

export const beginnerTour: { id: string; title: string; steps: TourStep[] } = {
  id: 'beginner',
  title: '第一次用 MOGA',
  steps: [
    { id: 'projects', target: 'id:rail-home', title: '打开工程', body: '先点左上角的「全部工程」。', action: 'press', waitFor: 'id:launch-recent', hold: 1500 },
    {
      id: 'open-project',
      target: 'id:launch-recent',
      title: '打开工程',
      body: '点一个工程，这个窗口就换到它。',
      after: '片子打开了。',
      action: 'press',
      waitFor: 'id:stage-ready',
      hold: 2000,
      recorder: { at: 'id:launch-recent >> label:打开工程 Tobs' },
    },
    {
      id: 'library',
      target: 'id:rail-library',
      title: '放进素材',
      body: '「素材」里是工程用到的所有东西。',
      action: 'press',
      waitFor: 'id:browser',
      hold: 1500,
    },
    { id: 'import', target: 'id:import', title: '放进素材', body: '点「添加素材」从电脑里选文件。', open: 'library', action: 'none', hold: 1600 },
    {
      id: 'drop',
      target: 'id:browser',
      title: '放进素材',
      body: '也可以直接把文件拖进来。',
      after: '放进来了。',
      open: 'library',
      action: 'drop',
      waitFor: 'id:notice',
      hold: 2000,
      recorder: { shows: 'id:browser >> text:海报.png' },
    },
    { id: 'play', target: 'id:play', title: '在画面上点一下', body: '从头放一遍看看。', action: 'press', hold: 0, recorder: { key: 'home' } },
    { id: 'pause', target: 'id:play', title: '在画面上点一下', body: '看到不对的地方就停下。', action: 'press', hold: 1500 },
    {
      id: 'pick',
      target: 'id:stage-frame',
      title: '在画面上点一下',
      body: '点一下画面里的卡片。',
      after: '选中了，旁边出来一张反馈卡。',
      action: 'press',
      waitFor: 'id:feedback-card',
      hold: 1600,
      recorder: { at: 'id:inspector' },
    },
    { id: 'bad', target: 'id:card-bad', title: '说哪里不好', body: '觉得不好，就点 👎。', action: 'press', waitFor: 'id:feedback-draft', hold: 1500 },
    {
      id: 'reason',
      target: 'id:feedback-draft',
      title: '说哪里不好',
      body: '用一句话说原因。',
      action: 'type',
      text: '卡片弹得太厉害，像玩具',
      waitFor: 'id:feedback-submit',
      hold: 1500,
    },
    {
      id: 'save',
      target: 'id:feedback-submit',
      title: '说哪里不好',
      body: '点「存档」，记下这条。',
      after: '存成反例了。',
      action: 'press',
      hold: 1800,
      recorder: { gone: 'id:feedback-draft' },
    },
    {
      id: 'quote',
      target: 'id:card-quote',
      title: '发给 AI',
      body: '点「引用到对话」，把它带进对话。',
      action: 'press',
      waitFor: 'id:composer-box',
      hold: 1500,
      needs: 'agent',
    },
    {
      id: 'new-chat',
      target: 'id:new-chat',
      title: '发给 AI',
      body: '开一个新对话。',
      open: 'chat',
      action: 'press',
      waitFor: 'id:composer-box',
      hold: 1500,
      needs: 'agent',
    },
    {
      id: 'ask',
      target: 'id:composer-box',
      title: '发给 AI',
      body: '一句话告诉 AI 想怎么改。',
      open: 'chat',
      action: 'type',
      text: '卡片弹得太厉害，收一点',
      hold: 1500,
      needs: 'agent',
      recorder: { at: 'id:composer' },
    },
    {
      id: 'send',
      target: 'id:send',
      title: '发给 AI',
      body: '发出去，AI 会自己改片子。',
      after: 'AI 改好了。',
      open: 'chat',
      action: 'press',
      waitFor: 'id:message-agent',
      hold: 3000,
      needs: 'agent',
      recorder: { shows: 'label:停止', gone: 'label:停止' },
    },
    { id: 'see', target: 'id:scene-team', title: '看结果', body: '回到卡片这一幕。', action: 'press', hold: 1500, needs: 'agent' },
    { id: 'close', target: 'id:card-close', title: '看结果', body: '收起反馈卡。', action: 'press', hold: 1500, needs: 'agent' },
    { id: 'replay', target: 'id:play', title: '看结果', body: '放一遍改好的。', action: 'press', hold: 0, needs: 'agent' },
    { id: 'replay-pause', target: 'id:play', title: '看结果', body: '看完停下。', action: 'press', hold: 1800, needs: 'agent' },
    {
      id: 'preview-more',
      target: 'id:header-more-preview',
      title: '记住了',
      body: '预览右上角的「更多」里能看最近的版本。',
      open: 'preview',
      action: 'press',
      waitFor: 'id:history-open',
      hold: 800,
    },
    {
      id: 'feedback',
      target: 'id:history-open',
      title: '记住了',
      body: '打开完整历史记录，查看这个合成改过的每个版本。',
      open: 'preview',
      action: 'press',
      waitFor: 'id:history-popup',
      hold: 1500,
    },
    {
      id: 'remembered',
      target: 'id:history-popup >> text:卡片弹得太厉害，像玩具',
      title: '记住了',
      body: '为你这条反馈改的版本，标题下写着你说的话。点一下，看改之前和之后。',
      after: '这条反例存好了，以后每次检查都会对照。',
      action: 'press',
      waitFor: 'id:history-popup',
      hold: 2400,
      recorder: { shows: 'id:history-popup >> text:卡片弹得太厉害，像玩具' },
    },
  ],
};
