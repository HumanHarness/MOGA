// Every operation declaring a write needs a decision. Paths below exercise a representative output
// per family, not a claim to have called every operation. Actual writes are checked separately.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { PROJECT_WRITES } from '../ops/cloud-sync.ts';
import { manifestOf } from '../ops/cloud.ts';
import { livePaths } from '../ops/live-files.ts';
import { registry } from '../ops/registry.ts';
import { syncKind, SYNC_KINDS, syncedBytes, syncedNow } from '../ops/sync-kinds.ts';
import { project } from './live-room.ts';

const hash = createHash('sha256').update('{}').digest('hex');
const outputs = {
  'moga.json': 'rename_project project_settings set_cover e2ee_project link_codebase unlink_codebase cloud_pull',
  'tokens.json brand.tokens.json': 'put_token delete_token import_tokens',
  'components/card/component.tsx components/card/schema.json components/card/badge.png components/card.tsx': 'new_component put_component',
  'packages/@moga/card/card.tsx packages/@moga/card/card.png': 'import_package hub_import import_item update_original',
  'fonts/fonts.css fonts/card.woff2': 'add_font',
  'compositions/main.json compositions/main.tsx': [
    'separate_compositions put_composition new_composition set_format set_label nest_composition nest_elements add_adjustment add_sound move_element',
    'set_props edit_elements set_param set_keyframe trim_elements move_elements delete_elements split_element set_layers move_keyframes paste_keyframes',
    'delete_keyframes ease_keyframes set_track add_track move_track delete_track group_elements ungroup_elements set_group paste_elements slip_elements',
    'separate_audio add_elements transform_elements delete_composition write_tsx_nodes set_tsx_attr set_tsx_attrs edit_tsx apply_preset apply_take',
    'apply_tool_console apply_tool_gesture bake_control edit_change review_change restore undo redo revert adopt_branch use_template',
  ].join(' '),
  'compositions/main.graph.json': 'place_nodes',
  'pages/card.html pages/card/style.css pages/card/data.json pages/card/icon.png': 'add_code convert_project',
  'tool-panel.json': 'put_tool_panel remove_tool_panel',
  'assets/card.json': 'put_asset delete_asset',
  'presets/card.layer.tsx': 'save_preset',
  ['.branches/objects/' + hash + '.txt .branches/records/' + hash + '.json']: 'fork_branch set_branch_attr',
  'locales/en.json': 'put_strings',
  'TASTE.md lint/rule.ts': 'accept_rule delete_lint_rule',
  'library/notes.json':
    'inbox wait_feedback hand_feedback mark_read add_note resolve_note set_note_status tag_note note reply_note seen_rebuilt judge_feedback review_note',
  'library/folders.json': 'folder make_folder move_to_folder rename_folder remove_folder tag remove rename',
  'library/media.json media/card.mp4':
    'set_media_info link_reference move_media clip_height fetch_media relink_reference relink_media refetch_media import_file delete_reference clean',
  'library/card.png': 'mark_example remove_example guard_example promote_example',
  'descriptions.json': 'describe',
  'sites/example/index.html documents/brief.md': 'add_site delete_site delete_document',
  'chats/c1.json': 'new_chat chat_send withdraw_message create_assignment send_to_assignment resolve_assignment answer_agent rename_chat delete_chat',
  'golden/card/a.png': 'ci',
};
// Generated files, services and local settings have no new live project file of their own.
const other = {
  'private save history': 'snapshot',
  'exports and jobs':
    'pack_folder pack_component pack_project_package pack_media export_logs pin cut_still render bake_status bake export_html create_proxy proxy_demand jobs cancel export_project pack_project export_feedback export_item',
  'other project': 'new_project cloud_open open_pack share_open copy_shared duplicate_project',
  'device and Studio':
    'stop_chat set_orchestration downloads link set_cloud_sync live_sync live_sync_restore live_sync_seen live_sync_reconnect e2ee_setup e2ee_unlock set_provider add_model remove_model remove_provider set_memory record_activity set_analytics set_feedback_text track set_price save_curve_preset delete_curve_preset doctor proxy_settings open_project index_folder reveal move_project forget_project delete_project project_cover show_in_studio',
  'Hub and account': [
    'hub_publish hub_yank cloud_save cloud_sync cloud_delete cloud_render cloud_render_delete hub_org_create hub_org_checkout hub_org_cancel hub_org_rename',
    'hub_org_delete hub_org_invite hub_org_revoke hub_org_role hub_org_remove hub_org_leave cloud_move cloud_share cloud_unshare cloud_share_reset hub_org_share_policy',
    'hub_request_public hub_creator hub_review hub_trust hub_plan hub_checkout hub_cancel_plan hub_test_checkout hub_test_change hub_test_cancel',
    'share_feedback beta_redeem beta_apply beta_invites beta_sign_out',
  ].join(' '),
};

test('every declared writer has exactly one sync decision', () => {
  const decisions = Object.values({ ...outputs, ...other }).flatMap((s) => s.split(' '));
  const current = new Set([...Object.values(outputs), other['private save history']].flatMap((s) => s.split(' ')));
  const auto = registry.operations.filter((op) => op.writes && !op.mutates && current.has(op.name));
  assert.deepEqual([...PROJECT_WRITES].sort(), auto.map((op) => op.name).sort(), 'review CLI auto sync for project writes');
  const writers = registry.operations.filter((op) => op.mutates || op.writes).map((op) => op.name);
  assert.deepEqual(decisions.sort(), writers.sort(), 'classify new writers and remove stale decisions in sync-coverage.test.ts');
});

test('every live kind reaches the correct scanner and a full private save', () => {
  const samples = [...Object.keys(outputs), 'cover.webp README.md rules/story.md skills/story/SKILL.md styles/blue/STYLE.md textures/a.png'].flatMap((s) =>
    s.split(' '),
  );
  const dir = project(Object.fromEntries(samples.map((rel) => [rel, '{}'])));
  const documents = new Set(livePaths(dir, syncedNow));
  const bytes = new Set(livePaths(dir, syncedBytes));
  const { manifest } = manifestOf(dir, 'coverage');
  const missing = new Set(SYNC_KINDS.filter((k) => k.when === 'live'));
  for (const rel of samples) {
    const kind = syncKind(rel);
    assert.ok(kind && kind.when === 'live', rel);
    missing.delete(kind);
    assert.equal(documents.has(rel), kind.read !== 'bytes', rel);
    assert.equal(bytes.has(rel), kind.read === 'bytes', rel);
    assert.equal(manifest.files[rel]?.sha256, 'sha256-' + hash, rel);
  }
  assert.deepEqual(
    [...missing].map((k) => k.what),
    [],
    'add a sample path for every live rule',
  );
});
