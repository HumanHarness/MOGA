// Compile-only tests run by pnpm typecheck.
import { rpcOperation } from '../ops/operation.ts';
import { requestOperation } from '../studio/operation-client.ts';

async function elementParams(base: string) {
  const body = await (await requestOperation(base, 'element_params', { composition: 'main', element: 'title' })).json();
  if (body.ok) {
    body.result.params.map((p) => p.name);
    // @ts-expect-error the service has no such result field
    void body.result.parameters;
  }
  // @ts-expect-error element is required
  void requestOperation(base, 'element_params', { composition: 'main' });
  // @ts-expect-error the operation name must exist
  void requestOperation(base, 'element_param', { composition: 'main', element: 'title' });
}
void elementParams;

async function library(base: string) {
  const listing = await (await requestOperation(base, 'browse', { scope: 'here', kind: ['asset'], sort: 'name' })).json();
  if (listing.ok) {
    listing.result.folders.map((folder) => folder.path);
    // @ts-expect-error a library row has a name
    listing.result.items.map((item) => item.filename);
  }
  // @ts-expect-error only local library scopes go to browse
  void requestOperation(base, 'browse', { scope: 'cloud' });
  // @ts-expect-error moving a folder requires its destination
  void requestOperation(base, 'rename_folder', { folder: 'cards' });
}
void library;

function invalidFrameQueries(base: string) {
  // @ts-expect-error a stretch starts at one time
  void requestOperation(base, 'elements_at', { composition: 'teaser', t: [0, 1], to: 2 });
  // @ts-expect-error a frame query needs a composition or an asset
  void requestOperation(base, 'elements_at', { t: 0 });
  // @ts-expect-error nearest elements are ranked on one frame
  void requestOperation(base, 'elements_at', { asset: 'card', t: 0, to: 1, near: ['title'] });
}
void invalidFrameQueries;

async function judgedExamples(base: string) {
  const said = { verdict: 'good', note: 'The title lands on the beat' } as const;
  const region = { x: 1, y: 2, w: 10, h: 20 };
  const mark = await (
    await requestOperation(base, 'mark_example', {
      ...said,
      scope: 'element',
      composition: 'main',
      element: 'title',
      from: 1,
      to: 2,
      message: 'Keep the title',
    })
  ).json();
  if (mark.ok) {
    mark.result.verdict.toUpperCase();
    mark.result.layer?.toLowerCase();
    // @ts-expect-error listing supplies the address
    void mark.result.address;
    // @ts-expect-error only get_example returns the snapshot
    void mark.result.snapshot;
    // @ts-expect-error the stored element id is called layer
    void mark.result.element;
  }
  void requestOperation(base, 'mark_example', { ...said, scope: 'asset', asset: 'title' });
  void requestOperation(base, 'mark_example', { ...said, scope: 'reference', reference: 'media/film.mp4', from: 1, to: 2, region });
  void requestOperation(base, 'mark_example', { ...said, scope: 'frame', composition: 'main', t: 0, elements: ['title'], region });
  // @ts-expect-error a verdict needs words
  void requestOperation(base, 'mark_example', { verdict: 'bad', scope: 'composition', composition: 'main' });
  // @ts-expect-error an element judgement needs the element
  void requestOperation(base, 'mark_example', { ...said, scope: 'element', composition: 'main' });
  // @ts-expect-error a track judgement needs the track
  void requestOperation(base, 'mark_example', { ...said, scope: 'track', composition: 'main' });
  // @ts-expect-error a reference judgement needs the video path
  void requestOperation(base, 'mark_example', { ...said, scope: 'reference', composition: 'main' });
  // @ts-expect-error an asset judgement names only an asset
  void requestOperation(base, 'mark_example', { ...said, scope: 'asset', asset: 'title', composition: 'main' });
  // @ts-expect-error a circled frame needs a complete rectangle
  void requestOperation(base, 'mark_example', { ...said, scope: 'frame', composition: 'main', region: { x: 0, y: 0 } });
  const removed = await (await requestOperation(base, 'remove_example', { id: 'x1234', basis: ['taste'] })).json();
  if (removed.ok) {
    removed.result.removed.toLowerCase();
    // @ts-expect-error removal returns only the removed id
    void removed.result.id;
  }
  // @ts-expect-error removal needs an id
  void requestOperation(base, 'remove_example', {});
}
void judgedExamples;

