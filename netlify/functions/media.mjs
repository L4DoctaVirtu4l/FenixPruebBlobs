/* GET /media/<archivo>  ->  fotos subidas desde el administrador (guardadas en Netlify Blobs).
   Cada archivo tiene un nombre único, así que se cachea un año en el navegador y en el CDN. */
import { TAG_MEDIA, mediaStore } from '../lib/shared.mjs';

const KEY = /^[a-z0-9][a-z0-9._-]{0,120}$/;

export default async (req) => {
  const key = decodeURIComponent(new URL(req.url).pathname.replace(/^\/media\//, ''));
  if (!KEY.test(key)) return new Response('No encontrado', { status: 404 });

  let found = null;
  try { found = await mediaStore().getWithMetadata(key, { type: 'arrayBuffer' }); } catch (e) { console.error(e); }
  if (!found) return new Response('No encontrado', { status: 404, headers: { 'Cache-Control': 'no-store' } });

  return new Response(found.data, {
    headers: {
      'Content-Type': (found.metadata && found.metadata.type) || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Netlify-CDN-Cache-Control': 'public, max-age=31536000, durable',
      'Cache-Tag': TAG_MEDIA
    }
  });
};

export const config = { path: '/media/*' };
