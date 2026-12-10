// Compile-only tests run by pnpm typecheck.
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
