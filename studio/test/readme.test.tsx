// The README's Studio pictures: one per feature, in English and Chinese, light and dark, on the web target.
// Each language runs against its own seeded project (see "Desktop app" in AGENTS.md):
//   node scripts/studio-seed.ts --lang en   then   node cli/moga.ts serve --project <dir> --port 8791
//   node scripts/studio-seed.ts             then   node cli/moga.ts serve --project <dir> --port 8790
//   nsh test --target web test/readme.test.tsx            (or --filter "readme en" for one language)
// Japanese and the other added languages (--filter "readme ja", "readme de", …) run against the English project on 8791;
// only the Studio's words change.
// Pictures land in out/readme/<feature>-<lang>-<scheme>.png; copy the ones the README shows to docs/readme/studio/.
import { open, test, type App } from 'nsh/test';
import { closePanel, pickFilter, compareSetting, pickOnFrame, openVersion, SEEDED } from './place';
import manifest from '../nsh.json';
import { said } from './said';

const LANGS = {
  en: {
    server: 'http://127.0.0.1:8791',
    ui: 'en',
    preview: 'en',
    chat: 'The button wobbles when it is pressed here; it looks shaky',
    note: 'Comment: The title holds too long and the last half second is dead; start the next move earlier',
    asset: 'Asset · ctaButton',
    composition: 'Composition Tobs teaser',
    format: 'Size, frame rate and background',
    feedback: 'Squashes its shape when pressed',
    version: 'End logo up to 260, readable now',
    step: 'Live footage, textures and glows instead of flat colour, with a slow push in',
  },
  zh: {
    server: 'http://127.0.0.1:8790',
    ui: 'zh-CN',
    preview: null,
    chat: '这里按钮按下的时候形状来回变形，看着很晃',
    note: '批注：标题停太久，最后半秒画面是死的，提前接下一个动作',
    asset: '素材 · ctaButton',
    composition: '合成 Tobs teaser',
    format: '画幅、帧率和背景',
    feedback: '按下时形状来回变形',
    version: '结尾 logo 放大到 260，看得清',
    step: '换成实拍素材、纹理和光效，镜头慢推',
  },
  // Japanese words on the English project: the Studio's own text is what is checked, not the project's
  ja: {
    server: 'http://127.0.0.1:8791',
    ui: 'ja',
    preview: 'en',
    chat: 'The button wobbles when it is pressed here; it looks shaky',
    note: 'コメント：The title holds too long and the last half second is dead; start the next move earlier',
    asset: '素材 · ctaButton',
    composition: 'コンポジション Tobs teaser',
    format: '画面サイズとフレームレート',
    feedback: '押すと形がぐにゃっと変わる',
    version: 'End logo up to 260, readable now',
    step: 'Live footage, textures and glows instead of flat colour, with a slow push in',
  },
  'zh-Hant': {
    server: 'http://127.0.0.1:8791',
    ui: 'zh-Hant',
    preview: 'en',
    chat: 'The button wobbles when it is pressed here; it looks shaky',
    note: '批註：The title holds too long and the last half second is dead; start the next move earlier',
    asset: '素材 · ctaButton',
    composition: '合成 Tobs teaser',
    format: '畫幅和幀率',
    feedback: '按下時形狀來回變形',
    version: 'End logo up to 260, readable now',
    step: 'Live footage, textures and glows instead of flat colour, with a slow push in',
  },
  ko: {
    server: 'http://127.0.0.1:8791',
    ui: 'ko',
    preview: 'en',
    chat: 'The button wobbles when it is pressed here; it looks shaky',
    note: '코멘트: The title holds too long and the last half second is dead; start the next move earlier',
    asset: '소재 · ctaButton',
    composition: '컴포지션 Tobs teaser',
    format: '화면 크기와 프레임 레이트',
    feedback: '누르면 모양이 찌그러진다',
    version: 'End logo up to 260, readable now',
    step: 'Live footage, textures and glows instead of flat colour, with a slow push in',
  },
  es: {
    server: 'http://127.0.0.1:8791',
    ui: 'es',
    preview: 'en',
    chat: 'The button wobbles when it is pressed here; it looks shaky',
    note: 'Comentario: The title holds too long and the last half second is dead; start the next move earlier',
    asset: 'Recurso · ctaButton',
    composition: 'Composición Tobs teaser',
    format: 'Tamaño y fotogramas por segundo',
    feedback: 'Se deforma al pulsarlo',
    version: 'End logo up to 260, readable now',
    step: 'Live footage, textures and glows instead of flat colour, with a slow push in',
  },
  de: {
    server: 'http://127.0.0.1:8791',
    ui: 'de',
    preview: 'en',
    chat: 'The button wobbles when it is pressed here; it looks shaky',
    note: 'Kommentar: The title holds too long and the last half second is dead; start the next move earlier',
    asset: 'Medium · ctaButton',
    composition: 'Komposition Tobs teaser',
    format: 'Größe und Bildrate',
    feedback: 'Verformt sich beim Drücken',
    version: 'End logo up to 260, readable now',
    step: 'Live footage, textures and glows instead of flat colour, with a slow push in',
  },
  fr: {
    server: 'http://127.0.0.1:8791',
    ui: 'fr',
    preview: 'en',
    chat: 'The button wobbles when it is pressed here; it looks shaky',
    note: 'Commentaire : The title holds too long and the last half second is dead; start the next move earlier',
    asset: 'Média · ctaButton',
    composition: 'Composition Tobs teaser',
    format: "Taille et fréquence d'images",
    feedback: 'Se déforme quand on appuie',
    version: 'End logo up to 260, readable now',
    step: 'Live footage, textures and glows instead of flat colour, with a slow push in',
  },
  pt: {
    server: 'http://127.0.0.1:8791',
    ui: 'pt-BR',
    preview: 'en',
    chat: 'The button wobbles when it is pressed here; it looks shaky',
    note: 'Comentário: The title holds too long and the last half second is dead; start the next move earlier',
    asset: 'Mídia · ctaButton',
    composition: 'Composição Tobs teaser',
    format: 'Tamanho e taxa de quadros',
    feedback: 'Deforma quando é pressionado',
    version: 'End logo up to 260, readable now',
    step: 'Live footage, textures and glows instead of flat colour, with a slow push in',
  },
} as const;
type Lang = keyof typeof LANGS;