async function changeReview(base: string) {
  const range = { from: 'c1', to: 'c2' };
  const changes = await (await requestOperation(base, 'changes', { ...range, plays: true })).json();
  if (changes.ok) {
    changes.result.units[0]?.plays?.map((p) => p.from);
    changes.result.basis?.map((b) => b.title);
    // @ts-expect-error conflicts on a unit name the field, not the unit again
    void changes.result.units[0]?.conflicts?.[0]?.unit;
  }
  const batches = await (await requestOperation(base, 'pending_changes', { all: true, limit: 1 })).json();
  if (batches.ok) {
    batches.result[0]?.pending.map((u) => u.feedback?.map((f) => f.text));
    // @ts-expect-error units counts the whole batch; pending contains the units still waiting
    batches.result[0]?.units.map(() => true);
  }
  const review = await (await requestOperation(base, 'review_change', { commit: 'c2', decision: 'rollback', feedback: 'Too large', force: true })).json();
  if (review.ok && review.result.decision === 'rolled_back') {
    review.result.conflicts.map((c) => [c.unit, c.path, c.before, c.after, c.now]);
    review.result.reopened?.map((id) => id);
    // @ts-expect-error a rollback can reopen feedback; only acceptance can answer it
    void review.result.answered;
  } else if (review.ok && review.result.decision === 'accepted') {
    review.result.answered?.map((id) => id);
    review.result.tuned?.map((t) => t.person);
    // @ts-expect-error only a rollback reports the fields left in place
    void review.result.conflicts;
  }
  // @ts-expect-error a change needs a starting commit or a single commit
  void requestOperation(base, 'changes', { to: 'c2' });
  // @ts-expect-error a review needs the person's decision
  void requestOperation(base, 'review_change', range);
  // @ts-expect-error force applies to a rollback
  void requestOperation(base, 'review_change', { ...range, decision: 'accept', force: true });
  // @ts-expect-error a tuned value needs its field path
  void requestOperation(base, 'review_change', { ...range, decision: 'accept', tune: [{ unit: 'c:main/title', value: 10 }] });
  // @ts-expect-error a rollback reason is text
  void requestOperation(base, 'review_change', { ...range, decision: 'rollback', feedback: ['f1'] });
}
void changeReview;

function incompleteReviewHandler() {
  rpcOperation('review_change', {
    fr: 'FR1',
    description: 'Take back the changed fields',
    // @ts-expect-error a rollback reply must carry the conflicts it left in place
    run: () => ({ decision: 'rolled_back', units: [], files: [], skipped: [], notes: {} }),
  });
}
void incompleteReviewHandler;

async function versions(base: string) {
  const list = await (await requestOperation(base, 'history', { composition: 'main', element: 'title', limit: 20 })).json();
  if (list.ok) {
    list.result.map((c) => [c.parent, c.author.kind, c.changes.map((f) => f.after)]);
    // @ts-expect-error listing a version leaves out its file tree
    void list.result[0]?.tree;
  }
  const file = { commit: 'version', path: 'moga.json' };
  // @ts-expect-error this combination reads the historical file
  void requestOperation(base, 'history', file);
  // @ts-expect-error a range returns changes
  void requestOperation(base, 'history', { from: 'first', to: 'last' });
  // @ts-expect-error pending lists batches
  void requestOperation(base, 'history', { pending: true });
  // @ts-expect-error a snapshot needs its name
  void requestOperation(base, 'snapshot', {});
  const snap = await (await requestOperation(base, 'snapshot', { name: 'First cut' })).json();
  if (snap.ok) {
    void snap.result.tree['moga.json'];
    // @ts-expect-error a snapshot returns the commit itself
    void snap.result.commit;
  }
}
void versions;

async function restoreAndRevert(base: string) {
  const commit = 'c1';
  void requestOperation(base, 'restore', { commit, paths: ['TASTE.md'], before: true });
  const restored = await (await requestOperation(base, 'restore', { commit, composition: 'main', element: 'title', message: 'Restore title' })).json();
  if (restored.ok) {
    restored.result.to?.toUpperCase();
    restored.result.files.map((file) => file.toUpperCase());
    // @ts-expect-error a restore returns the destination, not the id of the commit it recorded
    void restored.result.id;
  }
  // @ts-expect-error supply the commit to restore
  void requestOperation(base, 'restore', { before: true });
  // @ts-expect-error restoring an element requires its composition
  void requestOperation(base, 'restore', { commit, element: 'title' });
  // @ts-expect-error select a composition file by path or an element by id
  void requestOperation(base, 'restore', { commit, composition: 'main' });
  // @ts-expect-error file and element targets are distinct
  void requestOperation(base, 'restore', { commit, paths: [], composition: 'main', element: 'title' });
  // @ts-expect-error revert takes back one whole change
  void requestOperation(base, 'revert', { commit, paths: ['TASTE.md'] });
  const reverted = await (await requestOperation(base, 'revert', { commit })).json();
  if (reverted.ok) {
    // @ts-expect-error an already undone change has no new commit
    reverted.result.id.toUpperCase();
    // @ts-expect-error conflicts reject the request
    void reverted.result.conflicts;
  }
}
void restoreAndRevert;

