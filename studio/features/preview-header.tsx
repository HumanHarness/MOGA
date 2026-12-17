import { activeSource, ColourPicker } from './media-colour';
import { HoldOriginal } from './hold-original';
import { canvasZoom, ZoomMenu } from './preview-zoom';
import { composition, lint, reference } from '../store';
import { ReadOnlyChip } from './read-only';
import { SourceButton } from './source-button';
import { layerFocus } from './layer-focus';
import { PanelHeader } from '../ui/panel';
import { PREVIEW } from '../panels';
import { ExportButton } from './export';
import { PreviewQuality } from './preview-quality-menu';
import { CompareScope, comparing } from './compare';
import { HistoryButton } from './history-popover';
import { CheckCount } from './inbox';
import { StageRefresh } from './stage-refresh';
import { uses, UsedIn } from './used-in';
import { readerNow } from './project-access';
import { waiting as pendingMedia } from './media-state';
import { PreviewToolOptions, PreviewTools } from './preview-tools';
import { others, PresenceStack } from './presence';
import { followedNow, FollowChip } from './follow';
import { hasCamera } from './camera-tool';
import { t as tr } from 'nsh/i18n';
import { MediaChip } from './preview-media';
import { tsxShown } from './stage-page';
import { failed, refreshSlow, ready } from './preview-stage';

export function Toolbar(props: { still: () => boolean }) {
  const still = props.still;
  const frame = () => !!(composition() || tsxShown()) && !still();
  const picking = () => frame() && !comparing();
  return (
    <PanelHeader
      icon="video"
      title={tr('panel.preview')}
      handle={PREVIEW}
      groups={[
        { leading: true, priority: 2, when: () => !!composition() && uses().length > 0, render: () => <UsedIn /> },
        { leading: true, priority: 12, when: () => ready() && (failed() || refreshSlow()), render: () => <StageRefresh /> },
        {
          leading: true,
          priority: 10,
          when: () => !!(pendingMedia().coming.length || pendingMedia().failed.length || pendingMedia().elsewhere.length),
          render: () => <MediaChip />,
          compact: { width: 32, render: () => <MediaChip compact /> },
        },
        { leading: true, priority: 3, when: () => !!followedNow(), render: () => <FollowChip /> },
        { leading: true, priority: 11, when: readerNow, render: () => <ReadOnlyChip />, compact: { width: 32, render: () => <ReadOnlyChip compact /> } },
        { priority: 10, when: () => !!activeSource()?.colour, render: () => <HoldOriginal /> },
        { priority: 9, when: () => !!activeSource(), render: () => <ColourPicker /> },
        { leading: true, priority: 1, when: () => others().length > 0, render: () => <PresenceStack /> },
        {
          priority: 6,
          when: () => picking() || hasCamera(),
          render: () => <PreviewTools on={picking()} />,
          menu: () => <PreviewToolOptions on={picking()} />,
          compact: { width: 36, render: () => <PreviewTools on={picking()} compact /> },
        },
        { priority: 7, when: () => !!comparing(), render: () => <CompareScope /> },
        { priority: 8, when: () => !!canvasZoom()?.on(), render: () => <ZoomMenu /> },
        {
          priority: 4,
          when: frame,
          render: () => <PreviewQuality />,
          compact: { width: 36, render: () => <PreviewQuality compact /> },
        },
        { priority: 5, when: () => !!composition() && !still() && !!lint(), render: () => <CheckCount /> },
        { priority: 3, words: true, render: () => <HistoryButton /> },
        {
          priority: 2,
          when: () => !!(composition() || tsxShown()) && !comparing(),
          words: true,
          render: () => <SourceButton />,
        },
        {
          priority: 9,
          when: () => !!composition() && !reference() && !still() && !layerFocus(),
          words: true,
          render: () => <ExportButton />,
        },
      ]}
    />
  );
}
