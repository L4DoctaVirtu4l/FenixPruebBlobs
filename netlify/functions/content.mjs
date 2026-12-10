/* GET /api/content  ->  todos los textos del sitio en una sola respuesta.
   Se guarda en la caché de Netlify (CDN): la función casi no se ejecuta y no gasta créditos.
   Al publicar desde el administrador la caché se limpia sola, así que los cambios se ven al instante. */
import { NAMES, TAG_CONTENT, contentStore, readStatic } from '../lib/shared.mjs';

export default async (req) => {
  const out = {};
  let degraded = false;
  let store = null;
  try { store = contentStore(); } catch (e) { degraded = true; console.error(e); }

  await Promise.all(NAMES.map(async (name) => {
    let value = null;
    if (store) {
      try { value = await store.get(name, { type: 'json' }); } catch (e) { degraded = true; console.error(e); }
    }
    out[name] = value || (await readStatic(req, name));
  }));

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=0, must-revalidate'
  };
  if (!degraded) {
    headers['Netlify-CDN-Cache-Control'] = 'public, max-age=3600, stale-while-revalidate=86400, durable';
    headers['Cache-Tag'] = TAG_CONTENT;
  }
  return new Response(JSON.stringify(out), { headers });
};

export const config = { path: '/api/content' };
