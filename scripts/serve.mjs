import { loadNotices } from '../src/lib/legal.ts';
// The only production entry point. Authenticate the Worker before static files
// or Astro can see a request, and discard transport headers supplied upstream.
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import sirv from 'sirv';
import { handler } from '../dist/server/entry.mjs';

const env = process.env;
const preview = env.PORTFOLIO_PREVIEW === '1' && !env.K_SERVICE;
const previewHost =
  preview && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(env.PREVIEW_HOST || '')
    ? env.PREVIEW_HOST.toLowerCase()
    : '';
const port = Number(env.PORT || 8080);
const address = preview ? '127.0.0.1' : env.HOST || '0.0.0.0';
const hosts = [env.PUBLIC_HOST, env.ADMIN_HOST];
if (!preview) {
  loadNotices(env);
  // Secret files can end with a newline. Normalize before comparing or using
  // the values in both the HTTP entry point and the application.
  for (const key of [
    'ORIGIN_VERIFY_SECRET',
    'ORIGIN_VERIFY_SECRET_PREVIOUS',
    'MAINTENANCE_SECRET',
    'ADMIN_PASSWORD_HASH',
  ]) {
    if (env[key]) env[key] = env[key].trim();
  }
  for (const key of [
    'PUBLIC_HOST',
    'ADMIN_HOST',
    'CF_ACCESS_ISSUER',
    'CF_ACCESS_AUD',
    'ADMIN_EMAIL',
    'ADMIN_PASSWORD_HASH',
    'GOOGLE_CLOUD_PROJECT',
    'PRIVACY_VERIFIED_ON',
  ]) {
    if (!env[key]) throw new Error('Missing production setting ' + key);
  }
  if (
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com\/?$/.test(env.CF_ACCESS_ISSUER) ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(env.ADMIN_EMAIL) ||
    !/^\$argon2id\$v=19\$m=\d+,t=\d+,p=\d+\$[a-zA-Z0-9+/]+\$[a-zA-Z0-9+/]+$/.test(
      env.ADMIN_PASSWORD_HASH,
    ) ||
    env.CF_ACCESS_AUD.length < 16 ||
    env.ORIGIN_VERIFY_SECRET === env.MAINTENANCE_SECRET ||
    hosts[0] === hosts[1] ||
    hosts.some((h) => !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(h)) ||
    env.PORTFOLIO_STORE !== 'firestore' ||
    env.FIRESTORE_EMULATOR_HOST ||
    env.ADMIN_LOCAL === '1' ||
    !env.ORIGIN_VERIFY_SECRET ||
    env.ORIGIN_VERIFY_SECRET.length < 32 ||
    !env.MAINTENANCE_SECRET ||
    env.MAINTENANCE_SECRET.length < 32
  )
    throw new Error('Invalid production configuration');
}
const assets = sirv('dist/client', {
  etag: true,
  setHeaders(res, path) {
    res.setHeader(
      'Cache-Control',
      path.startsWith('/_astro/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache, must-revalidate',
    );
  },
});
function validSecret(value) {
  if (typeof value !== 'string') return false;
  const raw = Buffer.from(value);
  return [env.ORIGIN_VERIFY_SECRET, env.ORIGIN_VERIFY_SECRET_PREVIOUS].some((secret) => {
    if (!secret || secret.length < 32) return false;
    const match = Buffer.from(secret);
    return match.length === raw.length && timingSafeEqual(raw, match);
  });
}
createServer({ maxHeaderSize: 32768, requestTimeout: 15000 }, (req, res) => {
  const headers = req.headers;
  const host = preview ? headers.host?.toLowerCase() : headers['x-kadvora-trusted-host'];
  const allowedPreviewHosts = [
    '127.0.0.1:' + port,
    'localhost:' + port,
    ...(previewHost ? [previewHost] : []),
  ];
  if (
    preview
      ? !allowedPreviewHosts.includes(host)
      : !validSecret(headers['x-kadvora-origin-secret']) ||
        !hosts.includes(host) ||
        !isIP(headers['x-kadvora-client-ip'] || '')
  ) {
    res.writeHead(403).end();
    return;
  }
  for (const key of Object.keys(headers))
    if (key === 'forwarded' || key.startsWith('x-forwarded-')) delete headers[key];
  headers.host = host;
  if (!preview) headers['x-forwarded-proto'] = 'https';
  if (!req.url.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
    res.writeHead(400).end();
    return;
  }
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  const admin = /^\/(?:api\/)?admin(?:\/|$)/i.test(path);
  if (
    host === env.ADMIN_HOST &&
    !/^\/(?:admin\/?|api\/admin\/?|_astro\/[\w.-]+|brand\/[\w.-]+|favicon\.svg)$/.test(path)
  ) {
    res.writeHead(404).end();
    return;
  }
  if ((admin && (preview || host !== env.ADMIN_HOST)) || path.startsWith('/_image')) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; form-action 'self'",
  );
  if (!preview) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  const render = () =>
    handler(req, res, () => res.writeHead(404, { 'Cache-Control': 'no-store' }).end());
  if (req.method === 'GET' || req.method === 'HEAD') assets(req, res, render);
  else render();
}).listen(port, address, () => console.log('Portfolio server ready on port ' + port));
