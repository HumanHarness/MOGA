import { activeSource, ColourPicker } from './media-colour';
import { HoldOriginal } from './hold-original';
import { View } from 'nsh';
import { canvasZoom, showTitleSafe } from './preview-zoom';
import { Button, ButtonWords, IconButton } from '../ui/button';
import { previewFormat } from './preview-format';
import { withKeys } from '../key-store';
import { step } from './undo-step';
import { PreviewHistory } from './preview-history';
import { lint, reference, shownComposition } from '../store';
import { ReadOnlyChip } from './read-only';
import { SourceButton } from './source-button';
import { aloneId } from './alone';
import { PanelHeader } from '../ui/panel';
import { PREVIEW } from '../panels';
import { ExportButton, ExportProgress } from './export-menu';
import { PreviewQuality, PreviewMotion, PreviewRatio } from './preview-quality-menu';
import { hasMonitorView, MonitorView } from './monitor-view';
import { CompareScope, comparing } from './compare';
import { CheckCount } from './inbox';
import { StageRefresh } from './stage-refresh';
import { uses, UsedIn } from './used-in';
import { readerNow } from './project-access';
import { waiting as pendingMedia } from './media-state';
import { PreviewToolOptions, PreviewTools } from './preview-tools';
import { others, PresenceStack } from './presence';
import { followedNow, FollowChip } from './follow';
import { hasCamera } from './camera-tool';
import { seeing, viewable } from './viewpoint';
import { ViewpointChip } from './viewpoint-view';
import { t as tr } from 'nsh/i18n';
import { MediaChip } from './preview-media';
import { LookNote } from './graph-look';
import { lookingAt } from './held-mapping';
import { tsxShown } from './stage-page';
import { failed, refreshSlow, ready } from './preview-stage';
import { FullPreviewButton } from './full-preview';

/** Undo and redo the project's last change, as their keys do; their keys on hover. */
function Steps() {
  return (
    <View class="flex-row items-center gap-(--space-1)">
      <IconButton
        size="sm"
        icon="undo-2"
        label={tr('shortcut.undo')}
        hint={withKeys(tr('shortcut.undo'), 'undo')}
        onPress={() => void step('undo')}
        testID="preview-undo"
      />
      <IconButton
        size="sm"
        icon="redo-2"
        label={tr('shortcut.redo')}
        hint={withKeys(tr('shortcut.redo'), 'redo')}
        onPress={() => void step('redo')}
        testID="preview-redo"
      />
    </View>
  );
}

/** `steps`: undo and redo show (never while the project is only viewed, a take is recorded or a source is edited);
 * `film`: what shows plays, so it can take the whole screen. */
export function Toolbar(props: { still: () => boolean; steps: () => boolean; film: () => boolean }) {
  const still = props.still;
  const frame = () => !!tsxShown() && !still();
  const picking = () => frame() && !comparing();
  const source = () => !!tsxShown() && !comparing();
  const canExport = () => !!shownComposition() && !reference() && !still() && !aloneId();
  return (
    <PanelHeader
      icon="video"
      title={tr('panel.preview')}
      handle={PREVIEW}
      end={() => (
        <>
          <If when={props.film()}>
            <FullPreviewButton />
          </If>
          <If when={canExport()}>
            <View class="ml-(--space-2)">
              <ExportButton />
            </View>
          </If>
        </>
      )}
      footer={(close) => (
        <View class="gap-(--space-2)">
          <If when={source()}>
            <ButtonWords.Provider value={true}>
              <SourceButton close={close} />
            </ButtonWords.Provider>
          </If>
          <If when={canvasZoom()?.on()}>
            <View class="flex-row items-center gap-(--space-2)">
              <Button
                size="sm"
                label={tr('preview.safe_area')}
                icon="square-dashed"
                variant={showTitleSafe() ? 'tonal' : 'text'}
                onPress={() => showTitleSafe.set(!showTitleSafe())}
                testID="preview-safe-toggle"
              />
              <Button
                size="sm"
                label={tr('preview.zoom_fit')}
                icon="scan"
                variant="text"
                onPress={() => {
                  canvasZoom()?.whole();
                  close();
                }}
                testID="preview-fit"
              />
            </View>
          </If>
          <PreviewHistory close={close} />
        </View>
      )}
      groups={[
        {
          leading: true,
          pinned: true,
          priority: 20,
          when: () => picking() || hasCamera(),
          render: () => <PreviewTools on={picking()} />,
          menu: () => <PreviewToolOptions on={picking()} folded />,
          compact: { width: 142, render: () => <PreviewTools on={picking()} compact /> },
        },
        { leading: true, pinned: true, priority: 19, when: () => viewable() && seeing() !== 'camera', render: () => <ViewpointChip /> },
        { leading: true, priority: 2, when: () => uses().length > 0, render: () => <UsedIn /> },
        { leading: true, priority: 12, when: () => ready() && (failed() || refreshSlow()), render: () => <StageRefresh /> },
        {
          leading: true,
          priority: 10,
          when: () => !!(pendingMedia().coming.length || pendingMedia().failed.length || pendingMedia().elsewhere.length),
          render: () => <MediaChip />,
          compact: { width: 32, render: () => <MediaChip compact /> },
        },
        { leading: true, priority: 3, when: () => !!followedNow(), render: () => <FollowChip /> },
        { leading: true, pinned: true, priority: 18, when: () => !!lookingAt(), render: () => <LookNote /> },
        { leading: true, priority: 11, when: readerNow, render: () => <ReadOnlyChip />, compact: { width: 32, render: () => <ReadOnlyChip compact /> } },
        // folds after all but the tools, who is here and the title: pressed again and again while a film is worked on
        { priority: 15, pinned: true, words: true, when: props.steps, render: () => <Steps /> },
        { priority: 10, when: () => !!activeSource()?.colour, render: () => <HoldOriginal /> },
        { priority: 9, when: () => !!activeSource(), render: () => <ColourPicker /> },
        { priority: 7, when: () => !!comparing(), render: () => <CompareScope /> },
        { priority: 5, when: () => !!shownComposition() && !still() && !!lint(), render: () => <CheckCount /> },
        { priority: 6, when: canExport, render: () => <ExportProgress /> },
        {
          priority: 16,
          pinned: true,
          when: () => others().length > 0,
          render: () => <PresenceStack />,
          compact: { width: 48, render: () => <PresenceStack compact /> },
        },
        {
          priority: 14,
          pinned: true,
          when: frame,
          render: () => <PreviewQuality />,
          compact: { width: 32, render: () => <PreviewQuality compact /> },
        },
        {
          priority: 12,
          when: () => frame() && hasMonitorView(),
          render: () => <MonitorView />,
          compact: { width: 32, render: () => <MonitorView compact /> },
        },
        { priority: 9, when: frame, render: () => <PreviewMotion /> },
        { priority: 8, when: () => frame() && !!previewFormat(), render: () => <PreviewRatio /> },
      ]}
    />
  );
}
