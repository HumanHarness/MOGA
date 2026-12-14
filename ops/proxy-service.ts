import { logError } from '../core/log.ts';
import { bindProxyQueue } from './proxy.ts';
import { queueProxy } from './proxy-jobs.ts';
import type { JobRunner } from './render-jobs.ts';

export function connectProxies(runner: JobRunner, dir: string) {
  return bindProxyQueue(
    dir,
    (work) => {
      const job = queueProxy(runner, work);
      return job ? () => runner.wait(job.id) : undefined;
    },
    (event, e, src) => logError(event, e, { data: { src } }),
  );
}
