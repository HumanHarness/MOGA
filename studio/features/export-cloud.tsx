// 上传到云端 in the Exports panel (export.tsx): a video sent to one's cloud space as a cloud render (cloud-renders.tsx,
// docs/decisions/hub.md#cloud-renders) as soon as it is done, whether it was pressed before the render ended or after.
// One action per video that is or will be done; its state is one more piece of the row's line.
import { t as tr } from 'nsh/i18n';
import { here, type Win } from '../scope';
import { tell } from '../store';
import { IconButton } from '../ui/button';
import { requireSignIn } from './account';
import { sendRender } from './cloud-renders';

/** Asked before the render ended, uploading, in the cloud, or failed (cloudError says why). */
export type CloudState = 'asked' | 'uploading' | 'done' | 'failed';
/** What an export entry keeps of it: its state, the cloud render it became, why it failed. */
export type CloudFields = { cloud?: CloudState; cloudId?: string; cloudError?: string };
type Video = CloudFields & { key: number; composition: string; status: string; out?: string };
type Patch = (key: number, p: CloudFields) => void;

/** Sends a done video to one's cloud space; one not done yet is marked, and goes once it is (afterRender). */
export async function toCloud(e: Video, patch: Patch) {
  const w = here();
  const p = (x: CloudFields) => w.run(() => patch(e.key, x));
  if (e.status !== 'done' || !e.out) return p({ cloud: 'asked', cloudError: undefined });
  p({ cloud: 'uploading', cloudError: undefined });
  try {
    const r = await sendRender(e.out, e.composition, w);
    p({ cloud: 'done', cloudId: r.id });
    w.run(() => tell(tr('export.cloud_done', { file: r.name })));
  } catch (err) {
    // the account is the server's (one signed in elsewhere counts): asked to sign in only when it has none
    if (!/hub_sign_in/.test((err as Error).message)) return p({ cloud: 'failed', cloudError: (err as Error).message });
    p({ cloud: undefined });
    w.run(() => requireSignIn(() => void toCloud({ ...e, cloud: undefined }, patch)));
  }
}

/** The render is done: a video asked for before it ended goes now. */
export function afterRender(w: Win, queue: Video[], key: number, out: string, patch: Patch) {
  const e = queue.find((x) => x.key === key);
  if (e?.cloud === 'asked') void w.run(() => toCloud({ ...e, status: 'done', out }, patch));
}

const LINE: Record<CloudState, () => string> = {
  asked: () => tr('export.cloud_asked'),
  uploading: () => tr('export.cloud_uploading'),
  done: () => tr('export.cloud_in'),
  failed: () => tr('export.cloud_failed'),
};
/** Its piece of the row's line, and why an upload failed. */
export const cloudLine = (e: Video) => (e.cloud ? [LINE[e.cloud](), e.cloudError ?? ''] : []);

/** 上传到云端 on a video waiting, rendering or done (again after a failure), 已在云端 once it is there. */
export function CloudAction(props: { e: Video; patch: Patch }) {
  const e = () => props.e;
  const may = () => (e().status === 'waiting' || e().status === 'running' || e().status === 'done') && (!e().cloud || e().cloud === 'failed');
  return (
    <>
      <If when={may()}>
        <IconButton
          icon="cloud-upload"
          label={tr('export.cloud')}
          size="sm"
          onPress={() => void toCloud(e(), props.patch)}
          testID={`export-cloud-${e().key}`}
        />
      </If>
      <If when={e().cloud === 'done'}>
        <IconButton icon="cloud-check" label={tr('export.cloud_in')} size="sm" disabled onPress={() => {}} testID={`export-cloud-${e().key}`} />
      </If>
    </>
  );
}