async function undoAndRedo(base: string) {
  // @ts-expect-error undo takes the most recent change
  void requestOperation(base, 'undo', { commit: 'c1' });
  // @ts-expect-error redo takes no arguments
  void requestOperation(base, 'redo', { redoes: 'c1' });
  const undo = await (await requestOperation(base, 'undo', {})).json();
  if (undo.ok) {
    undo.result.undoes?.toUpperCase();
    // @ts-expect-error only redo reports redoes
    void undo.result.redoes;
  }
  const redo = await (await requestOperation(base, 'redo', {})).json();
  if (redo.ok) {
    redo.result.redoes?.toUpperCase();
    // @ts-expect-error only undo reports undoes
    void redo.result.undoes;
  }
}
void undoAndRedo;

async function choices(base: string) {
  const list = await (await requestOperation(base, 'list_tokens', { type: 'spring', seed: 'forest-green', variant: 'vibrant', composition: 'main' })).json();
  if (list.ok) {
    list.result.map((t) => [t.ref, t.type, t.value, t.light, t.dark, t.own, t.kit, t.uses, t.description, t.name, t.settle, t.feel?.bounce, t.feel?.dur]);
    // @ts-expect-error a token has a ref
    void list.result[0]?.id;
  }
  // @ts-expect-error the seed is a name
  void requestOperation(base, 'list_tokens', { seed: 3 });
  const fonts = await (await requestOperation(base, 'list_fonts', {})).json();
  if (fonts.ok) {
    fonts.result.bundled.concat(fonts.result.system);
    // @ts-expect-error the operation returns two font lists
    void fonts.result.families;
  }
  // @ts-expect-error fonts take no filter
  void requestOperation(base, 'list_fonts', { type: 'system' });
}
void choices;

async function tokenWrites(base: string) {
  const put = await (await requestOperation(base, 'put_token', { ref: 'brand.red', name: 'Red' })).json();
  if (put.ok) {
    put.result.token.toUpperCase();
    put.result.uses.toFixed();
    // @ts-expect-error only deletion reports replacements
    void put.result.replaced;
  }
  // @ts-expect-error every token write needs a ref
  void requestOperation(base, 'put_token', { value: 14 });
  // @ts-expect-error token types come from the project's supported types
  void requestOperation(base, 'put_token', { ref: 'title', type: 'size', value: 14 });
  // @ts-expect-error the replacement must name another token
  void requestOperation(base, 'delete_token', { ref: 'brand.red', replace: 1 });
  // @ts-expect-error a token ref is text
  void requestOperation(base, 'delete_token', { ref: 9 });
  const removed = await (await requestOperation(base, 'delete_token', { ref: '{brand.red}', replace: '{brand.blue}' })).json();
  if (removed.ok) {
    removed.result.deleted.toUpperCase();
    removed.result.replaced.toFixed();
    removed.result.with?.toUpperCase();
    // @ts-expect-error only put_token returns uses
    void removed.result.uses;
  }
}
void tokenWrites;

async function tokenImport(base: string, project: string) {
  // @ts-expect-error imports need the source project's id
  void requestOperation(base, 'import_tokens', { refs: ['brand.red'] });
  // @ts-expect-error refs are token names
  void requestOperation(base, 'import_tokens', { project, refs: [1] });
  // @ts-expect-error a conflict can only be replaced or copied
  void requestOperation(base, 'import_tokens', { project, conflicts: 'skip' });
  const reply = await (await requestOperation(base, 'import_tokens', { project, refs: ['brand.red'], conflicts: 'copy', message: 'Copy red' })).json();
  if (reply.ok) {
    reply.result.imported[0]?.as?.toUpperCase();
    reply.result.shared[0]?.toUpperCase();
    // @ts-expect-error a shared token is its ref
    void reply.result.shared[0].ref;
    // @ts-expect-error a conflict value may be any token value
    reply.result.conflicts[0].theirs.toUpperCase();
    // @ts-expect-error a conflict reports values, not the new copy's name
    void reply.result.conflicts[0].as;
  }
}
void tokenImport;

