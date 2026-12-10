/* Fenix Aromatic - utilidades compartidas por las funciones de Netlify.
   - Acceso a Netlify Blobs (contenido y fotos).
   - Sesión del administrador: cookie firmada con HMAC (variables ADMIN_USER, ADMIN_PASSWORD, AUTH_SECRET). */
import { getStore } from '@netlify/blobs';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const NAMES = ['ajustes', 'inicio', 'catalogo', 'personalizar', 'contacto', 'instagram'];
export const COOKIE = 'fenix_admin';
export const SESSION_SECONDS = 60 * 60 * 12; // la sesión dura 12 horas
export const TAG_CONTENT = 'fenix-content';
export const TAG_MEDIA = 'fenix-media';

/* ---------- Blobs ---------- */
export const contentStore = () => getStore({ name: 'fenix-content', consistency: 'strong' });
export const mediaStore = () => getStore({ name: 'fenix-media', consistency: 'strong' });
export const authStore = () => getStore({ name: 'fenix-auth', consistency: 'strong' });

/* Si todavía no se guardó nada desde el administrador, se usa el JSON original de /content */
export async function readStatic(req, name) {
  try {
    const r = await fetch(new URL('/content/' + name + '.json', req.url));
    if (r.ok) return await r.json();
  } catch (e) { /* sin archivo original */ }
  return {};
}

/* ---------- Respuestas ---------- */
export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
  });
}

/* ---------- Configuración de acceso ---------- */
export function config() {
  const user = process.env.ADMIN_USER || '';
  const pass = process.env.ADMIN_PASSWORD || '';
  const secret = process.env.AUTH_SECRET || '';
  return { user, pass, secret, ok: Boolean(user && pass && secret) };
}

export function safeEqual(a, b) {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

/* Cambiar la contraseña o AUTH_SECRET invalida todas las sesiones abiertas */
function passVersion(c) {
  return createHmac('sha256', c.secret).update('pv:' + c.pass).digest('base64url').slice(0, 16);
}

export function createToken(c) {
  const payload = { u: c.user, pv: passVersion(c), exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', c.secret).update(body).digest('base64url');
  return body + '.' + sig;
}

function verifyToken(token, c) {
  if (typeof token !== 'string' || token.indexOf('.') < 1) return null;
  const [body, sig] = token.split('.');
  const good = createHmac('sha256', c.secret).update(body).digest('base64url');
  if (!safeEqual(sig, good)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!p || typeof p.exp !== 'number' || p.exp < Math.floor(Date.now() / 1000)) return null;
  if (!safeEqual(p.u, c.user) || !safeEqual(p.pv, passVersion(c))) return null;
  return p;
}

function readCookie(req, name) {
  const raw = req.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

export function sessionCookie(token) {
  return COOKIE + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + SESSION_SECONDS;
}
export function clearCookie() {
  return COOKIE + '=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
}

export function getSession(req) {
  const c = config();
  if (!c.ok) return null;
  return verifyToken(readCookie(req, COOKIE), c);
}

/* Exige sesión válida. En operaciones que modifican datos exige además el encabezado propio
   y que el origen sea este mismo sitio (protección contra CSRF). */
export function requireAdmin(req) {
  const c = config();
  if (!c.ok) return { error: json({ error: 'Faltan las variables ADMIN_USER, ADMIN_PASSWORD y AUTH_SECRET en Netlify.' }, 500) };
  const session = getSession(req);
  if (!session) return { error: json({ error: 'Sesión no válida o vencida.' }, 401) };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.get('origin');
    if (req.headers.get('x-fenix-admin') !== '1' || (origin && origin !== new URL(req.url).origin)) {
      return { error: json({ error: 'Solicitud rechazada.' }, 403) };
    }
  }
  return { session };
}

export function slug(s) {
  return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
