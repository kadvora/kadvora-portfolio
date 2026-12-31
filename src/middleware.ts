import { defineMiddleware } from 'astro:middleware';
import { getSettings, unavailableSettings } from '@/lib/admin/settings';
import { isAdminHost, trustedOrigin, verifyCloudflareAccessIdentity } from '@/lib/admin/auth';
import { settingsScope } from '@/lib/admin/scope';
import { recordView } from '@/lib/admin/metrics';
import { assertPublicNotices } from '@/lib/legal';

const deny = (status = 404) =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) return next();
  const { request, url, locals } = context;
  const path = url.pathname;
  const previewHost =
    process.env.PORTFOLIO_PREVIEW === '1' &&
    !process.env.K_SERVICE &&
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(process.env.PREVIEW_HOST || '')
      ? process.env.PREVIEW_HOST!.toLowerCase()
      : '';
  const local =
    (import.meta.env.DEV || (process.env.PORTFOLIO_PREVIEW === '1' && !process.env.K_SERVICE)) &&
    ['127.0.0.1', 'localhost', '[::1]', ...(previewHost ? [previewHost] : [])].includes(
      url.hostname.toLowerCase(),
    );
  const admin = /^\/(?:api\/)?admin(?:\/|$)/i.test(path);
  const origin = trustedOrigin(request);
  if (!origin && (!local || admin || request.headers.has('x-forwarded-for'))) return deny();
  locals.originHost = origin?.host ?? url.host;
  locals.clientIp = origin?.ip ?? context.clientAddress;
  if (admin && !isAdminHost(locals.originHost)) return deny();
  if (!local) {
    if (admin !== isAdminHost(locals.originHost)) return deny();
    if (admin) {
      const identity = await verifyCloudflareAccessIdentity(request);
      if (!identity.ok) return deny(identity.status);
    }
    // The scheduler marks its authenticated keep-alive with a loopback address.
    // A normal health request still reports the live chat settings.
    if (path === '/api/health' && request.method === 'GET' && origin?.ip === '127.0.0.1') {
      return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    }
    if (!admin && !['/api/health', '/api/maintenance'].includes(path)) {
      try {
        assertPublicNotices(process.env);
      } catch {
        return deny(503);
      }
    }
  }
  if (path.startsWith('/_image')) return deny();
  let degraded = false;
  try {
    locals.settings = await getSettings();
  } catch {
    if (admin || path.startsWith('/api/')) return deny(503);
    degraded = true;
    locals.settings = unavailableSettings();
  }
  const response = await settingsScope.run(locals.settings, () => next());
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set(
    'Referrer-Policy',
    admin ? 'no-referrer' : 'strict-origin-when-cross-origin',
  );
  if (admin) response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (
    !degraded &&
    !admin &&
    request.method === 'GET' &&
    response.status === 200 &&
    /^\/(en|es)(?:\/(?:workflow|projects|privacy|legal)(?:\/[a-z0-9/-]*)?)?\/?$/.test(path) &&
    ['document', 'empty'].includes(request.headers.get('sec-fetch-dest') || '') &&
    !/(prefetch|prerender)/i.test(
      request.headers.get('sec-purpose') || request.headers.get('purpose') || '',
    ) &&
    !/bot|spider|crawler|lighthouse|pagespeed|headlesschrome/i.test(
      request.headers.get('user-agent') ?? '',
    )
  ) {
    await recordView(path);
  }
  return response;
});