async function mentionSources(base: string) {
  // @ts-expect-error the list takes no search query
  void requestOperation(base, 'list_codebases', { q: 'button' });
  // @ts-expect-error list_sites takes no address
  void requestOperation(base, 'list_sites', { url: 'http://localhost' });
  const code = await (await requestOperation(base, 'list_codebases', {})).json();
  if (code.ok) {
    const [c] = code.result;
    c.branch?.toUpperCase();
    c.url?.toLowerCase();
    c.tokens.map((path) => path.toLowerCase());
    // @ts-expect-error the folder is returned as path
    void c.folder;
    // @ts-expect-error files is a count
    c.files.map(String);
    // @ts-expect-error a local folder may have no remote
    c.url.toLowerCase();
  }
  rpcOperation('list_sites', {
    fr: 'FR1',
    description: 'List saved sites',
    // @ts-expect-error returning only the fields the composer displays would drop the saved capture
    run: () => [{ name: 'site', title: 'Local specimen', url: 'http://fixture.invalid/' }],
  });
  const sites = await (await requestOperation(base, 'list_sites', {})).json();
  if (sites.ok) {
    const [s] = sites.result;
    s.parts?.[0]?.elements.map((e) => e.html);
    s.style.darkVars?.['--accent'].toLowerCase();
    // @ts-expect-error a capture may have no sections
    s.sections.map((part) => part.shot);
    // @ts-expect-error shots are in a map
    void s.screenshot;
  }
}
void mentionSources;

async function linkSources(base: string) {
  // @ts-expect-error a site needs its address
  void requestOperation(base, 'add_site', { name: 'example' });
  // @ts-expect-error a link needs its folder or Git remote
  void requestOperation(base, 'link_codebase', { name: 'example' });
  // @ts-expect-error an optional path still needs to be text
  void requestOperation(base, 'link_codebase', { url: 'ssh://host/example', path: 42 });
  const site = await (await requestOperation(base, 'add_site', { url: 'http://example.invalid' })).json();
  if (site.ok) {
    const saved = site.result;
    rpcOperation('add_site', {
      fr: 'FR1',
      description: 'Save the prepared capture',
      prepare: async (_ctx, i) => {
        // @ts-expect-error sites take a URL
        void i.path;
        return { saved };
      },
      run: (_ctx, _i, prepared) => {
        // @ts-expect-error run receives exactly what prepare produced
        void prepared.capture;
        return prepared.saved;
      },
    });
    site.result.title.toUpperCase();
    // @ts-expect-error a capture may omit its full-page dimensions
    void site.result.full.h;
  }
  const code = await (await requestOperation(base, 'link_codebase', { url: 'ssh://host/example' })).json();
  if (code.ok) {
    code.result.files.toFixed();
    // @ts-expect-error a codebase may have no branch
    code.result.branch.toUpperCase();
  }
}
void linkSources;

async function describeItem(base: string, ref: string) {
  // @ts-expect-error the item must be named
  void requestOperation(base, 'describe', { text: 'A card' });
  // @ts-expect-error clearing the description requires an explicit empty string
  void requestOperation(base, 'describe', { ref });
  // @ts-expect-error each span needs an end
  void requestOperation(base, 'describe', { ref, text: 'A card', spans: [{ from: 0, text: 'Card opens' }] });
  // @ts-expect-error each tag is a string
  void requestOperation(base, 'describe', { ref, text: 'A card', tags: [1] });
  const reply = await (
    await requestOperation(base, 'describe', { ref, text: 'A card', spans: [{ from: 0, to: 1, text: 'Card opens' }], tags: ['intro'] })
  ).json();
  if (!reply.ok) return;
  if ('removed' in reply.result) {
    // @ts-expect-error removing the description returns only the ref and removed flag
    void reply.result.description;
  } else {
    const d = reply.result.description;
    d.spans?.map((span) => [span.from.toFixed(), span.to.toFixed(), span.text]);
    d.tags?.map((tag) => tag.toLowerCase());
    // @ts-expect-error stale is reported on a later read
    void d.stale;
  }
  rpcOperation('describe', {
    fr: 'FR1',
    description: 'Describe an item',
    // @ts-expect-error the saved description also carries its fingerprint and timestamp
    run: () => ({ ref, description: { text: 'A card' } }),
  });
}
void describeItem;

async function compositionUses(base: string) {
  // @ts-expect-error a use is looked up by composition
  void requestOperation(base, 'used_in', { t: 1 });
  // @ts-expect-error Studio supplies time in seconds
  void requestOperation(base, 'used_in', { composition: 'badge', t: '1' });
  const reply = await (await requestOperation(base, 'used_in', { composition: 'badge' })).json();
  if (reply.ok)
    for (const use of reply.result) {
      use.element.toUpperCase();
      use.name?.toUpperCase();
      // @ts-expect-error an untimed read omits at
      use.at.toFixed();
      // @ts-expect-error the result names the instance as element
      void use.layer;
    }
}
void compositionUses;

