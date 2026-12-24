import { HttpError } from './validate.js';

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
}
export async function readJson(request, maxBytes) {
  const raw = await request.text();
  if (raw.length > maxBytes) throw new HttpError(413, 'הבקשה גדולה מדי');
  let body;
  try { body = JSON.parse(raw); } catch { throw new HttpError(400, 'JSON לא תקין'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'JSON לא תקין');
  return body;
}
export function randomToken(bytes = 16) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...data)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
