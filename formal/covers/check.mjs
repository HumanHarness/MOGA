import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'LibraryCovers', { Shared: 'KeepsPaint violated', ParentList: 'KeepsPaint violated', PerCover: 'pass' }, [
  {
    module: 'PreviewReads',
    expect: { SingleHit: 'ShowsPlayhead violated', ComponentWatch: 'ReloadMatchesDependency violated', ReadOnly: 'pass' },
  },
  { module: 'CompareDocuments', expect: { CompareWeb: 'KeepsNewerVersion violated', LatestDocument: 'pass' } },
  { module: 'GeometryQueries', expect: { KindOnly: 'ReplyBelongsToSelection violated', KeepWaiter: 'ReplyBelongsToSelection violated', OwnedQuery: 'pass' } },
]);
