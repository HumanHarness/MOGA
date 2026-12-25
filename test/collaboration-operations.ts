// node test/collaboration-operations.ts prints the live inventory. The coverage test checks the
// operation names in both directions. The protocol tables are exhaustive at type-check time.
import { createHash } from 'node:crypto';
import type { FromRoom, ToRoom } from '../core/sync-patch.ts';
import { registry } from '../ops/registry.ts';

export const sampleHash = createHash('sha256').update('{}').digest('hex');
export const outputs = {
  'moga.json': 'rename_project project_settings page_domains set_cover e2ee_project link_codebase unlink_codebase cloud_pull set_delivery_view',
  'tokens.json brand.tokens.json': 'put_token delete_token import_tokens',
  'components/card/component.tsx components/card/schema.json components/card/badge.png components/card.tsx packages/@moga/card/card.tsx packages/@moga/card/card.png':
    'import_package hub_import import_item update_original',
  'fonts/fonts.css fonts/card.woff2': 'add_font',
  'compositions/main.json compositions/main.tsx': [
    'separate_compositions put_composition new_composition set_format set_label nest_composition nest_elements add_adjustment add_sound move_element',
    'set_props edit_elements set_param set_keyframe trim_elements move_elements delete_elements split_element set_layers move_keyframes paste_keyframes',
    'delete_keyframes ease_keyframes set_track add_track move_track delete_track close_gaps insert_gap group_elements ungroup_elements set_group paste_elements slip_elements',
    'separate_audio add_elements transform_elements delete_composition write_tsx_nodes set_tsx_attr set_tsx_attrs edit_tsx convert_text convert_path apply_preset apply_take',
    'apply_tool_console apply_tool_gesture bake_control bake_expression edit_change review_change restore undo redo revert restore_whole adopt_branch use_template',
    'add_camera add_null link_value set_parent move_camera look_at set_speed freeze_frame cut add_captions apply_look normalize_loudness add_sound_effect add_voice_preset duck_music',
  ].join(' '),
  'compositions/main.graph.json': 'place_nodes',
  'pages/card.html pages/card/style.css pages/card/data.json pages/card/icon.png': 'add_code convert_project',
  'tool-panel.json': 'put_tool_panel remove_tool_panel',
  'assets/card.json': 'put_asset delete_asset',
  'presets/card.layer.tsx': 'save_preset',
  ['.branches/objects/' + sampleHash + '.txt .branches/records/' + sampleHash + '.json']: 'fork_branch set_branch_attr',
  'locales/en.json': 'put_strings',
  'TASTE.md lint/rule.ts': 'accept_rule delete_lint_rule',
  'library/notes.json':
    'inbox wait_feedback hand_feedback edit_held_note mark_read add_note resolve_note set_note_status tag_note note reply_note seen_rebuilt judge_feedback review_note',
  'library/folders.json': 'folder make_folder move_to_folder rename_folder remove_folder tag remove rename',
  'library/media.json media/card.mp4':
    'set_media_info interpret_media link_reference move_media clip_height fetch_media relink_reference relink_media refetch_media import_file delete_reference clean',
  'library/card.png': 'mark_example remove_example guard_example promote_example',
  'descriptions.json': 'describe',
  'transcripts/card.json': 'transcribe',
  'documents/brief.md': 'delete_document',
  'chats/c1.json': 'new_chat chat_send withdraw_message create_assignment send_to_assignment resolve_assignment answer_agent rename_chat delete_chat',
  'golden/card/a.png': 'ci',
  'media/colour/mini/config.ocio media/colour/mini/luts/look.cube': 'set_project_colour reset_project_colour',
};
// Registry writers outside the representative live paths. Some control the room directly.
export const other = {
  'private save history': 'snapshot',
  'Cloud copies and lifecycle': 'cloud_save cloud_sync cloud_open cloud_move cloud_delete',
  'Live connection and recovery': 'live_sync live_sync_reconnect live_sync_restore live_sync_seen set_cloud_sync',
  'Public links and copies': 'cloud_share cloud_unshare cloud_share_reset share_open copy_shared hub_org_share_policy',
  'Organization and membership': [
    'hub_org_create hub_org_checkout hub_org_cancel hub_org_rename hub_org_delete hub_org_invite',
    'hub_org_revoke hub_org_role hub_org_remove hub_org_leave',
  ].join(' '),
  'Remote chat control': 'stop_chat',
  'Cloud renders': 'cloud_render cloud_render_delete',
  'Market and packages': 'open_pack hub_publish hub_yank hub_request_public hub_creator hub_review hub_trust',
  'Account plans': 'hub_plan hub_org_ending hub_org_give hub_payments hub_checkout hub_cancel_plan hub_test_checkout hub_test_change hub_test_cancel',
  'Services and diagnostics': 'share_feedback beta_redeem beta_apply beta_invites beta_sign_out save_curve_preset delete_curve_preset doctor track',
  'Extensions on this computer': 'install_extension enable_extension disable_extension uninstall_extension open_panel panel_event close_panel',
  'Other projects': 'new_project duplicate_project',
  'Exports and jobs':
    'pack_folder pack_layer pack_component pack_project_package pack_media export_logs pin cut_still clip_stills render export_frame export_sound export_captions export_html create_proxy proxy_demand waveform jobs cancel export_project pack_project export_feedback export_item',
  'Device and Studio': [
    'set_orchestration downloads link e2ee_setup e2ee_unlock set_provider add_model remove_model remove_provider set_memory empty_caches',
    'record_activity set_analytics set_feedback_text set_price proxy_settings set_monitor_view page_domains_seen open_project index_folder reveal move_project forget_project delete_project project_cover show_in_studio',
  ].join(' '),
};