async function curvePresets(base: string) {
  // @ts-expect-error these presets follow the person across projects
  void requestOperation(base, 'curve_presets', { composition: 'main' });
  // @ts-expect-error a name alone cannot create or rename a preset
  void requestOperation(base, 'save_curve_preset', { name: 'Soft' });
  // @ts-expect-error deleting requires the id
  void requestOperation(base, 'delete_curve_preset', { name: 'Soft' });
  const saved = await (await requestOperation(base, 'save_curve_preset', { id: 'existing', name: 'Soft', ease: { bounce: 0.25, dur: 1, extra: true } })).json();
  if (!saved.ok) return;
  saved.result.preset.updated.toFixed();
  saved.result.error?.toLowerCase();
  // @ts-expect-error the store's account id is private
  void saved.result.presets[0].account;
  const dropped = await (await requestOperation(base, 'delete_curve_preset', { id: saved.result.preset.id })).json();
  if (dropped.ok) {
    dropped.result.deleted.toLowerCase();
    // @ts-expect-error only saving reports a preset
    void dropped.result.preset;
  }
  rpcOperation('save_curve_preset', {
    fr: 'FR1',
    description: 'Save a personal curve',
    // @ts-expect-error the write also returns the preset it saved
    run: () => ({ presets: [], synced: false }),
  });
}
void curvePresets;

async function missingFiles(base: string, media: string) {
  // @ts-expect-error missing_media lists the whole project
  void requestOperation(base, 'missing_media', { media });
  // @ts-expect-error relinking needs a replacement
  void requestOperation(base, 'relink_media', { media });
  // @ts-expect-error bytes need their file name
  void requestOperation(base, 'relink_media', { media, data: 'eA==' });
  // @ts-expect-error an upload needs its file name
  void requestOperation(base, 'relink_media', { media, upload: 'part' });
  // @ts-expect-error refetching needs the missing file
  void requestOperation(base, 'refetch_media', {});
  const list = await (await requestOperation(base, 'missing_media', {})).json();
  if (list.ok)
    for (const m of list.result) {
      m.from?.version.toUpperCase();
      // @ts-expect-error a legacy path has no id
      m.id.toUpperCase();
      for (const u of m.uses) {
        // @ts-expect-error an asset use has no elements
        void u.elements;
      }
    }
  const linked = await (await requestOperation(base, 'relink_media', { media, path: '/found/a.png', message: 'Found original' })).json();
  if (linked.ok) linked.result.also.map((m) => [m.src, m.id, m.path]);
  rpcOperation('refetch_media', {
    fr: 'FR1',
    description: 'Download a missing file again',
    // @ts-expect-error refetch returns the original src as well as the path
    run: () => ({ path: media }),
  });
}
void missingFiles;

async function mediaState(base: string) {
  void requestOperation(base, 'media_state', {});
  // @ts-expect-error a file is addressed by its path
  void requestOperation(base, 'media_state', { file: 'media/one.mp4' });
  // @ts-expect-error a composition is named by a string
  void requestOperation(base, 'media_state', { composition: 1 });
  const result = await (await requestOperation(base, 'media_state', { composition: 'main', asset: 'picture', path: '/media/picture.png' })).json();
  if (result.ok)
    for (const file of result.result) {
      file.uploading?.from?.toUpperCase();
      file.only?.need?.toFixed();
      // @ts-expect-error a file that has not started downloading has no byte count yet
      file.received.toFixed();
      // @ts-expect-error the public field is size
      void file.bytes;
    }
  rpcOperation('media_state', {
    fr: 'FR1',
    description: 'Read media state',
    // @ts-expect-error every phase includes the preview state
    run: () => [{ path: 'media/one.mp4', kind: 'video', size: 1, phase: 'coming' }],
  });
}
void mediaState;

async function downloadReplies(base: string, id: string) {
  // @ts-expect-error list is a boolean
  void requestOperation(base, 'fetch_media', { list: 'yes' });
  // @ts-expect-error cancellation takes the download id
  void requestOperation(base, 'downloads', { path: 'media/file' });
  const listed = await (await requestOperation(base, 'fetch_media', { list: true, path: 'ignored' })).json();
  if (listed.ok) {
    listed.result[0].size.toFixed();
    // @ts-expect-error a pending file has no imported name
    void listed.result[0].name;
  }
  const fetched = await (await requestOperation(base, 'fetch_media', {})).json();
  if (fetched.ok) {
    fetched.result[0].name.toLowerCase();
    // @ts-expect-error fetching returns the file that arrived without a byte count
    void fetched.result[0].size;
  }
  const all = await (await requestOperation(base, 'downloads', { cancel: '' })).json();
  if (all.ok) all.result.map((d) => [d.started, d.rate, d.resumedFrom, d.project, d.total]);
  const one = await (await requestOperation(base, 'downloads', { cancel: 'd-1' })).json();
  if (one.ok) {
    one.result.id.toLowerCase();
    // @ts-expect-error stopping one download returns one record
    one.result.map(() => 0);
  }
  const either = await (await requestOperation(base, 'downloads', { cancel: id })).json();
  if (either.ok) {
    // @ts-expect-error an empty id lists downloads
    void either.result.id;
  }
  rpcOperation('downloads', {
    fr: 'FR1',
    description: 'Read downloads',
    // @ts-expect-error progress includes the rate, start time and resumed byte count
    run: () => [{ id, url: id, label: id, status: 'checking', received: 0, total: null, attempt: 1 }],
  });
}
void downloadReplies;

