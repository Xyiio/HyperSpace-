// POST { token, scriptId } → counts an indicator install, once per signed-in wallet.
import { admin, cors, json, sessionAddress } from '../_shared/verify.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const { token, scriptId } = await req.json().catch(() => ({}));
  if (typeof scriptId !== 'string' || !/^[0-9a-f-]{36}$/.test(scriptId)) return json({ error: 'Invalid script id.' }, 400);
  const db = admin();
  const address = await sessionAddress(db, token);
  if (!address) return json({ error: 'Your wallet sign-in expired; sign in again.' }, 401);
  const { error } = await db.rpc('record_install', { sid: scriptId, wallet: address });
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true });
});
