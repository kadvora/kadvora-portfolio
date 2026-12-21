/**
 * Cloudflare Worker edge proxy for Kadvora Portfolio (public + private admin host).
 *
 * Security invariants:
 * 1. Sends only HTTPS traffic for PUBLIC_HOST and ADMIN_HOST to the origin.
 *    Public HTTP navigation and the exact www alias redirect at the edge.
 * 2. Strips spoofable internal/forwarding headers and injects verified origin secret,
 *    original validated host, and Cloudflare-verified client IP.
 * 3. Rejects `/admin` and `/api/admin` (and encoded/collapsed variants) on `PUBLIC_HOST`.
 * 4. Maps private root `/` (and `/admin`) on `ADMIN_HOST` internally to `/admin/` and
 *    forwards `/api/admin` without 3xx redirects and with `Cache-Control: no-store`.
 */

const ORIGIN_SECRET_HEADER = 'x-kadvora-origin-secret';
const TRUSTED_HOST_HEADER = 'x-kadvora-trusted-host';
const TRUSTED_IP_HEADER = 'x-kadvora-client-ip';

const MIN_ORIGIN_SECRET_CHARS = 32;
const MAX_PATHNAME_CHARS = 2048;

const DNS_HOSTNAME_RE =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

const EXACT_STRIPPED_HEADERS = new Set([
  'host',
  'authorization',
  'x-serverless-authorization',
  'connection',
  'keep-alive',
  'proxy-authorization',
  'proxy-authenticate',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'cookie',
  'forwarded',
  'via',
  'true-client-ip',
  'cf-connecting-ip',
  'cf-connecting-ipv6',
  'cf-pseudo-ipv4',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cf-worker',
  'cdn-loop',
  'x-real-ip',
  'x-client-ip',
  'cf-access-authenticated-user-email',
  'cf-access-authenticated-user-id',
  'cf-access-cert-serial',
]);

const STRIPPED_HEADER_PREFIXES = [
  'x-kadvora-',
  'x-origin-',
  'x-forwarded-',
  'x-trusted-',
  'x-envoy-',
  'x-cloud-trace-',
  'x-middleware-',
];

/**
 * @typedef {Object} WorkerEnv
 * @property {{fetch: (input:string, init:RequestInit) => Promise<Response>}} [CLOUD_RUN]
 * @property {string} [PUBLIC_ENABLED]
 * @property {string} [PUBLIC_HOST]
 * @property {string} [ADMIN_HOST]
 * @property {string} [ORIGIN_URL]
 * @property {string} [ORIGIN_VERIFY_SECRET]
 * @property {string} [MAINTENANCE_SECRET]
 */

/**
 * @param {string} value
 * @returns {boolean}
 */
function isPlaceholder(value) {
  const lower = value.toLowerCase();
  return (
    lower.includes('replace_me') ||
    lower.includes('replace-me') ||
    lower === 'change-me' ||
    lower === 'changeme'
  );
}

/**
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
function normalizeHostname(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  let host = raw.trim().toLowerCase();
  if (!host || isPlaceholder(host)) {
    return null;
  }
  if (host.endsWith(':443')) {
    host = host.slice(0, -4);
  }
  if (!DNS_HOSTNAME_RE.test(host) || host === 'localhost' || host.endsWith('.localhost')) {
    return null;
  }
  return host;
}

/**
 * @param {string} candidate
 * @returns {boolean}
 */
function isValidIpv4(candidate) {
  const parts = candidate.split('.');
  if (parts.length !== 4) {
    return false;
  }
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) {
      return false;
    }
    const num = Number(part);
    if (num < 0 || num > 255) {
      return false;
    }
  }
  return true;
}

/**
 * @param {string} candidate
 * @returns {boolean}
 */
function isValidIpv6(candidate) {
  if (candidate.includes('%') || candidate.includes(':::')) {
    return false;
  }
  let working = candidate;
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const ipv4Tail = working.slice(lastColon + 1);
    if (!isValidIpv4(ipv4Tail)) {
      return false;
    }
    working = `${working.slice(0, lastColon)}:0:0`;
  }

  const doubleParts = working.split('::');
  if (doubleParts.length > 2) {
    return false;
  }

  const hexGroupRe = /^[0-9a-f]{1,4}$/i;
  if (doubleParts.length === 1) {
    const groups = working.split(':');
    return groups.length === 8 && groups.every((g) => hexGroupRe.test(g));
  }

  const left = doubleParts[0] ? doubleParts[0].split(':') : [];
  const right = doubleParts[1] ? doubleParts[1].split(':') : [];
  if (left.length + right.length >= 8) {
    return false;
  }
  return left.every((g) => hexGroupRe.test(g)) && right.every((g) => hexGroupRe.test(g));
}

