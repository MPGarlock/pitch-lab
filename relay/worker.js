/* Pitch Lab relay — a Cloudflare Worker that forwards coach calls to players' phones as Web Push notifications.
   Setup: create a Worker, paste this file, bind a KV namespace as PL. No other configuration needed.
   Optional variable VAPID_SUBJECT (a mailto: or https: URL identifying you to Apple/Google push services). */

const ROLES = ['catcher', 'pitcher', 'offense'];
const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const concat = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length; } return out; };
const sha = async s => b64u(await crypto.subtle.digest('SHA-256', enc.encode(s)));

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...CORS } });

/* ---------- VAPID keys (made on first use, kept in KV) ---------- */
async function vapidKeys(env) {
  const have = await env.PL.get('vapid', 'json');
  if (have) return have;
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const keys = { pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), priv: await crypto.subtle.exportKey('jwk', kp.privateKey) };
  await env.PL.put('vapid', JSON.stringify(keys));
  return keys;
}
async function vapidAuth(env, endpoint) {
  const keys = await vapidKeys(env);
  const key = await crypto.subtle.importKey('jwk', keys.priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'https://mpgarlock.github.io/pitch-lab/' })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.pub}`;
}

/* ---------- RFC 8291 payload encryption (aes128gcm) ---------- */
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
async function encryptPayload(p256dh, auth, plaintext) {
  const uaPub = unb64u(p256dh), authSecret = unb64u(auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(plaintext, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // record size 4096
  return concat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
async function sendPush(env, sub, payload) {
  const body = await encryptPayload(sub.keys.p256dh, sub.keys.auth, enc.encode(payload));
  return fetch(sub.endpoint, {
    method: 'POST', body,
    headers: { authorization: await vapidAuth(env, sub.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '60', urgency: 'high' }
  });
}

/* ---------- API ---------- */
const teamOk = t => typeof t === 'string' && /^[a-z0-9-]{3,40}$/.test(t);
async function checkPin(env, team, pin) {
  const want = await env.PL.get('team:' + team);
  if (!want) return 'Unknown team — the coach connects first.';
  if (want !== await sha(team + ':' + pin)) return 'Wrong PIN.';
  return null;
}
async function subsFor(env, team) {
  const out = []; let cursor;
  do { const r = await env.PL.list({ prefix: `sub:${team}:`, cursor }); out.push(...r.keys); cursor = r.list_complete ? null : r.cursor; } while (cursor);
  return out;
}

export async function handle(req, env) {
  const url = new URL(req.url), p = url.pathname.replace(/\/+$/, '') || '/';
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try {
    if (req.method === 'GET' && p === '/') return json({ ok: true, service: 'pitch-lab-relay' });
    if (req.method === 'GET' && p === '/vapid') return json({ key: (await vapidKeys(env)).pub });
    if (req.method === 'GET' && p === '/status') {
      const team = (url.searchParams.get('team') || '').toLowerCase(); if (!teamOk(team)) return json({ error: 'Bad team code.' }, 400);
      const counts = { catcher: 0, pitcher: 0, offense: 0 };
      for (const k of await subsFor(env, team)) if (k.metadata && counts[k.metadata.role] != null) counts[k.metadata.role]++;
      return json(counts);
    }
    if (req.method === 'GET' && p === '/data') {
      const team = (url.searchParams.get('team') || '').toLowerCase(), key = url.searchParams.get('key') || '';
      if (!teamOk(team) || !/^(lineup|game:[a-z0-9]{4,24})$/.test(key)) return json({ error: 'Bad request.' }, 400);
      return json({ value: await env.PL.get(`data:${team}:${key}`, 'json') });
    }
    if (req.method === 'GET' && p === '/games') {
      const team = (url.searchParams.get('team') || '').toLowerCase(); if (!teamOk(team)) return json({ error: 'Bad team code.' }, 400);
      const keys = (await env.PL.list({ prefix: `data:${team}:game:` })).keys.slice(-100);
      const games = (await Promise.all(keys.map(k => env.PL.get(k.name, 'json')))).filter(Boolean);
      return json({ games });
    }
    if (req.method !== 'POST') return json({ error: 'Not found' }, 404);
    const b = await req.json().catch(() => ({}));
    if (p === '/team') {
      const team = String(b.team || '').toLowerCase(), pin = String(b.pin || '');
      if (!teamOk(team)) return json({ error: 'Team code: 3–40 lowercase letters, numbers or dashes.' }, 400);
      if (pin.length < 4) return json({ error: 'PIN must be at least 4 characters.' }, 400);
      const have = await env.PL.get('team:' + team), h = await sha(team + ':' + pin);
      if (!have) { await env.PL.put('team:' + team, h); return json({ ok: true, created: true }); }
      return have === h ? json({ ok: true, created: false }) : json({ error: 'That team code is taken, or the PIN is wrong.' }, 403);
    }
    if (p === '/data') {
      const team = String(b.team || '').toLowerCase(), key = String(b.key || '');
      if (!teamOk(team) || !(await env.PL.get('team:' + team))) return json({ error: 'Unknown team code — check with your coach.' }, 400);
      if (!/^(lineup|game:[a-z0-9]{4,24})$/.test(key)) return json({ error: 'Bad key.' }, 400);
      if (key === 'lineup') { const bad = await checkPin(env, team, String(b.pin || '')); if (bad) return json({ error: bad }, 403); }
      const val = JSON.stringify(b.value ?? null); if (val.length > 400000) return json({ error: 'Too large.' }, 413);
      const v = b.value || {}, meta = key === 'lineup' ? { updated: Date.now() } : { date: String(v.date || ''), opp: String(v.opp || '').slice(0, 40) };
      await env.PL.put(`data:${team}:${key}`, val, { metadata: meta });
      return json({ ok: true });
    }
    if (p === '/subscribe') {
      const team = String(b.team || '').toLowerCase(), role = String(b.role || ''), sub = b.sub || {};
      if (!teamOk(team) || !(await env.PL.get('team:' + team))) return json({ error: 'Unknown team code — check with your coach.' }, 400);
      if (!ROLES.includes(role)) return json({ error: 'Bad role.' }, 400);
      if (!/^https:\/\//.test(sub.endpoint || '') || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return json({ error: 'Bad subscription.' }, 400);
      const id = (await sha(sub.endpoint)).slice(0, 32), key = `sub:${team}:${id}`;
      const old = await env.PL.get('ep:' + id); if (old && old !== key) await env.PL.delete(old);
      await env.PL.put(key, JSON.stringify({ role, sub: { endpoint: sub.endpoint, keys: sub.keys } }), { metadata: { role } });
      await env.PL.put('ep:' + id, key);
      return json({ ok: true });
    }
    if (p === '/unsubscribe') {
      const id = (await sha(String(b.endpoint || ''))).slice(0, 32), key = await env.PL.get('ep:' + id);
      if (key) { await env.PL.delete(key); await env.PL.delete('ep:' + id); }
      return json({ ok: true });
    }
    if (p === '/call') {
      const team = String(b.team || '').toLowerCase(), roles = (Array.isArray(b.roles) ? b.roles : []).filter(r => ROLES.includes(r));
      const bad = teamOk(team) ? await checkPin(env, team, String(b.pin || '')) : 'Bad team code.'; if (bad) return json({ error: bad }, 403);
      const m = b.msg || {}, payload = JSON.stringify({ title: String(m.title || 'Call').slice(0, 60), body: String(m.body || '').slice(0, 120), ts: Number(m.ts) || Date.now() });
      const targets = (await subsFor(env, team)).filter(k => k.metadata && roles.includes(k.metadata.role));
      let sent = 0, failed = 0;
      await Promise.all(targets.map(async k => {
        const rec = await env.PL.get(k.name, 'json'); if (!rec) return;
        try {
          const r = await sendPush(env, rec.sub, payload);
          if (r.status === 404 || r.status === 410) { await env.PL.delete(k.name); failed++; }
          else if (r.ok) sent++; else failed++;
        } catch (e) { failed++; }
      }));
      return json({ ok: true, sent, failed });
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    return json({ error: 'Relay error: ' + (e && e.message || e) }, 500);
  }
}

export default { fetch: (req, env) => handle(req, env) };
