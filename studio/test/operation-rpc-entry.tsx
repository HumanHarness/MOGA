import { mount, signal, Text } from 'nsh';
import { requestOperation } from '../operation-client.ts';

const value = signal('loading');
mount(() => <Text>{value()}</Text>);
void requestOperation('http://127.0.0.1:8790/p/p0123456789', 'indexed_folders', {})
  .then((r) => r.json())
  .then((reply) => value.set(reply.ok ? reply.result.join(', ') : reply.error))
  .catch((error: Error) => value.set(error.message));