/**
 * @param {string | null} rawIp
 * @returns {string | null}
 */
function normalizeClientIp(rawIp) {
  if (typeof rawIp !== 'string') {
    return null;
  }
  const trimmed = rawIp.trim();
  if (!trimmed || trimmed.length > 45 || /\s/.test(trimmed)) {
    return null;
  }
  if (isValidIpv4(trimmed)) {
    return trimmed;
  }
  if (isValidIpv6(trimmed)) {
    return trimmed.toLowerCase();
  }
  return null;
}

/**
 * @param {number} status
 * @param {string} [body]
 * @param {Record<string, string>} [extraHeaders]
 * @returns {Response}
 */
function edgeResponse(status, body = '', extraHeaders = {}) {
  const headers = new Headers({
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  if (body) {
    headers.set('Content-Type', 'text/plain; charset=utf-8');
  }
  for (const [k, v] of Object.entries(extraHeaders)) {
    headers.set(k, v);
  }
  return new Response(body, { status, headers });
}

/**
 * @param {string} normalizedLowerPath
 * @returns {boolean}
 */
function isAdminReservedPath(normalizedLowerPath) {
  return (
    normalizedLowerPath === '/admin' ||
    normalizedLowerPath.startsWith('/admin/') ||
    normalizedLowerPath === '/api/admin' ||
    normalizedLowerPath.startsWith('/api/admin/')
  );
}

/**
 * @param {string} rawPathname
 * @returns {{ decodedLowerCollapsed: string; rawLowerCollapsed: string } | null}
 */
function inspectPathname(rawPathname) {
  if (!rawPathname.startsWith('/') || rawPathname.length > MAX_PATHNAME_CHARS) {
    return null;
  }
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }

  for (let i = 0; i < decoded.length; i += 1) {
    const code = decoded.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || decoded[i] === '\\') {
      return null;
    }
  }
  if (/(?:^|\/)\.\.(?:\/|$)/.test(decoded)) {
    return null;
  }

  return {
    decodedLowerCollapsed: decoded.replace(/\/+/g, '/').toLowerCase(),
    rawLowerCollapsed: rawPathname.replace(/\/+/g, '/').toLowerCase(),
  };
}

/**
 * @param {Headers} incoming
 * @param {boolean} isAdmin
 * @param {string} upstreamPath
 * @param {string} originSecret
 * @param {string} trustedHost
 * @param {string} clientIp
 * @returns {Headers}
 */
function buildSanitizedOriginHeaders(
  incoming,
  isAdmin,
  upstreamPath,
  originSecret,
  trustedHost,
  clientIp,
) {
  const sanitized = new Headers();
  for (const [key, value] of incoming.entries()) {
    const lower = key.toLowerCase();
    if (EXACT_STRIPPED_HEADERS.has(lower)) {
      continue;
    }
    if (STRIPPED_HEADER_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
      continue;
    }
    if (lower.startsWith('cf-access-') && !(isAdmin && lower === 'cf-access-jwt-assertion')) {
      continue;
    }
    if (
      isAdmin &&
      !upstreamPath.startsWith('/_astro/') &&
      (lower === 'if-none-match' || lower === 'if-modified-since')
    ) {
      continue;
    }
    sanitized.append(key, value);
  }

  if (isAdmin) {
    // Access authenticates the visitor at the edge. Only the application's
    // own session cookie and Access assertion are needed by the origin.
    const session = incoming
      .get('cookie')
      ?.split(';')
      .map((s) => s.trim())
      // Preserve duplicate names so the server can reject an ambiguous session.
      .filter((s) => /^__Host-kadvora_admin\s*=/.test(s))
      .join('; ');
    if (session) sanitized.set('cookie', session);
  }
  sanitized.set(ORIGIN_SECRET_HEADER, originSecret);
  sanitized.set(TRUSTED_HOST_HEADER, trustedHost);
  sanitized.set(TRUSTED_IP_HEADER, clientIp);
  return sanitized;
}