const start = async (lang: Lang, colorScheme: 'light' | 'dark', storage: Record<string, string> = {}) => {
  const L = LANGS[lang];
  const app = await open('../App.tsx', {
    width: 1440,
    height: 900,
    colorScheme,
    network: 'live',
    storage: {
      'moga.ask-analytics': 'off',
      'moga.server': L.server,
      'moga.onboarded': '1',
      'moga.launcher': 'off',
      // the changelog dialog would cover every picture
      'moga.seen-version': manifest.version,
      'moga.settings': JSON.stringify({ ui: L.ui, lang: L.preview }),
      ...storage,
    },
  });
  await app.waitFor('id:stage-ready', { timeout: 30000 });
  // in a headless browser the page's first click only wakes it: spend it on the conversation's switch (it shows, so a
  // press that lands only flashes it)
  await app.drag('id:rail-chat', { x: 0, y: 0 });
  // the conversation and the preview with its tab column: History opens only for the pictures about it
  if (app.shows('id:handle-history')) await closePanel(app, 'history');
  return app;
};
const shot = (app: App, feature: string, lang: Lang, scheme: string, settle = 800) =>
  app.wait(settle).then(() => app.screenshot(`../out/readme/${feature}-${lang}-${scheme}.png`));
/** The label of the button that opens the conversation `title` (chat.open). */
const OPEN_CHAT: Record<Lang, (title: string) => string> = {
  en: (t) => `Open chat ${t}`,
  zh: (t) => `打开对话 ${t}`,
  ja: (t) => `チャット ${t} を開く`,
  'zh-Hant': (t) => `開啟對話 ${t}`,
  ko: (t) => `채팅 ${t} 열기`,
  es: (t) => `Abrir el chat ${t}`,
  de: (t) => `Chat ${t} öffnen`,
  fr: (t) => `Ouvrir le chat ${t}`,
  pt: (t) => `Abrir o chat ${t}`,
};
/** The conversation that has the agent's reply and its changes. */
const openChat = async (app: App, lang: Lang) => {
  // the Studio opens on the last conversation
  if (app.shows('id:messages')) return;
  if (!app.shows('id:sessions')) await app.press('id:rail-chat');
  // the Studio reopens the last conversation: the seeded one is already open
  if (app.shows('id:messages') && app.shows(`text:${LANGS[lang].chat}`)) return;
  await app.press('id:sessions');
  await app.press(`label:${OPEN_CHAT[lang](LANGS[lang].chat)}`);
  await app.waitFor('id:messages', { timeout: 15000 });
};