// A service or a presence update can affect other people without writing a project file.
// Check names explicitly rather than treating every new read as local by default.
export const remaining = {
  'Live participants': 'presence presence_set',
  'Current connection': 'cloud_sync_status live_sync_status sync_state e2ee_status',
  'Cloud projects, spaces and links': 'cloud_projects hub_orgs hub_org cloud_share_info cloud_renders cloud_render_link',
  'Account and session': 'hub_sign_in hub_sign_in_check hub_sign_out hub_me hub_profile hub_users hub_billing_portal hub_test_portal',
  Marketplace: [
    'market_preview hub_search hub_hot_tags hub_items hub_info hub_outdated hub_mine hub_favorites hub_favorite hub_unfavorite',
    'hub_update hub_cover hub_unlist hub_relist hub_delete',
  ].join(' '),
  'Other services and model discovery': 'list_models list_agent_models beta beta_tags beta_related_tags curve_presets',
  'Chats and assignments': 'list_chats get_chat chat_context prompt_preview wait_assignments orchestration list_assignments read_assignment',
  'Project history and branches': 'list_branches read_branch history diff changes lookup pending_changes show undo_state',
  Review:
    'list_feedback_tags list_notes feedback_state features list_features cases distill check_lint_rule recall_feedback trail list_examples get_example check_examples',
  'Media, files and staging': [
    'read_picture media_credits list_references list_media find_media source_uses cached_frames media_state colour_hint media_look upload_part missing_references missing_media',
    'list_codebases read_document reference_frame transcript inspect_colour_config convert_colour project_colour colour_views',
  ].join(' '),
  'Project and library': [
    'info list_assets get_asset list_compositions get_composition list_fonts list_tokens layer_dependencies folder_bundle package_tags list_packages',
    'taste list_styles list_motion used_in element_params timeline_rows read_item timeline search read_tsx list_presets performance_keys',
    'find_silence',
    'control_bake_target expression_bake_target tool_console_target tool_panel tool_gesture_target browse list_templates get_template list_skills list_strings camera_rig studio_map',
  ].join(' '),
  'Inspect and render': 'lint motion elements_at still look profile sheet preview compare measure_loudness list_sound_effects',
  'Device and settings':
    'list_engines list_providers memory caches usage activity logs analytics list_prices list_projects working_projects indexed_folders extensions',
};

// Relayed tags have the same meaning in both directions, although the payloads can differ.
const relay = {
  progress: 'Announce upload progress. MediaQuota covers storage. Progress notices are unmodeled.',
  ask: 'Keep a request for the home device and report whether that device is online, with its state (waiting, taken under a lease, unknown). See agent/Handoff, agent/Takeover and access/InFlight.',
  turn: 'Relay a chat update. No streaming model.',
  done: 'Remove a request by id: its holder under the current lease epoch, or its sender while untaken; a cancel of a taken one stops its home. See agent/Handoff, agent/Takeover and access/InFlight.',
  stop: 'Request a chat stop. See agent/Handoff for pending work, excluding running tool effects.',
  presence: 'Relay current participants, send a fresh list on join and clear on departure. See presence/Remote.',
} satisfies Record<ToRoom['t'] & FromRoom['t'], string>;

const toRoom = {
  hello: 'Join or reconnect with supported features, copy id and sequence. See Room.Back, Access and Share.',
  change: 'Seed, recover or send a numbered batch. See Room.Flush and Take, System.Join and Send.',
  resync: 'Request full state. Room models reconnect. This explicit request is unmodeled.',
  take: 'The home device asks for a lease on a waiting request before it runs it. See agent/Takeover.HomeTake.',
  check: 'Before a tool runs, recheck the lease, the asker membership and edit seat, and the home seat in one turn. See agent/Takeover.HomeExec.',
  confirm: 'A person asks for a request whose outcome is unknown to run again. See agent/Takeover.Confirm.',
  giveup: 'A person gives up on a silent lease holder: unknown when anything was done under it. See agent/Takeover.GiveUp.',
  ...relay,
} satisfies Record<ToRoom['t'], string>;

