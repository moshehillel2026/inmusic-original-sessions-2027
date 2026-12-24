// Builds each Worker as one self-contained file for the cloud review. Interface files are embedded,
// so no separate asset upload is needed.
import fs from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';

const here = path.resolve(import.meta.dirname, '..');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', webp: 'image/webp', jpg: 'image/jpeg' };

function embed(files) {
  const map = Object.fromEntries(files.map(([name, file]) => [name, { type: TYPES[path.extname(file).slice(1)], body: fs.readFileSync(file).toString('base64') }]));
  return `const map = ${JSON.stringify(map)};
const files = { fetch(input) {
  const { pathname } = new URL(input.url || input);
  const file = Object.hasOwn(map, pathname === '/' ? '/index.html' : pathname) && map[pathname === '/' ? '/index.html' : pathname];
  return file ? new Response(Uint8Array.from(atob(file.body), (c) => c.charCodeAt(0)), { headers: { 'content-type': file.type } }) : new Response('not found', { status: 404 });
} };\n`;
}
const folder = (dir) => fs.readdirSync(path.join(here, dir)).map((name) => [`/${name}`, path.join(here, dir, name)]);

const ENTRIES = {
  api: () => "export { default } from './public-api/src/index.js';",
  player: () => `import { createReview } from './review/src/index.js';\n${embed([...folder('player').filter(([n]) => n !== '/config.js'), ['/style.css', path.join(here, '../style.css')], ['/inmusic-share-logo.jpg', path.join(here, '../inmusic-share-logo.jpg')]])}export default createReview(files);`,
  admin: () => `import admin from './admin/src/index.js';\n${embed(folder('admin/ui'))}export default { fetch: (request, env) => admin.fetch(request, { ...env, ASSETS: files }) };`,
};
export async function bundleWorker(name) {
  const out = await esbuild.build({ stdin: { contents: ENTRIES[name](), resolveDir: here }, bundle: true, format: 'esm', target: 'es2024', write: false });
  return out.outputFiles[0].text;
}
