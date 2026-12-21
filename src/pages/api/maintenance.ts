import type { APIRoute } from 'astro';
import { timingSafeEqual } from 'node:crypto';
import { maintain } from '@/lib/admin/alerts';
export const prerender = false;
export const POST: APIRoute = async ({ request }) => {
  const secret = process.env.MAINTENANCE_SECRET || '';
  const auth = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + secret);
  if (secret.length < 32 || auth.length !== expected.length || !timingSafeEqual(auth, expected))
    return new Response(null, { status: 404 });
  try {
    return Response.json(await maintain());
  } catch {
    return new Response(null, { status: 503 });
  }
};
