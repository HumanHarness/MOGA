// Compile-only checks for the two media lists used by project refresh.
import { rpc } from '../api';

async function projectMedia() {
  const media = await rpc('list_media', {});
  const reference = (await rpc('list_references', {}))[0];
  media.map((file) => file.bytes);
  reference.good.concat(reference.bad);
  // @ts-expect-error videos are listed separately
  media.filter((file) => file.kind === 'video');
  // @ts-expect-error a reference mark is identified by its string id
  reference.good.map((mark) => mark.id);
}
void projectMedia;
