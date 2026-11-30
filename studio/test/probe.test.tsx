import { open, test } from 'nsh/test';
test('probe', async () => {
  const app = await open('./probe/Probe.tsx', { width: 400, height: 200, network: 'live' });
  await app.wait(2500);
  console.log(JSON.stringify(await app.texts()));
});