async function fileImports(base: string) {
  // @ts-expect-error each part names its byte offset
  void requestOperation(base, 'upload_part', { upload: 'part', data: 'AQ==' });
  // @ts-expect-error offsets count bytes
  void requestOperation(base, 'upload_part', { upload: 'part', data: 'AQ==', offset: '0' });
  // @ts-expect-error imports need a source
  void requestOperation(base, 'import_file', { name: 'a.png' });
  // @ts-expect-error uploaded bytes need a filename for format dispatch
  void requestOperation(base, 'import_file', { upload: 'part' });
  // @ts-expect-error inline bytes need a filename too
  void requestOperation(base, 'import_file', { data: 'AQ==' });
  void requestOperation(base, 'import_file', { path: '/tmp/video.mp4', copy: true, tags: ['demo'], description: 'Opening', message: 'Bring in video' });
  const part = await (await requestOperation(base, 'upload_part', { upload: 'part', data: 'AQ==', offset: 0 })).json();
  if (part.ok) {
    part.result.bytes.toFixed();
    // @ts-expect-error a part has no project path
    void part.result.path;
  }
  const file = await (await requestOperation(base, 'import_file', { upload: 'part', name: 'a.png' })).json();
  if (file.ok && file.result.kind === 'document') {
    file.result.pages?.toFixed();
    file.result.chars.toFixed();
    // @ts-expect-error a document has no media id
    void file.result.id;
  }
  if (file.ok && file.result.kind === 'image') file.result.src.toLowerCase();
  rpcOperation('import_file', {
    fr: 'FR1',
    description: 'Bring in a file',
    // @ts-expect-error a media result must include its id and src
    run: () => ({ kind: 'image', name: 'a.png', path: 'media/a.png' }),
  });
}
void fileImports;

async function projectCovers(base: string) {
  // @ts-expect-error only light and dark covers exist
  void requestOperation(base, 'project_cover', { theme: 'both' });
  // @ts-expect-error a choice or clear is required
  void requestOperation(base, 'set_cover', {});
  // @ts-expect-error select one source for the cover
  void requestOperation(base, 'set_cover', { composition: 'main', media: 'media/picture.png' });
  // @ts-expect-error a video's frame is addressed in seconds
  void requestOperation(base, 'set_cover', { media: 'media/video.mp4', t: '12f' });
  void requestOperation(base, 'set_cover', { clear: true });
  void requestOperation(base, 'set_cover', { composition: 'main', t: '2b' });
  const read = await (await requestOperation(base, 'project_cover', { theme: 'dark' })).json();
  if (read.ok) {
    const cloud: true | undefined = read.result.cloud;
    void cloud;
    // @ts-expect-error a single-theme result can omit the other theme
    read.result.cover.light.toUpperCase();
    if ('media' in read.result) read.result.t?.toFixed();
    else read.result.t.toString();
  }
  rpcOperation('set_cover', {
    fr: 'FR1',
    description: 'Pick a project cover',
    // @ts-expect-error a composition result includes its time
    run: () => ({ composition: 'main', cover: {} }),
  });
}
void projectCovers;

async function projectSettings(base: string) {
  void requestOperation(base, 'project_settings', {});
  void requestOperation(base, 'project_settings', { about: '' });
  // @ts-expect-error settings are scoped by the request URL
  void requestOperation(base, 'project_settings', { id: 'p0123456789' });
  // @ts-expect-error the project's source language is read-only here
  void requestOperation(base, 'project_settings', { lang: 'en' });
  // @ts-expect-error Home must name the project to rename
  void requestOperation(base, 'rename_project', { name: 'New name' });
  const settings = await (await requestOperation(base, 'project_settings', { name: 'New name' })).json();
  if (settings.ok) {
    settings.result.about.trim();
    // @ts-expect-error settings are returned without a history commit
    void settings.result.commit;
  }
  const renamed = await (await requestOperation(base, 'rename_project', { id: 'p0123456789', name: 'Film' })).json();
  if (renamed.ok) renamed.result.openedAt.toString();
  rpcOperation('project_settings', {
    fr: 'FR1',
    description: 'Read project settings',
    // @ts-expect-error even a project with no about returns a string
    run: () => ({ name: 'Film', lang: 'en', dir: '/films' }),
  });
}
void projectSettings;

