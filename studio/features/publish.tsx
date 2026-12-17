// Publishing to MOGA Hub's Marketplace: a project component (its right-click menu), the library items picked as a bundle
// of exactly them (their right-click menu or a preview tab's, publish-pick.ts), a library folder as a bundle (its
// right-click menu) or the whole project as a project package (the control bar's 工程 menu). Without an account the
// sign-in dialog comes first (account.tsx), then this dialog: the name, title, version, description and cover, and for
// a bundle what it holds and leaves out with why, for a project which composition its cover shows, and the tags it is
// found by (hub_publish).
import { DEFAULT_ICON, iconOfComposition } from '../ui/labels';
import { Scroll, signal, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { Picker } from '../ui/select';
import { Segmented } from '../ui/tabs';
import { dialogBox } from '../ui/dialog';
import type { RpcInput } from '../../core/operation-rpc.ts';
import type { BundleKind } from '../../core/publish-rpc.ts';
import { rpc } from '../api';
import { here, type Win } from '../scope';
import { info, refresh, tell } from '../store';
import { account, Avatar, contentsLine, CoverPicker, Labeled, requireSignIn, type ChosenCover } from './account';
import { loadOrgs, myOrgs } from './org-data';
import { descriptionOf, leftOutGroups, nameOf, publishable, type Picked as PickedRow } from './publish-pick';

/** What is being published: a component (tag), library items picked (items) or a library folder (folder) as a bundle,
 * or the whole project (whole). */
type Placement = { composition: string; element: string; expected: string };
const publishing = signal<{
  placement?: Placement;
  included?: string;
  tag?: string;
  folder?: string;
  items?: { kind: string; name: string }[];
  whole?: boolean;
  title: string;
} | null>(null);
type BundleItem = { kind: BundleKind; name: string };
/** A folder's bundle as it would be packed: what goes in and what is left out, with why. */
const bundled = signal<{ items: BundleItem[]; skipped: { kind: string; name: string; why: string }[]; brought?: string[] } | null>(null);
const pubName = signal('');
/** The package's title on its card (and the folder an import files a bundle of picked items in). */
const pubTitle = signal('');
const pubVersion = signal('1.0.0');
const pubDescription = signal('');
const pubBusy = signal(false);
const pubCover = signal<ChosenCover | null>(null);
const pubError = signal('');
/** The whole project: the composition its cover shows (the first by default). */
const pubComposition = signal<string | null>(null);
/** What the Marketplace finds it by: what its items carry (package_tags), then as the person changes it. */
const pubTags = signal<string[]>([]);
const pubTagDraft = signal('');
/** Where it goes: the person's private space, or there with a request for MOGA to list it (hub/review.ts). */
const pubVisibility = signal<'private' | 'request'>('private');
/** Whose cloud space a new package goes to: '' one's own, else an organization of theirs (a next version stays where
 * its package is). */
const pubSpace = signal('');
/** Starts the tags from what the package would carry by default. */
function startTags(target: RpcInput<'package_tags'> | null, w: Win) {
  pubVisibility.set('private');
  // whose space it may go to: one's organizations, read again (one joined since shows)
  void loadOrgs();
  pubTags.set([]);
  pubTagDraft.set('');
  if (!target) return;
  rpc('package_tags', target, w).then(
    (r) => {
      if (publishing()?.placement) return;
      pubTags.set(r.tags);
      // what describe said of a component starts its description, unless one was typed already
      if (r.description && !pubDescription().trim()) pubDescription.set(r.description);
    },
    () => {},
  );
}
/** Adds what is typed (commas split it), each written as every tag is (lowercase Latin, hyphens for spaces). */
function addPubTags(words: string) {
  const more = words
    .split(/[,，、]/)
    .map((w) =>
      w
        .trim()
        .replace(/^#+/, '')
        .toLowerCase()
        .replace(/[\s_]+/g, '-'),
    )
    .filter(Boolean);
  pubTagDraft.set('');
  pubTags.set([...new Set([...pubTags(), ...more])].slice(0, 8));
}

/** From a project component's right-click menu: sign in if needed, then say how to publish it. */
export function startPublish(tag: string, title: string, description = '') {
  requireSignIn(() => {
    pubName.set(tag);
    pubTitle.set(title);
    pubCover.set(null);
    pubVersion.set('1.0.0');
    pubDescription.set(description);
    pubError.set('');
    startTags({ tag }, here());
    publishing.set({ tag, title });
  });
}

export function startPublishLayer(placement: Placement, included: string) {
  requireSignIn(() => {
    pubName.set('');
    pubTitle.set(placement.element);
    pubCover.set(null);
    pubVersion.set('1.0.0');
    pubDescription.set('');
    pubError.set('');
    pubSpace.set('');
    startTags(null, here());
    publishing.set({ placement, included, title: placement.element });
  });
}

/** From a library folder's right-click menu: publish what it holds (components, skills, rules) as one bundle. */
export function startPublishFolder(folder: string, title: string) {
  requireSignIn(() => {
    pubName.set(/^[a-z0-9][a-z0-9-]*$/.test(title) ? title : '');
    pubTitle.set(title);
    pubCover.set(null);
    pubVersion.set('1.0.0');
    pubDescription.set('');
    pubError.set('');
    bundled.set(null);
    startTags({ folder }, here());
    publishing.set({ folder, title });
    rpc('folder_bundle', { folder }, here()).then(bundled.set, (e) => pubError.set((e as Error).message));
  });
}

/** From an item's right-click menu, for anything but one project component: a bundle of exactly the rows picked,
 * started from their titles and descriptions, with what it would hold and leave out (folder_bundle { items }). */
export function startPublishItems(rows: PickedRow[]) {
  requireSignIn(() => {
    const items = rows.map((r) => ({ kind: r.kind, name: r.name }));
    // named and described by what goes in; the rest is listed as left out
    const going = rows.filter(publishable).length ? rows.filter(publishable) : rows;
    const join = tr('publish.items_join');
    // a skill's row title is its /skill
    const first = going[0]!.title.replace(/^\//, '');
    const title = going.length === 1 ? first : tr('publish.items_title', { title: first, n: going.length - 1 });
    pubName.set(nameOf(going));
    pubTitle.set(title);
    pubCover.set(null);
    pubVersion.set('1.0.0');
    pubDescription.set(going.length === 1 ? descriptionOf(going[0]!) : tr('publish.items_description', { items: going.map((r) => r.title).join(join) }));
    pubError.set('');
    bundled.set(null);
    startTags({ items }, here());
    publishing.set({ items, title });
    rpc('folder_bundle', { items }, here()).then(bundled.set, (e) => pubError.set((e as Error).message));
  });
}

const countOf = (items: BundleItem[]) => items.reduce<Record<string, number>>((n, i) => ({ ...n, [i.kind]: (n[i.kind] ?? 0) + 1 }), {});

/** From the 工程 menu: publish the whole project to the Marketplace as a project package, which whoever imports it
 * opens as a new project of their own (pack_project_package). */
export function startPublishWhole() {
  requireSignIn(() => {
    const name = (info()?.name ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    pubName.set(name);
    pubTitle.set(info()?.name ?? '');
    pubCover.set(null);
    pubVersion.set('1.0.0');
    // the project's about (工程设置) is where its description starts
    pubDescription.set(info()?.about ?? '');
    pubError.set('');
    pubComposition.set(info()?.compositions[0]?.name ?? null);
    startTags({ whole_project: true }, here());
    publishing.set({ whole: true, title: info()?.name ?? '' });
  });
}

async function publish() {
  const p = publishing();
  if (!p) return;
  const w = here();
  const composition = pubComposition();
  pubBusy.set(true);
  pubError.set('');
  try {
    const r = await rpc(
      'hub_publish',
      {
        ...(p.placement
          ? p.placement
          : p.whole
            ? { whole_project: true, ...(composition ? { composition } : {}) }
            : p.items
              ? { items: p.items }
              : p.folder
                ? { folder: p.folder }
                : { tag: p.tag }),
        version: pubVersion().trim(),
        ...(pubTitle().trim() ? { title: pubTitle().trim() } : {}),
        ...(pubName().trim() || p.tag ? { name: pubName().trim() || p.tag } : {}),
        ...(pubCover() ? { cover_data: pubCover()!.data } : {}),
        ...(pubDescription().trim() ? { description: pubDescription().trim() } : {}),
        tags: pubTags(),
        ...(pubVisibility() === 'request' && account()?.creator ? { request_public: true } : {}),
        ...(pubSpace() ? { space: pubSpace() } : {}),
      },
      w,
    );
    publishing.set(null);
    const where = r.visibility !== 'private' ? 'account.published' : r.review === 'pending' ? 'account.published_pending' : 'account.published_private';
    w.run(() => {
      tell(tr(where, { name: r.name, version: r.version }));
      void refresh();
    });
  } catch (e) {
    pubError.set((e as Error).message);
  } finally {
    pubBusy.set(false);
  }
}

/** The whole project: which composition its cover shows, and what goes along. */
function WholeProject() {
  return (
    <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container-highest p-(--space-3)" testID="publish-project">
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name={DEFAULT_ICON} size={16} tone="primary" />
        <Text class="flex-1 tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
          {contentsLine({ composition: info()?.compositions.length ?? 0 })}
        </Text>
      </View>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('publish.project_holds')}</Text>
      <Picker
        label={tr('publish.cover_composition')}
        lead="image"
        value={pubComposition()}
        items={(info()?.compositions ?? []).map((c) => ({ value: c.name, title: c.title || c.name, icon: iconOfComposition(c.icon) }))}
        onChange={pubComposition.set}
        testID="publish-composition"
      />
    </View>
  );
}

/** The dialog that publishes a component, a folder as a bundle or the whole project. */
export function PublishDialog() {
  return (
    <Dialog
      open={!!publishing()}
      onOpenChange={({ open }) => !open && publishing.set(null)}
      accessibilityLabel={tr('account.publish_title')}
      style={dialogBox(480)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="publish-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
        {tr('account.publish_title_of', { title: publishing()?.title ?? '' })}
      </Text>
      <View class="flex-row items-center gap-(--space-2)">
        <Avatar user={account()} size={24} />
        <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
          {tr('account.publish_as', { name: account()?.name ?? '' })}
        </Text>
      </View>
      <Scroll class="shrink" contentClass="gap-(--space-4)" testID="publish-body">
        {publishing()?.folder || publishing()?.items ? (
          <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container-highest p-(--space-3)" testID="publish-bundle">
            <View class="flex-row items-center gap-(--space-2)">
              <Icon name={publishing()?.folder ? 'folder' : 'box'} size={16} tone="primary" />
              <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                {bundled()
                  ? contentsLine(countOf(bundled()!.items)) || tr(publishing()?.folder ? 'account.bundle_empty' : 'publish.items_empty')
                  : tr('account.bundle_reading')}
              </Text>
            </View>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {(bundled()?.items ?? []).map((i) => (i.kind === 'skill' ? '/' + i.name : i.name)).join(', ')}
            </Text>
            {bundled()?.brought?.length ? (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="publish-brought">
                {tr('publish.brought_line', {
                  items: bundled()!
                    .brought!.map((k) => k.slice(k.indexOf(':') + 1))
                    .join(tr('publish.items_join')),
                })}
              </Text>
            ) : null}
            {bundled()?.skipped.length ? (
              <View class="gap-(--space-1)" testID="publish-skipped">
                {leftOutGroups(bundled()!.skipped).map((g) => (
                  <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                    {tr('publish.skipped_line', { why: tr(`publish.skip_${g.why}`), items: g.items.join(tr('publish.items_join')) })}
                  </Text>
                ))}
              </View>
            ) : null}
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.bundle_limits')}</Text>
          </View>
        ) : null}
        {publishing()?.included ? (
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="publish-includes">
            {publishing()?.included}
          </Text>
        ) : null}
        {publishing()?.whole ? <WholeProject /> : null}
        <Labeled label={tr('account.package_name')}>
          <TextField
            value={pubName()}
            onChange={pubName.set}
            label={tr('account.package_name')}
            placeholder={publishing()?.placement ? '@scope/name' : (publishing()?.tag ?? 'my-kit')}
            testID="publish-name"
          />
        </Labeled>
        <Labeled label={tr('publish.title')}>
          <TextField value={pubTitle()} onChange={pubTitle.set} label={tr('publish.title')} placeholder={publishing()?.title ?? ''} testID="publish-title" />
        </Labeled>
        <Labeled label={tr('account.version')}>
          <TextField value={pubVersion()} onChange={pubVersion.set} label={tr('account.version')} placeholder="1.0.0" testID="publish-version" />
        </Labeled>
        <Labeled label={tr('account.description')}>
          <TextField
            value={pubDescription()}
            onChange={pubDescription.set}
            label={tr('account.description')}
            placeholder={tr('account.description_hint')}
            multiline
            testID="publish-description"
          />
        </Labeled>
        <Labeled label={tr('publish.tags')}>
          <View class="gap-(--space-2)" testID="publish-tags">
            {pubTags().length ? (
              <View class="flex-row flex-wrap gap-(--space-2)">
                {pubTags().map((t) => (
                  <Chip label={'#' + t} size="sm" onRemove={() => pubTags.set(pubTags().filter((x) => x !== t))} testID={`publish-tag-${t}`} />
                ))}
              </View>
            ) : null}
            <TextField
              value={pubTagDraft()}
              onChange={pubTagDraft.set}
              onSubmit={() => addPubTags(pubTagDraft())}
              label={tr('publish.tags')}
              placeholder={tr('publish.tags_hint')}
              icon="tag"
              testID="publish-tag-field"
            />
          </View>
        </Labeled>
        <Labeled label={tr('account.cover')}>
          <CoverPicker
            chosen={pubCover()}
            auto={tr(publishing()?.whole ? 'publish.cover_auto_project' : 'account.cover_auto')}
            onChoose={pubCover.set}
            testID="publish-cover"
          />
        </Labeled>
        {(myOrgs() ?? []).length ? (
          <Labeled label={tr('publish.space')}>
            <Segmented
              value={pubSpace()}
              onChange={pubSpace.set}
              items={[{ value: '', label: tr('cloud.space_mine') }, ...(myOrgs() ?? []).map((g) => ({ value: g.id, label: g.name }))]}
              testID="publish-space"
            />
          </Labeled>
        ) : null}
        <Labeled label={tr('account.visibility')}>
          {/* only a Marketplace creator asks for a listing (hub/creators.ts); anyone else's stays private */}
          {!account()?.creator ? (
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="publish-visibility-creator">
              {tr('account.visibility_creator_note')}
            </Text>
          ) : (
            <View class="gap-(--space-2)">
              <Segmented
                value={pubVisibility()}
                onChange={pubVisibility.set}
                items={[
                  { value: 'private' as const, label: tr('account.visibility_private') },
                  { value: 'request' as const, label: tr('account.visibility_request') },
                ]}
                testID="publish-visibility"
              />
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {tr(pubVisibility() === 'request' ? 'account.visibility_request_note' : 'account.visibility_private_note')}
              </Text>
            </View>
          )}
        </Labeled>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.publish_note')}</Text>
      </Scroll>
      {pubError() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{pubError()}</Text> : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => publishing.set(null)} />
        <Button
          label={pubBusy() ? tr('account.publishing') : tr('account.publish')}
          icon="upload"
          disabled={
            pubBusy() ||
            !pubVersion().trim() ||
            ((!!publishing()?.folder || !!publishing()?.items) && (!pubName().trim() || !bundled()?.items.length)) ||
            ((!!publishing()?.whole || !!publishing()?.placement) && !pubName().trim())
          }
          onPress={() => void publish()}
          testID="publish-go"
        />
      </View>
    </Dialog>
  );
}