/** @param {WorkerEnv} env */
function originConfig(env) {
  const publicHost = normalizeHostname(env.PUBLIC_HOST);
  const adminHost = normalizeHostname(env.ADMIN_HOST);
  const originSecret =
    typeof env.ORIGIN_VERIFY_SECRET === 'string' ? env.ORIGIN_VERIFY_SECRET.trim() : '';

  let originBase;
  try {
    originBase = env.ORIGIN_URL ? new URL(env.ORIGIN_URL.trim()) : null;
  } catch {
    originBase = null;
  }

  if (
    !publicHost ||
    !adminHost ||
    publicHost === adminHost ||
    adminHost === 'www.' + publicHost ||
    !originBase ||
    originBase.username ||
    originBase.password ||
    originBase.port ||
    originBase.href !== originBase.origin + '/' ||
    originBase.protocol !== 'https:' ||
    !originBase.hostname.endsWith('.run.app') ||
    isPlaceholder(originBase.hostname) ||
    originBase.hostname.toLowerCase() === publicHost ||
    originBase.hostname.toLowerCase() === adminHost ||
    originSecret.length < MIN_ORIGIN_SECRET_CHARS ||
    isPlaceholder(originSecret)
  ) {
    return null;
  }
  return { originBase, originSecret, publicHost, adminHost };
}