async function projectManagement(base: string) {
  void requestOperation(base, 'duplicate_project', { id: 'p0123456789', name: 'Copy' });
  void requestOperation(base, 'move_project', { id: 'p0123456789', folder: '/films', close: true });
  void requestOperation(base, 'forget_project', { id: 'p0123456789' });
  void requestOperation(base, 'delete_project', { id: 'p0123456789', trash: false, close: true });
  // @ts-expect-error a copy needs its name
  void requestOperation(base, 'duplicate_project', { id: 'p0123456789' });
  // @ts-expect-error moving needs the folder it goes into
  void requestOperation(base, 'move_project', { id: 'p0123456789' });
  // @ts-expect-error trash is a boolean
  void requestOperation(base, 'delete_project', { id: 'p0123456789', trash: 'yes' });
  const moved = await (await requestOperation(base, 'move_project', { id: 'p0123456789', folder: '/films' })).json();
  if (moved.ok) moved.result.was.trim();
  const deleted = await (await requestOperation(base, 'delete_project', { id: 'p0123456789' })).json();
  if (deleted.ok) {
    const trashed: boolean = deleted.result.trashed;
    void trashed;
  }
  const forgotten = await (await requestOperation(base, 'forget_project', { id: 'p0123456789' })).json();
  // @ts-expect-error forgetting answers only the id
  if (forgotten.ok) void forgotten.result.dir;
}
void projectManagement;

async function projectOpening(base: string) {
  void requestOperation(base, 'new_project', { name: 'Film', lang: 'zh', dir: '/films/film' });
  void requestOperation(base, 'open_pack', { url: 'https://trymoga.app/p/film.moga' });
  void requestOperation(base, 'export_project', {});
  void requestOperation(base, 'reveal', { path: 'out/film.mp4' });
  // @ts-expect-error a new project needs its name
  void requestOperation(base, 'new_project', { lang: 'en' });
  // @ts-expect-error reveal needs the file to show
  void requestOperation(base, 'reveal', {});
  // @ts-expect-error export goes to a folder path
  void requestOperation(base, 'export_project', { to: 3 });
  const made = await (await requestOperation(base, 'new_project', { name: 'Film' })).json();
  if (made.ok) made.result.composition.trim();
  const opened = await (await requestOperation(base, 'open_pack', { data: '' })).json();
  if (opened.ok) {
    const later: number | undefined = opened.result.later;
    void later;
  }
  const shown = await (await requestOperation(base, 'reveal', { path: 'a' })).json();
  // @ts-expect-error reveal answers only the path
  if (shown.ok) void shown.result.id;
}
void projectOpening;

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
// the Studio's copies of a render job and a rendered video stay the ones ops/ answers with
const sameJob: Same<import('../core/render-rpc.ts').Job, import('../ops/render-jobs.ts').Job> = true;
const sameVideo: Same<import('../core/render-rpc.ts').VideoResult, import('../ops/render.ts').VideoResult> = true;
const sameSound: Same<import('../core/render-rpc.ts').SoundWritten, import('../ops/sound-export.ts').SoundWritten> = true;
void [sameJob, sameVideo, sameSound];

async function renderQueue(base: string) {
  // @ts-expect-error render needs a composition
  void requestOperation(base, 'render', { background: true });
  // @ts-expect-error a preset is one of ffmpeg's
  void requestOperation(base, 'render', { composition: 'main', encode: { preset: 'quick' } });
  // @ts-expect-error cancel takes a job id
  void requestOperation(base, 'cancel', { job: 1 });
  const pinned = await (await requestOperation(base, 'pin', { composition: 'main' })).json();
  if (pinned.ok && 'pin' in pinned.result) pinned.result.pin.trim();
  const listed = await (await requestOperation(base, 'jobs', {})).json();
  if (listed.ok && Array.isArray(listed.result)) listed.result.map((j) => j.status satisfies 'running' | 'done' | 'failed' | 'cancelled');
  const stopped = await (await requestOperation(base, 'cancel', { job: 'render-1' })).json();
  if (stopped.ok) void stopped.result.done.toFixed();
}
void renderQueue;

