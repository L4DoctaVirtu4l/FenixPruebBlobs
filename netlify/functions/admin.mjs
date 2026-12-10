/* API del administrador:  /api/admin/*
     POST   login            {user, password}
     POST   logout
     GET    session
     GET    content/<nombre>     lee un archivo de contenido
     PUT    content/<nombre>     guarda (publica) un archivo de contenido
     GET    media                lista de fotos subidas
     POST   media                sube una foto (cuerpo binario, encabezado X-Filename)
     DELETE media/<archivo>      borra una foto subida */
import { createHash } from 'node:crypto';
import { purgeCache } from '@netlify/functions';
import {
  NAMES, TAG_CONTENT, TAG_MEDIA, authStore, clearCookie, config as authConfig, contentStore, createToken, getSession,
  json, mediaStore, readStatic, requireAdmin, safeEqual, sessionCookie, slug
} from '../lib/shared.mjs';

const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_CONTENT = 300 * 1024;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const KEY = /^[a-z0-9][a-z0-9._-]{0,120}$/;

async function purge(tag) {
  try { await purgeCache({ tags: [tag] }); } catch (e) { console.error('No se pudo limpiar la caché:', e && e.message); }
}

/* Reconoce el tipo real de imagen por su contenido (no por lo que diga el navegador) */
function sniffImage(b) {
  if (b.length > 12) {
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: 'image/png', ext: 'png' };
    if (b.toString('latin1', 0, 4) === 'GIF8') return { type: 'image/gif', ext: 'gif' };
    if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { type: 'image/webp', ext: 'webp' };
  }
  return null;
}

/* ---------- Inicio de sesión (con bloqueo temporal ante intentos repetidos) ---------- */
async function login(req, context) {
  const c = authConfig();
  if (!c.ok) return json({ error: 'El administrador no está configurado: faltan ADMIN_USER, ADMIN_PASSWORD y AUTH_SECRET en Netlify.' }, 500);

  let body = {};
  try { body = await req.json(); } catch (e) { /* cuerpo inválido */ }

  const ip = (context && context.ip) || req.headers.get('x-nf-client-connection-ip') || 'desconocida';
  const key = 'ip-' + createHash('sha256').update(ip).digest('hex').slice(0, 24);
  const store = authStore();
  const now = Date.now();

  let rec = null;
  try { rec = await store.get(key, { type: 'json' }); } catch (e) { /* sin registro */ }
  if (rec && rec.until && rec.until > now) {
    const min = Math.ceil((rec.until - now) / 60000);
    return json({ error: 'Demasiados intentos. Probá de nuevo en ' + min + ' min.' }, 429);
  }

  const okUser = safeEqual(body.user || '', c.user);
  const okPass = safeEqual(body.password || '', c.pass);
  if (!(okUser && okPass)) {
    const fresh = rec && rec.first && now - rec.first < LOCK_MS;
    const count = (fresh ? rec.count : 0) + 1;
    const next = { count, first: fresh ? rec.first : now };
    if (count >= MAX_FAILS) next.until = now + LOCK_MS;
    try { await store.setJSON(key, next); } catch (e) { /* no bloquea el login */ }
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: 'Usuario o contraseña incorrectos.' }, 401);
  }

  if (rec) { try { await store.delete(key); } catch (e) { /* nada */ } }
  return json({ ok: true, user: c.user }, 200, { 'Set-Cookie': sessionCookie(createToken(c)) });
}

/* ---------- Contenido ---------- */
async function getContent(req, name) {
  if (!NAMES.includes(name)) return json({ error: 'Archivo desconocido.' }, 404);
  let data = null;
  try { data = await contentStore().get(name, { type: 'json' }); } catch (e) { console.error(e); }
  const source = data ? 'blob' : 'original';
  return json({ data: data || (await readStatic(req, name)), source });
}

async function putContent(req, name) {
  if (!NAMES.includes(name)) return json({ error: 'Archivo desconocido.' }, 404);
  const text = await req.text();
  if (text.length > MAX_CONTENT) return json({ error: 'El contenido es demasiado grande.' }, 413);
  let data;
  try { data = JSON.parse(text); } catch (e) { return json({ error: 'JSON inválido.' }, 400); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return json({ error: 'Formato inválido.' }, 400);

  await contentStore().setJSON(name, data, { metadata: { updated: new Date().toISOString() } });
  await purge(TAG_CONTENT);
  return json({ ok: true, updated: new Date().toISOString() });
}

/* ---------- Fotos ---------- */
async function listMedia() {
  const store = mediaStore();
  const { blobs } = await store.list();
  const items = await Promise.all(blobs.map(async (b) => {
    let meta = null;
    try { meta = await store.getMetadata(b.key); } catch (e) { /* sin metadatos */ }
    const m = (meta && meta.metadata) || {};
    return { key: b.key, path: '/media/' + b.key, name: m.name || b.key, size: Number(m.size) || 0, created: m.created || '' };
  }));
  items.sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return json({ items });
}

async function uploadMedia(req) {
  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length) return json({ error: 'Archivo vacío.' }, 400);
  if (buf.length > MAX_IMAGE) return json({ error: 'La imagen supera los 5 MB.' }, 413);
  const kind = sniffImage(buf);
  if (!kind) return json({ error: 'Formato no permitido. Usá JPG, PNG, WEBP o GIF.' }, 415);

  let original = 'imagen';
  try { original = decodeURIComponent(req.headers.get('x-filename') || 'imagen'); } catch (e) { /* nombre inválido */ }
  const base = slug(original.replace(/\.[^.]+$/, '')).slice(0, 40) || 'imagen';
  const key = Date.now().toString(36) + '-' + base + '.' + kind.ext;

  await mediaStore().set(key, buf, { metadata: { type: kind.type, name: original.slice(0, 120), size: buf.length, created: new Date().toISOString() } });
  return json({ ok: true, item: { key, path: '/media/' + key, name: original, size: buf.length, created: new Date().toISOString() } });
}

async function deleteMedia(key) {
  if (!KEY.test(key)) return json({ error: 'Nombre inválido.' }, 400);
  await mediaStore().delete(key);
  await purge(TAG_MEDIA);
  return json({ ok: true });
}

/* ---------- Enrutador ---------- */
export default async (req, context) => {
  const parts = new URL(req.url).pathname.replace(/^\/api\/admin\/?/, '').split('/').filter(Boolean);
  const [route, arg] = parts;
  const m = req.method;

  try {
    if (route === 'login' && m === 'POST') return await login(req, context);
    if (route === 'logout' && m === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
    if (route === 'session' && m === 'GET') {
      const s = getSession(req);
      return s ? json({ ok: true, user: s.u }) : json({ error: 'Sin sesión.', configured: authConfig().ok }, 401);
    }

    const auth = requireAdmin(req);
    if (auth.error) return auth.error;

    if (route === 'content' && arg && m === 'GET') return await getContent(req, arg);
    if (route === 'content' && arg && m === 'PUT') return await putContent(req, arg);
    if (route === 'media' && !arg && m === 'GET') return await listMedia();
    if (route === 'media' && !arg && m === 'POST') return await uploadMedia(req);
    if (route === 'media' && arg && m === 'DELETE') return await deleteMedia(arg);

    return json({ error: 'No encontrado.' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'Error del servidor.' }, 500);
  }
};

export const config = { path: '/api/admin/*' };
