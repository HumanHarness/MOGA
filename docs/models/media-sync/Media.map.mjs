// Chart labels for Media, for statechart.mjs. Write labels in the words of the person who reads
// the chart, not in variable or action names.
// v, before, and after map each variable to its value. Strings, numbers, and booleans keep their kind.
// Sequences and tuples, including functions over 1..n, read from 1 as in TLA+, so v.seat[1] is the
// first item. Reading index 0 stops the run. length, array methods, and spread still work. A
// method's index, such as indexOf or the i in map((x, i) => ...), still counts from 0.
// Sets become arrays. Records and other functions become objects.
// Variables: room, blob, aDisk, aOnline, bHeard, bCopy, bSpace, aged.

// The actions that the reader takes, by action name, when the chart separates what the reader does
// from what happens around the reader. facts.settled is true when only these are enabled. With
// --cover, the overview keeps only the shortest path to each settled state, plus every bug path.
// Leave it empty when every action counts the same.
export const readerActions = ['ADeletes', 'AReplaces', 'ARestores', 'AGoesOffline', 'AComesBack'];

// The label for one model state. facts.enabled is the set of actions the state enables,
// including steps that change no variable. A label "context: progress", such as
// "Primary down: write queued", puts the states of one context in one box, and can draw the
// overview as two parallel regions. Use that form only when the context and the progress change
// independently. A label without ": " draws each state on its own.
// Do not claim a result that a pending step can still change, such as "write lost" while a
// retry is still queued.
export function state(v, _facts) {
  const ver = v.room.hash === 'h2' ? '新版本' : '原版本';
  const b = v.blob[v.room.hash];
  let cloud = b === 'stored' ? '已在云端' : b === 'uploading' ? (v.aOnline ? 'A 上传中' : '等 A 上线') : '云端没有';
  if (v.room.deleted) cloud = (v.aged ? '已清除' : '已删除（可恢复）') + '，' + cloud;
  const c = v.bCopy;
  const old = c.h !== v.bHeard.hash;
  const bs = {
    none: 'B 没有文件',
    downloading: old ? 'B 在下旧版本' : 'B 下载中',
    paused: 'B 空间不足，暂停',
    ready: old ? 'B 显示旧版本' : 'B 就绪',
    stale: 'B 旧版本待更新',
  }[c.st];
  return `${ver} ${cloud} · ${bs}`;
}

// The names of the two parallel regions, when the overview draws them: contexts, then progress.
// export const regionNames = ["Primary", "Write"];

// The group of one model state, in the reader's words, such as "Order shipped". The chart fills
// the states of one group with one color, and the legend names the groups. TLC still decides
// which states break a rule, and draws them with a thick red border on top of the group color.
// groupColors gives a group a light color. Groups without one take a palette color.
// export function group(v, facts) {}
// export const groupColors = { "Order shipped": "#d1f2eb" };

// The label for one step. A step that leaves the reader in the same state is not drawn,
// unless the reader takes it on a bug path. "" draws no label, and a numbered bug step shows the action.
// action is the action's name without its parameters, so compare before and after to tell which
// process or item the step changed.
// STEPS lists every definition that changes a variable. TLC names no step after one that another
// action uses in its /\ list, such as Log in Save == Log /\ saved' = TRUE, so delete its entry.
const STEPS = {
  OldVersionExpires: '旧版本过期',
  AComesBack: 'A 重新上线',
  ADeletes: 'A 删除素材',
  AGoesOffline: 'A 离线',
  AReplaces: 'A 换成新版本',
  ARestores: 'A 恢复删除',
  AUploads: 'A 传完',
  BDiskFills: 'B 磁盘满',
  BDownloadFails: 'B 下载失败',
  BFinishes: 'B 下载完',
  BFreesSpace: 'B 腾出空间',
  BHears: 'B 收到索引更新',
  BStartsDownload: 'B 开始下载',
  ThirtyDaysPass: '过了 30 天',
};
export function step(action, _before, _after) {
  return STEPS[action] ?? action;
}

// When the step can happen, in plain words, such as "after the lease expires". The chart shows
// "step [words]". "" adds nothing.
// export function guard(action, before, after) {}

// For a timer step, how many seconds the code waits, from the constant in the code. The chart
// shows "after N s, step". Return nothing for other steps.
// export function timer(action, before, after) {}

// Why a bad state is bad, in the reader's words, such as "a worker crashed after it took the job,
// and no other worker can take it". No variable, function, or event names.
// Counterexamples that break one rule with one cause are one bug, so two bugs that end in the
// same state stay apart only if their causes differ. Return null to group by the end state.
// export function cause(v, facts, invariant) {}

// The developer's words for one model state. With it, each bug is also drawn through these states.
// export function detail(v, facts) {}

// The legend's words for each status, in place of the defaults. Group entries keep their names.
// export const legend = { works: "Works on main", wrong: "Wrong on main", fixed: "Fixed in the open PR" };
