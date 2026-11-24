import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { localServer } from '../src/platform/local.js';

const projectFile = (path) => fileURLToPath(new URL('../' + path, import.meta.url));
if (!process.argv.includes('--built')) {
  const { buildClient } = await import('./build.js');
  await buildClient();
}
const database = process.env.CROSSTOWN_DB ?? projectFile('.local/couriers.sqlite');
await mkdir(dirname(database), {recursive:true, mode:0o700});
const port = Number(process.env.PORT ?? 4173);
const { server } = localServer({directory:projectFile('dist/client'), database});
server.listen(port, '127.0.0.1', () => console.log('Crosstown Rush  http://127.0.0.1:' + server.address().port));