for (const lang of ['en', 'zh', 'ja', 'zh-Hant', 'ko', 'es', 'de', 'fr', 'pt'] as const)
  for (const scheme of ['light', 'dark'] as const) {
    const L = LANGS[lang];
    const name = (s: string) => `readme ${lang} ${scheme} ${s}`;

    test(
      name('workspace'),
      async () => {
        const app = await start(lang, scheme);
        await openChat(app, lang);
        await app.waitFor('id:turn-changes-mdemo02', { timeout: 15000 });
        // the conversation from its start: the circled moment, the agent's steps, then its changes
        // the agent's steps, opened under its reply
        if (app.shows('id:reply-work-toggle')) await app.press('id:reply-work-toggle');
        await app.scroll('id:messages', -20000);
        await shot(app, 'workspace', lang, scheme, 2500);

        // every conversation, and back
        await app.press('id:sessions');
        await app.waitFor('id:session-list', { timeout: 5000 });
        await shot(app, 'sessions', lang, scheme, 600);
        await app.press(`label:${OPEN_CHAT[lang](L.chat)}`);

        // @ in the composer: what is on screen, open tabs, feedback, assets
        await app.type('id:composer', '@');
        await app.waitFor('id:suggestions', { timeout: 5000 });
        await shot(app, 'mention', lang, scheme, 500);
        await app.type('id:composer', '');

        // a new conversation: ways to begin
        await app.press('id:new-chat');
        await app.waitFor('id:starters-try', { timeout: 10000 });
        await app.press('id:starters-try');
        await app.waitFor('id:starters', { timeout: 5000 });
        await shot(app, 'starters', lang, scheme, 600);

        // the composer's model menu: a model, not a product
        await app.press('id:engine-pick');
        await shot(app, 'models', lang, scheme, 3000);
        await app.keyboard.press('escape');
      },
      120000,
    );

    test(
      name('review'),
      async () => {
        const app = await start(lang, scheme);
        await openChat(app, lang);
        await app.waitFor('id:turn-changes-mdemo02', { timeout: 15000 });
        // the reply's changes listed; the logo's edit alone
        await app.press('id:turn-changes-mdemo02');
        await app.waitFor('id:compare-edits', { timeout: 10000 });
        await app.press(`id:compare-edits >> text:${L.version}`);
        await app.waitFor('id:stage-before', { timeout: 15000 });
        await compareSetting(app, 'look-side');
        await shot(app, 'compare', lang, scheme, 2000);
        await compareSetting(app, 'look-wipe');
        await shot(app, 'compare-wipe', lang, scheme, 1500);
        await compareSetting(app, 'look-side');
        await shot(app, 'review', lang, scheme, 800);

        // a whole step from the history: the flat teaser and the live-footage remake, side by side
        await openVersion(app, L.step);
        await shot(app, 'compare-step', lang, scheme, 3000);
      },
      120000,
    );

    test(
      name('preview'),
      async () => {
        const app = await start(lang, scheme);
        await openChat(app, lang);
        // the call to action picked on the preview, its stretch set on the feedback card, then judged
        await pickOnFrame(app, SEEDED.cta);
        await shot(app, 'pick', lang, scheme, 1500);
        await app.press('id:toolbar-range-add-end');
        await app.waitFor('id:toolbar-range-to', { timeout: 5000 });
        await app.drag('id:toolbar-range-to', { x: -60 });
        await app.press('id:toolbar-bad');
        await app.type('id:toolbar-draft', L.feedback);
        await shot(app, 'feedback', lang, scheme, 3000);
        // dragging the stretch's end took the playhead to before the button pops in (6.23 s): back to where it is drawn,
        // or the button alone is a black frame
        await app.clear('id:clock');
        await app.type('id:clock', String(SEEDED.cta));
        await app.submit('id:clock');
        await app.press('id:toolbar-focus');
        await shot(app, 'solo', lang, scheme, 1200);
        await app.press('id:toolbar-focus');

        // what was said is on the play bar's row; its icon (or its row in a chip's list) opens its comment (the label
        // without the kind before it)
        await app.press('id:toolbar-close');
        await app.press(await said(app, L.note.replace(/^[^：:]+[：:]\s*/, '')));
        await shot(app, 'comments-timeline', lang, scheme, 1500);

        // a region circled on the frame
        await app.drag('id:inspector', { x: 220, y: 120 });
        await shot(app, 'circle', lang, scheme, 600);
        await app.press('id:toolbar-close');

        // one asset on its own tab, next to the composition
        await app.keyboard.press('mod+k');
        await app.type('id:palette-input', 'ctaButton');
        await app.press('id:palette-row-asset:ctaButton');
        await app.waitFor('id:tab-asset-ctaButton', { timeout: 10000 });
        await app.drag('id:inspector', { x: 0 });
        await shot(app, 'asset-tab', lang, scheme, 4000);
        await app.press(`label:${L.composition}`);

        // the tab column lists the composition's own elements, top to bottom: a row picks its element as a click on
        // the frame does
        await app.waitFor('id:element-row-action', { timeout: 10000 });
        await app.press('id:element-row-action');
        await app.waitFor('id:selection-toolbar', { timeout: 5000 });
        await shot(app, 'elements', lang, scheme, 1500);
        await app.keyboard.press('escape');

        // the frame size and rate, from the composition tab's menu
        await app.rightClick('id:tab-composition-teaser');
        await app.press(`text:${L.format}`);
        await app.waitFor('id:format-dialog');
        await shot(app, 'format', lang, scheme, 500);
      },
      120000,
    );

    test(
      name('panels'),
      async () => {
        const app = await start(lang, scheme);
        await openChat(app, lang);
        await app.press('id:rail-library');
        await app.waitFor('id:browser', { timeout: 10000 });
        await shot(app, 'library', lang, scheme, 4000);
        await pickFilter(app, 'kind-asset');
        await pickFilter(app, 'media-video');
        await shot(app, 'library-media', lang, scheme, 3000);

        // History, from the preview's header: the project's versions, one of them compared with the one before
        await openVersion(app, L.version);
        await app.press('id:history-open');
        await app.waitFor('id:history-popup', { timeout: 10000 });
        if (app.shows('id:history-scope-project')) await app.press('id:history-scope-project');
        await shot(app, 'history', lang, scheme, 1500);
        await app.keyboard.press('Escape');

        await app.press('id:rail-home');
        await app.waitFor('id:launch-recent');
        await shot(app, 'projects', lang, scheme, 800);
        await app.press('id:launch-back');
      },
      120000,
    );

    test(
      name('market'),
      async () => {
        // the Marketplace, laid out as trymoga.app/market: projects, bundles, components and media from MOGA Hub
        const app = await start(lang, scheme);
        await app.press('id:rail-market');
        await app.waitFor('id:online-grid', { timeout: 20000 });
        await shot(app, 'market', lang, scheme, 3000);
        await app.press('id:market-kind-project');
        await shot(app, 'market-projects', lang, scheme, 3000);
      },
      120000,
    );

    test(
      name('settings'),
      async () => {
        const app = await start(lang, scheme);
        await openChat(app, lang);
        await app.press('id:rail-settings');
        await app.waitFor('id:settings-screen', { timeout: 5000 });
        await shot(app, 'settings', lang, scheme, 600);
        await app.press('id:settings-nav-general');
        await shot(app, 'settings-general', lang, scheme, 600);
        await app.press('id:settings-nav-agent');
        await shot(app, 'settings-agent', lang, scheme, 600);
        await app.press('id:settings-nav-keys');
        await shot(app, 'settings-keys', lang, scheme, 600);
        await app.press('id:settings-nav-panels');
        await shot(app, 'settings-panels', lang, scheme, 600);
        await app.press('id:settings-nav-diagnostics');
        await app.waitFor('id:diagnostics-errors', { timeout: 10000 });
        await shot(app, 'diagnostics', lang, scheme, 600);

        // the onboarding, offered from Settings
        await app.press('id:settings-nav-general');
        await app.press('id:settings-guide');
        await app.waitFor('id:guide-intro');
        await shot(app, 'guide', lang, scheme, 800);
      },
      120000,
    );
  }