export default {
  // Cron only. 5-minute intermediate ticks keep Cloud Run warm via GET /api/health
  // with zero Firestore writes; 15-minute boundary ticks run full POST /api/maintenance.
  async scheduled(event, env) {
    const config = originConfig(env);
    const secret = typeof env.MAINTENANCE_SECRET === 'string' ? env.MAINTENANCE_SECRET.trim() : '';
    if (
      !config ||
      secret.length < MIN_ORIGIN_SECRET_CHARS ||
      secret === config.originSecret ||
      isPlaceholder(secret)
    )
      throw new Error('Invalid maintenance configuration');
    if (!env.CLOUD_RUN) throw new Error('Missing private service binding');
    const scheduledTime = event && typeof event.scheduledTime === 'number' ? event.scheduledTime : NaN;
    const isWarmPulseOnly =
      Number.isFinite(scheduledTime) && new Date(scheduledTime).getUTCMinutes() % 15 !== 0;
    if (isWarmPulseOnly) {
      const pulse = await env.CLOUD_RUN.fetch(new URL('/api/health', config.originBase).href, {
        method: 'GET',
        redirect: 'error',
        headers: {
          [ORIGIN_SECRET_HEADER]: config.originSecret,
          [TRUSTED_HOST_HEADER]: config.publicHost,
          [TRUSTED_IP_HEADER]: '127.0.0.1',
        },
      });
      if (!pulse.ok) throw new Error('Portfolio health pulse unavailable');
      return;
    }
    const result = await env.CLOUD_RUN.fetch(new URL('/api/maintenance', config.originBase).href, {
      method: 'POST',
      redirect: 'error',
      headers: {
        [ORIGIN_SECRET_HEADER]: config.originSecret,
        [TRUSTED_HOST_HEADER]: config.publicHost,
        [TRUSTED_IP_HEADER]: '127.0.0.1',
        authorization: 'Bearer ' + secret,
      },
    });
    if (!result.ok) throw new Error('Portfolio maintenance unavailable');
  },
  /**
   * @param {Request} request
   * @param {WorkerEnv} env
   * @returns {Promise<Response>}
   */
  async fetch(request, env) {
    const config = originConfig(env);
    if (!config) return edgeResponse(503);
    const { originBase, originSecret, publicHost, adminHost } = config;

    let reqUrl;
    try {
      reqUrl = new URL(request.url);
    } catch {
      return edgeResponse(400);
    }

    if (reqUrl.protocol !== 'https:' && reqUrl.protocol !== 'http:') {
      return edgeResponse(400);
    }

    const urlHost = normalizeHostname(reqUrl.host);
    if (!urlHost) {
      return edgeResponse(404);
    }

    const rawHostHeader = request.headers.get('host');
    if (rawHostHeader !== null) {
      const headerHost = normalizeHostname(rawHostHeader);
      if (headerHost !== urlHost) {
        return edgeResponse(400);
      }
    }

    const isAlias = urlHost === 'www.' + publicHost;
    const isPublic = urlHost === publicHost || isAlias;
    const isAdmin = urlHost === adminHost;
    if (isPublic && env.PUBLIC_ENABLED !== '1') return edgeResponse(404);
    if (isAdmin && reqUrl.protocol !== 'https:') return edgeResponse(400);
    if (!isPublic && !isAdmin) {
      return edgeResponse(404);
    }

    const clientIp = normalizeClientIp(request.headers.get('cf-connecting-ip'));
    if (!clientIp) {
      return edgeResponse(403);
    }

    const pathInspection = inspectPathname(reqUrl.pathname);
    if (!pathInspection) {
      return edgeResponse(400);
    }

    if (pathInspection.decodedLowerCollapsed.startsWith('/api/maintenance'))
      return edgeResponse(404);
    if (isAdmin && !request.headers.get('cf-access-jwt-assertion')?.trim())
      return edgeResponse(403);
    if (
      isAdmin &&
      !/^\/(?:admin\/?|api\/admin\/?|_astro\/[\w.-]+|brand\/[\w.-]+|favicon\.svg|robots\.txt)?$/.test(
        reqUrl.pathname,
      )
    )
      return edgeResponse(404);
    if (isPublic) {
      if (
        isAdminReservedPath(pathInspection.decodedLowerCollapsed) ||
        isAdminReservedPath(pathInspection.rawLowerCollapsed)
      ) {
        return edgeResponse(404);
      }
      if (isAlias || reqUrl.protocol === 'http:') {
        // Never replay request bodies or administrative operations across hosts.
        if (/^\/api(?:\/|$)/.test(pathInspection.decodedLowerCollapsed)) return edgeResponse(404);
        if (request.method !== 'GET' && request.method !== 'HEAD')
          return edgeResponse(405, '', { Allow: 'GET, HEAD' });
        const canonical = new URL('https://' + publicHost);
        canonical.pathname = reqUrl.pathname;
        canonical.search = reqUrl.search;
        return edgeResponse(308, '', { Location: canonical.href });
      }
    }

    let upstreamPath = reqUrl.pathname;
    if (isAdmin) {
      if (pathInspection.decodedLowerCollapsed === '/robots.txt') {
        return edgeResponse(200, 'User-agent: *\nDisallow: /\n', {
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
          'X-Frame-Options': 'DENY',
        });
      }

      if (reqUrl.pathname === '/' || reqUrl.pathname === '/admin') {
        upstreamPath = '/admin/';
      } else if (reqUrl.pathname === '/api/admin/') {
        upstreamPath = '/api/admin';
      }
    }

    const upstreamUrl = new URL(originBase.origin);
    upstreamUrl.pathname = upstreamPath;
    upstreamUrl.search = reqUrl.search;

    const method = request.method.toUpperCase();
    const upstreamHeaders = buildSanitizedOriginHeaders(
      request.headers,
      isAdmin,
      upstreamPath,
      originSecret,
      urlHost,
      clientIp,
    );

    const hasBody = method !== 'GET' && method !== 'HEAD';
    const noCacheFetch =
      isAdmin || upstreamPath.startsWith('/api/') || upstreamPath.startsWith('/images/projects/');

    /** @type {RequestInit & { cf?: Record<string, unknown> }} */
    const fetchInit = {
      method,
      headers: upstreamHeaders,
      body: hasBody ? request.body : undefined,
      ...(hasBody && { duplex: 'half' }),
      redirect: 'manual',
      cf: noCacheFetch ? { cacheTtl: 0, cacheEverything: false } : { cacheEverything: false },
    };

    let upstreamRes;
    if (!env.CLOUD_RUN) return edgeResponse(503);
    try {
      upstreamRes = await env.CLOUD_RUN.fetch(upstreamUrl.toString(), fetchInit);
    } catch {
      return edgeResponse(502);
    }

    const resHeaders = new Headers(upstreamRes.headers);

    // Prevent leaking the internal Cloud Run origin URL in upstream Location headers
    const location = resHeaders.get('location');
    if (location && location.startsWith(originBase.origin)) {
      resHeaders.set('location', `https://${urlHost}${location.slice(originBase.origin.length)}`);
    }

    resHeaders.set('X-Content-Type-Options', 'nosniff');

    if (isAdmin) {
      resHeaders.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      resHeaders.set('Pragma', 'no-cache');
      resHeaders.set('Expires', '0');
      resHeaders.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
      resHeaders.set('X-Frame-Options', 'DENY');
      resHeaders.set('Referrer-Policy', 'no-referrer');
      if (!upstreamPath.startsWith('/_astro/')) {
        resHeaders.delete('etag');
        resHeaders.delete('last-modified');
      }
    } else {
      const contentType = (resHeaders.get('content-type') ?? '').toLowerCase();
      const isApi = upstreamPath.startsWith('/api/');
      const isMutableDoc =
        contentType.includes('text/html') || pathInspection.decodedLowerCollapsed.endsWith('.xml');

      if (isApi) {
        resHeaders.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        resHeaders.set('Pragma', 'no-cache');
      } else if (isMutableDoc && !resHeaders.has('cache-control')) {
        resHeaders.set('Cache-Control', 'private, no-cache, must-revalidate');
      }
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: resHeaders,
    });
  },
};