const fromRoom = {
  state: 'Replace the agreed files, including after a refused seed. See Room.Hear and System.Join.',
  catchup: 'Apply missed revisions. See Room.Hear.',
  applied: 'Deliver a numbered revision. See Room.Hear. The model abstracts away dropped and overwritten field reports.',
  error: 'Reject a call or require an update. See the codes below. A rejection need not include a code.',
  read: 'Switch between editing and viewing. See Access and Room.Promote.',
  taken: 'Grant a request lease with its epoch. See agent/Takeover.HomeTake.',
  checked: 'The lease and access hold for the next tool. See agent/Takeover.HomeExec.',
  lease: 'Refuse a take or check, or end a lease, with a coded reason. See agent/Takeover.HomeAbandon.',
  fenced: 'A change made under a lease that is not current was not applied; its number is fenced. See agent/Takeover.HomeWrite.',
  ignored: 'A change numbered at or below the copy fence was not applied; the copy sends it again past the fence. See Room.Take (AnswerStale) and Room.Hear.',
  ...relay,
} satisfies Record<FromRoom['t'], string>;

const errors = {
  busy: 'Another process owns the copy. Close it and reconnect manually. See Busy.Actionable and Busy.Manual.',
  devices: 'Device limit. See Access.',
  read: 'Write refused. See Access and System.ReaderNoEffect.',
  deleted: 'Project gone. See Delete and System.Delete.',
  retry: 'Storage failed. Reconnect to resolve the pending write. See Room.TakeFail and HearRetry.',
  access: 'Access ended or was never held: the copy stops and keeps its files. See Access and access/InFlight.',
  upgrade: 'The client cannot read every file the room has: it stops until updated. See sync/Save client support.',
} satisfies Record<NonNullable<Extract<FromRoom, { t: 'error' }>['code']>, string>;

function table(label: string, rows: Record<string, string>) {
  return ['| ' + label + ' | Meaning |', '| --- | --- |', ...Object.entries(rows).map(([key, value]) => '| `' + key + '` | ' + value + ' |')].join('\n');
}

function section(title: string, groups: Record<string, string>) {
  const rows = Object.entries(groups).map(([scope, names]) => {
    const ops = names.split(' ').map((name) => '`' + name + '`');
    return '| ' + scope + ' | ' + ops.length + ' | ' + ops.join(' ') + ' |';
  });
  return ['## ' + title, '', '| Scope | Count | Operations |', '| --- | ---: | --- |', ...rows].join('\n');
}

if (import.meta.main) {
  const operations = registry.operations;
  const external = operations.filter((o) => o.openWorld).map((o) => '`' + o.name + '`');
  console.log(
    [
      '# Live sync and network operations',
      'The first three tables partition all ' +
        operations.length +
        ' registry operations by their primary effect. A single operation can cause several network events. See docs/agents/collaboration.md for the model bounds and test commands.',
      section('Writes that can travel through the room, by sample path', outputs),
      section('Other declared writers, including direct Hub actions', other),
      section('Operations without a registry write flag, including service calls', remaining),
      '## Operations that declare openWorld (' + external.length + ')',
      'This cross-cutting list repeats names from the tables. A missing hint does not establish that an operation stays offline.',
      external.join(' '),
      '## What the models check',
      'Room.Edit stands for a changed property. Tsx checks tree edits and Keyframes checks changes per property. Undo checks which fields each copy can still undo or redo after delivery. Reversal checks peer edits in flight. Collections checks independent first replies, tags and translations.',
      'Save checks private snapshot promotion while another copy converts the project or saves. Room checks delivery separately. The registry entries above are not individual TLA+ actions.',
      'The seeded walk in test/collaboration-monkey.test.ts drives set_tsx_attrs, undo and redo. The scheduled walk in test/collaboration-schedule.test.ts adds replies, tags and translations and separates sends from acknowledgements. Other operations need their own implementation checks.',
      '## Live protocol',
      table('Copy to room', toRoom),
      table('Room to copy', fromRoom),
      table('Error code', errors),
      'WebSocket ping and pong run outside these unions. Change batches set a value (including add), delete it or reorder items. A path may name a whole file, property, item id or keyframed property.',
      'Edits outside the registry, delayed file scans, automatic saves, upload completion, dropped sockets, timeouts, restarts, role changes and deletion can also change what another copy sees.',
    ].join('\n\n'),
  );
}
