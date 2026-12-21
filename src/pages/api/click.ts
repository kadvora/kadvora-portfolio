import { boundedText, clientOrigin } from '@/lib/admin/request';
import type { APIRoute } from 'astro';
import { recordLink, linkKinds } from '@/lib/admin/metrics';
export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  if (request.headers.get('origin') !== clientOrigin(request, locals.originHost))
    return new Response(null, { status: 400 });
  const body = await boundedText(request, 16);
  const kind = linkKinds.find((item) => item === body);
  if (!kind) return new Response(null, { status: 400 });
  await recordLink(kind);
  return new Response(null, { status: 204 });
};
