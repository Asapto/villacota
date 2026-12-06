import { cp, mkdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const destination = new URL('dist/', root);
await mkdir(destination, { recursive: true });
for (const name of ['index.html', 'styles.css', 'script.js', 'tour.css', 'tour.js', 'booking.js', 'photos', 'admin']) {
  await cp(new URL(name, root), new URL(name, destination), { recursive: true });
}