// the Studio's copies of a Hub user, the sign-in and a published version stay the ones ops/ answers with
const sameUser: Same<import('../core/account-rpc.ts').HubUser, import('../ops/hub-session.ts').HubUser> = true;
const sameSignIn: Same<import('../core/account-rpc.ts').SignIn, import('../ops/hub.ts').SignIn> = true;
const samePublished: Same<import('../core/account-rpc.ts').Published, import('../ops/hub.ts').Published> = true;
const sameAs: Same<typeof import('../core/account-rpc.ts').HUB_AS, typeof import('../ops/hub-session.ts').HUB_AS> = true;
void [sameUser, sameSignIn, samePublished, sameAs];

async function account(base: string) {
  // @ts-expect-error hub_me takes nothing
  void requestOperation(base, 'hub_me', { user: 'di' });
  // @ts-expect-error read_picture needs the picture's path
  void requestOperation(base, 'read_picture', {});
  // @ts-expect-error hub_update goes as self or moga
  void requestOperation(base, 'hub_update', { name: 'di-price', as: 'someone' });
  // @ts-expect-error a profile's name is text
  void requestOperation(base, 'hub_profile', { name: 1 });
  const me = await (await requestOperation(base, 'hub_me', {})).json();
  if (me.ok) void me.result.user?.plan?.plan;
  const check = await (await requestOperation(base, 'hub_sign_in_check', { device_code: 'd' })).json();
  if (check.ok && 'user' in check.result) void check.result.user.id;
  // @ts-expect-error a pending check has no user
  if (check.ok && 'pending' in check.result) void check.result.user;
  const up = await (await requestOperation(base, 'hub_update', { name: 'di-price' })).json();
  if (up.ok) up.result.previous.trim();
  const picture = await (await requestOperation(base, 'read_picture', { path: 'a.png' })).json();
  if (picture.ok) void (picture.result.type satisfies 'png' | 'jpeg' | 'webp');
}
void account;

const sameCard: Same<import('../core/account-rpc.ts').HubCard, import('../ops/hub.ts').HubCard> = true;
void sameCard;

async function accountPackages(base: string) {
  // @ts-expect-error each package action names its package
  void requestOperation(base, 'hub_unlist', {});
  // @ts-expect-error hub_delete goes as self or moga
  void requestOperation(base, 'hub_delete', { name: 'di-price', as: 'someone' });
  // @ts-expect-error reset is a yes or no
  void requestOperation(base, 'hub_cover', { name: 'di-price', reset: 'yes' });
  // @ts-expect-error an invite code is text
  void requestOperation(base, 'hub_creator', { code: 1 });
  const mine = await (await requestOperation(base, 'hub_mine', {})).json();
  if (mine.ok) mine.result.packages.map((c) => c.local satisfies boolean);
  const off = await (await requestOperation(base, 'hub_unlist', { name: 'di-price' })).json();
  if (off.ok) void (off.result.listed satisfies boolean);
  const gone = await (await requestOperation(base, 'hub_delete', { name: 'di-price' })).json();
  if (gone.ok) void gone.result.versions.toFixed();
  const asked = await (await requestOperation(base, 'hub_request_public', { name: 'di-price' })).json();
  if (asked.ok) void (asked.result.visibility satisfies 'public' | 'private');
  const cover = await (await requestOperation(base, 'hub_cover', { name: 'di-price', reset: true })).json();
  // @ts-expect-error a reset cover may be null
  if (cover.ok) cover.result.cover.trim();
}
void accountPackages;

const sameBeta: Same<import('../core/beta-rpc.ts').BetaStatus, import('../ops/beta.ts').BetaStatus> = true;
const sameInvite: Same<import('../core/beta-rpc.ts').Invite, import('../ops/beta.ts').Invite> = true;
const sameTag: Same<import('../core/beta-rpc.ts').Tag, import('../ops/beta.ts').Tag> = true;
void [sameBeta, sameInvite, sameTag];

async function betaLock(base: string) {
  // @ts-expect-error a code is redeemed with an email
  void requestOperation(base, 'beta_redeem', { code: 'MOGA-AAAA-BBBB' });
  // @ts-expect-error where one publishes is one of the site's platforms
  void requestOperation(base, 'beta_apply', { email: 'a', name: 'b', useCase: 'c', platforms: ['myspace'] });
  // @ts-expect-error related tags name their tag
  void requestOperation(base, 'beta_related_tags', { limit: 6 });
  const status = await (await requestOperation(base, 'beta', {})).json();
  if (status.ok) void (status.result.unlocked satisfies boolean);
  const related = await (await requestOperation(base, 'beta_related_tags', { id: 'vtuber' })).json();
  if (related.ok) related.result.tags.map((t) => t.together.toFixed());
  const invites = await (await requestOperation(base, 'beta_invites', {})).json();
  // @ts-expect-error an unused code has no one who used it
  if (invites.ok) invites.result.codes.map((c) => c.usedBy.trim());
}
void betaLock;
