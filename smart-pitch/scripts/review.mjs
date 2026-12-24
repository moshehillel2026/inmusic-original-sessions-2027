// `npm run review`: the review environment. Data and the access key persist in smart-pitch/.local (never committed).
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { startEnvironment } from './environment.mjs';

const local = path.resolve(import.meta.dirname, '../.local');
const keyFile = path.join(local, 'admin-key.txt');
fs.mkdirSync(local, { recursive: true });
if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, randomBytes(32).toString('base64url'), { mode: 0o600 });

const env = await startEnvironment({ ports: { player: 8790, api: 8791, admin: 8792 }, persist: path.join(local, 'data'), adminKey: fs.readFileSync(keyFile, 'utf8').trim() });
console.log(`
InMusic Studio | Smart Pitch Analytics V1.1 — סביבת סקירה מקומית
  נגן ניסוי:    ${env.url.player}
  מרכז ניהול:   ${env.url.admin}
  מפתח כניסה:   ${env.adminKey}
עצירה: Ctrl+C
`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => env.stop().finally(() => process.exit(0)));
