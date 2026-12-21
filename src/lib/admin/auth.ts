import { existsSync, readFileSync } from 'node:fs';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { verify as argon2Verify } from 'argon2';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { KV } from './kv';

export const ORIGIN_SECRET_HEADER = 'x-kadvora-origin-secret';
export const TRUSTED_HOST_HEADER = 'x-kadvora-trusted-host';
export const TRUSTED_IP_HEADER = 'x-kadvora-client-ip';
export const CF_ACCESS_JWT_HEADER = 'cf-access-jwt-assertion';

export const PROD_SESSION_COOKIE = '__Host-kadvora_admin';
export const LOCAL_SESSION_COOKIE = 'kadvora_admin';

export const SESSION_IDLE_MS = 20 * 60 * 1000; // 20 minutes inactivity
export const SESSION_ABSOLUTE_MS = 8 * 60 * 60 * 1000; // 8 hours absolute
const SESSION_MAX_AGE_SEC = Math.floor(SESSION_ABSOLUTE_MS / 1000);

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_PASSWORD_CHARS = 256;
const MAX_JWT_CHARS = 8192;
const MIN_ORIGIN_SECRET_CHARS = 32;

const LOCAL_ADMIN_PORT = process.env.ADMIN_LOCAL_PORT || '4322';
const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const ACTION_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const ARGON2ID_PHC_RE = /^\$argon2id\$v=19\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+=*\$[A-Za-z0-9+/]+=*$/;
const DNS_HOSTNAME_RE =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

const FORBIDDEN_LOCAL_PROXY_HEADERS = [
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'cf-connecting-ip',
  'true-client-ip',
  'x-real-ip',
  'x-client-ip',
  'via',
  ORIGIN_SECRET_HEADER,
  TRUSTED_HOST_HEADER,
  TRUSTED_IP_HEADER,
] as const;

const MFA_AMR_METHODS = new Set([
  'mfa',
  'hwk',
  'swk',
  'otp',
  'fido',
  'webauthn',
  'pop',
  'sms',
  'tel',
]);

interface SessionRecord {
  actor: string;
  host: string;
  verifierFp: string;
  createdAt: number;
  lastActiveAt: number;
  idleExpiresAt: number;
  absoluteExpiresAt: number;
}

interface RateLimitRecord {
  failures: number;
  lockedUntil: number;
  expiresAt: number;
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function isNonProductionBuild(): boolean {
  if (typeof import.meta.env !== 'undefined') {
    if (import.meta.env.PROD) {
      return false;
    }
    return Boolean(import.meta.env.DEV) || process.env.NODE_ENV === 'test';
  }
  return process.env.NODE_ENV === 'test';
}

export function isLocalModeEnabled(): boolean {
  return (
    isNonProductionBuild() &&
    (process.env.ADMIN_LOCAL === '1' ||
      (import.meta.env.MODE === 'development' &&
        process.env.ADMIN_LOCAL === undefined &&
        existsSync('.chat-data/admin.hash')))
  );
}

function sha256Buffer(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function sha256Hex(value: string): string {
  return sha256Buffer(value).toString('hex');
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length === 0 || b.length === 0) {
    return false;
  }
  const bufA = sha256Buffer(a);
  const bufB = sha256Buffer(b);
  return a.length === b.length && timingSafeEqual(bufA, bufB);
}

function isPlaceholderValue(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    lower.includes('replace_me') ||
    lower.includes('replace-me') ||
    lower === 'change-me' ||
    lower === 'changeme'
  );
}

function isLoopbackHostnameOnly(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    hostname.startsWith('127.') ||
    hostname === '[::1]' ||
    hostname === '::1'
  );
}

function parseLoopbackHost(rawHost: string): { host: string; ip: string } | null {
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed || trimmed.includes(',') || /\s/.test(trimmed)) {
    return null;
  }

  let hostname: string;
  let portPart = '';

  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) {
      return null;
    }
    hostname = trimmed.slice(0, closeIdx + 1);
    const rest = trimmed.slice(closeIdx + 1);
    if (rest.length > 0) {
      if (!rest.startsWith(':')) {
        return null;
      }
      portPart = rest.slice(1);
    }
  } else {
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) {
      hostname = trimmed;
    } else {
      if (trimmed.indexOf(':', colonIdx + 1) !== -1) {
        return null;
      }
      hostname = trimmed.slice(0, colonIdx);
      portPart = trimmed.slice(colonIdx + 1);
    }
  }

  if (portPart !== '') {
    if (!/^[1-9]\d{0,4}$/.test(portPart)) {
      return null;
    }
    const portNum = Number(portPart);
    if (portNum < 1 || portNum > 65535) {
      return null;
    }
  }

  if (hostname === '[::1]') {
    return {
      host: portPart ? `[::1]:${portPart}` : '[::1]',
      ip: '::1',
    };
  }

  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return {
      host: portPart ? `${hostname}:${portPart}` : hostname,
      ip: '127.0.0.1',
    };
  }

  return null;
}

function stripDefaultPort(host: string, protocol: string): string {
  if (protocol === 'http:' && host.endsWith(':80')) {
    return host.slice(0, -3);
  }
  if (protocol === 'https:' && host.endsWith(':443')) {
    return host.slice(0, -4);
  }
  return host;
}

function normalizeProdHost(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  let candidate = raw.trim().toLowerCase();
  if (!candidate || isPlaceholderValue(candidate)) {
    return null;
  }
  if (candidate.endsWith(':443')) {
    candidate = candidate.slice(0, -4);
  }
  if (!DNS_HOSTNAME_RE.test(candidate) || isLoopbackHostnameOnly(candidate)) {
    return null;
  }
  return candidate;
}

function normalizeValidatedIp(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 45 || trimmed.includes('%') || /\s/.test(trimmed)) {
    return null;
  }
  const version = isIP(trimmed);
  if (version === 4) {
    return trimmed;
  }
  if (version === 6) {
    return trimmed.toLowerCase();
  }
  return null;
}

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const normalized = raw.normalize('NFKC').trim().toLowerCase();
  if (
    normalized.length < 3 ||
    normalized.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

function normalizeAccessIssuer(raw: string | undefined): string | null {
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    parsed.protocol !== 'https:' ||
    parsed.port !== '' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    (parsed.pathname !== '/' && parsed.pathname !== '') ||
    !hostname.endsWith('.cloudflareaccess.com') ||
    hostname.length <= '.cloudflareaccess.com'.length ||
    isPlaceholderValue(hostname)
  ) {
    return null;
  }
  return parsed.origin;
}

function getJwksForIssuer(issuer: string): ReturnType<typeof createRemoteJWKSet> {
  let jwks = jwksCache.get(issuer);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`), {
      timeoutDuration: 5000,
      cooldownDuration: 30_000,
      cacheMaxAge: 10 * 60 * 1000,
    });
    jwksCache.set(issuer, jwks);
  }
  return jwks;
}

function verifyOriginSecret(provided: string | null): boolean {
  if (typeof provided !== 'string' || provided.length < MIN_ORIGIN_SECRET_CHARS) {
    return false;
  }
  const primary = process.env.ORIGIN_VERIFY_SECRET?.trim() ?? '';
  if (primary.length < MIN_ORIGIN_SECRET_CHARS || isPlaceholderValue(primary)) {
    return false;
  }
  const matchesPrimary = constantTimeEquals(provided, primary);

  const previous = process.env.ORIGIN_VERIFY_SECRET_PREVIOUS?.trim() ?? '';
  const matchesPrevious =
    previous.length >= MIN_ORIGIN_SECRET_CHARS &&
    !isPlaceholderValue(previous) &&
    constantTimeEquals(provided, previous);

  return matchesPrimary || matchesPrevious;
}

/**
 * Verifies the trusted upstream origin and returns the validated original Host and client IP.
 * - Production: requires valid Worker shared secret (`x-kadvora-origin-secret`),
 *   trusted host matching `PUBLIC_HOST` or `ADMIN_HOST`, and valid normalized client IP.
 * - Local mode: only enabled when `ADMIN_LOCAL=1`, non-production build (`import.meta.env.DEV` or test),
 *   direct loopback host, and zero forwarded/proxy headers.
 */
export function trustedOrigin(request: Request): { host: string; ip: string } | null {
  if (isLocalModeEnabled()) {
    for (const header of FORBIDDEN_LOCAL_PROXY_HEADERS) {
      if (request.headers.has(header)) {
        return null;
      }
    }

    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }

    const urlHost = stripDefaultPort(url.host.trim().toLowerCase(), url.protocol);
    const rawHostHeader = request.headers.get('host');
    if (rawHostHeader !== null) {
      const headerHost = stripDefaultPort(rawHostHeader.trim().toLowerCase(), url.protocol);
      if (headerHost !== urlHost) {
        return null;
      }
    }

    return parseLoopbackHost(urlHost);
  }

  if (!verifyOriginSecret(request.headers.get(ORIGIN_SECRET_HEADER))) {
    return null;
  }

  const publicHost = normalizeProdHost(process.env.PUBLIC_HOST);
  const adminHost = normalizeProdHost(process.env.ADMIN_HOST);
  if (!publicHost || !adminHost || publicHost === adminHost) {
    return null;
  }

  const incomingHost = normalizeProdHost(request.headers.get(TRUSTED_HOST_HEADER));
  if (!incomingHost || (incomingHost !== publicHost && incomingHost !== adminHost)) {
    return null;
  }

  const clientIp = normalizeValidatedIp(request.headers.get(TRUSTED_IP_HEADER));
  if (!clientIp) {
    return null;
  }

  return { host: incomingHost, ip: clientIp };
}

/**
 * Checks whether a validated host corresponds to the private administration host.
 * - Production: compares against `ADMIN_HOST` (requiring `PUBLIC_HOST` configured and distinct).
 * - Local mode (`ADMIN_LOCAL=1` in dev/test): matches loopback strictly on port `4322`.
 */
export function isAdminHost(host: string): boolean {
  if (typeof host !== 'string' || host.trim().length === 0) {
    return false;
  }

  if (isLocalModeEnabled()) {
    const parsed = parseLoopbackHost(host);
    if (!parsed) {
      return false;
    }
    return (
      parsed.host === `localhost:${LOCAL_ADMIN_PORT}` ||
      parsed.host === `127.0.0.1:${LOCAL_ADMIN_PORT}` ||
      parsed.host === `[::1]:${LOCAL_ADMIN_PORT}`
    );
  }

  const publicHost = normalizeProdHost(process.env.PUBLIC_HOST);
  const adminHost = normalizeProdHost(process.env.ADMIN_HOST);
  const candidate = normalizeProdHost(host);
  if (!publicHost || !adminHost || !candidate || publicHost === adminHost) {
    return false;
  }

  return candidate === adminHost;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    Vary: 'Cookie, Origin',
  });
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function resolveCookieConfig(
  request: Request,
  localMode: boolean,
): {
  name: string;
  secure: boolean;
} {
  if (!localMode) {
    return { name: PROD_SESSION_COOKIE, secure: true };
  }
  let isHttps = false;
  try {
    isHttps = new URL(request.url).protocol === 'https:';
  } catch {
    isHttps = false;
  }
  return { name: LOCAL_SESSION_COOKIE, secure: isHttps };
}

function serializeSessionCookie(token: string, cookieName: string, secure: boolean): string {
  const parts = [
    `${cookieName}=${token}`,
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function serializeClearCookie(cookieName: string, secure: boolean): string {
  const parts = [
    `${cookieName}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function extractCookieToken(
  request: Request,
  cookieName: string,
): {
  present: boolean;
  token: string | null;
} {
  const header = request.headers.get('cookie');
  if (!header) {
    return { present: false, token: null };
  }

  const matches: string[] = [];
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) {
      continue;
    }
    const name = part.slice(0, eqIdx).trim();
    if (name === cookieName) {
      matches.push(part.slice(eqIdx + 1).trim());
    }
  }

  if (matches.length === 0) {
    return { present: false, token: null };
  }
  // Reject ambiguous duplicate cookies (cookie-shadowing defense)
  if (matches.length > 1) {
    return { present: true, token: null };
  }
  const candidate = matches[0];
  if (!candidate || !SESSION_TOKEN_RE.test(candidate)) {
    return { present: true, token: null };
  }
  return { present: true, token: candidate };
}

export function validateCsrfAndPostHeaders(
  request: Request,
  trustedHost: string,
  localMode: boolean,
): Response | null {
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^application\/json\b/i.test(contentType.trim())) {
    return jsonResponse({ error: 'Unsupported content type' }, 415);
  }

  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite !== null && secFetchSite.trim().toLowerCase() !== 'same-origin') {
    return jsonResponse({ error: 'Forbidden' }, 403);
  }

  let expectedOrigin: string;
  if (!localMode) {
    expectedOrigin = `https://${trustedHost}`;
  } else {
    let protocol = 'http:';
    try {
      protocol = new URL(request.url).protocol;
    } catch {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    expectedOrigin = `${protocol}//${trustedHost}`;
  }

  const originHeader = request.headers.get('origin');
  if (originHeader !== null) {
    const trimmed = originHeader.trim();
    if (!trimmed || trimmed.toLowerCase() === 'null') {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    let parsedOrigin: string;
    try {
      parsedOrigin = new URL(trimmed).origin.toLowerCase();
    } catch {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (parsedOrigin !== expectedOrigin.toLowerCase()) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    return null;
  }

  const refererHeader = request.headers.get('referer');
  if (refererHeader !== null) {
    let parsedRefererOrigin: string;
    try {
      parsedRefererOrigin = new URL(refererHeader.trim()).origin.toLowerCase();
    } catch {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }
    if (parsedRefererOrigin === expectedOrigin.toLowerCase()) {
      return null;
    }
  }

  return jsonResponse({ error: 'Forbidden' }, 403);
}

export async function verifyCloudflareAccessIdentity(
  request: Request,
): Promise<{ ok: true; actor: string } | { ok: false; status: 403 | 503 }> {
  const issuer = normalizeAccessIssuer(process.env.CF_ACCESS_ISSUER);
  const audience = process.env.CF_ACCESS_AUD?.trim() ?? '';
  const allowedEmail = normalizeEmail(process.env.ADMIN_EMAIL);

  if (
    !issuer ||
    audience.length < 16 ||
    isPlaceholderValue(audience) ||
    !allowedEmail ||
    isPlaceholderValue(allowedEmail)
  ) {
    return { ok: false, status: 503 };
  }

  const rawToken = request.headers.get(CF_ACCESS_JWT_HEADER)?.trim() ?? '';
  if (!rawToken || rawToken.length > MAX_JWT_CHARS) {
    return { ok: false, status: 403 };
  }

  try {
    const jwks = getJwksForIssuer(issuer);
    const { payload } = await jwtVerify(rawToken, jwks, {
      issuer,
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'sub', 'type', 'email'],
      clockTolerance: 5,
    });

    if (typeof payload.exp !== 'number') {
      return { ok: false, status: 403 };
    }

    // Reject machine/service tokens; Cloudflare Access user tokens carry type 'app'
    if (payload.type !== 'app' || typeof payload.sub !== 'string' || !payload.sub) {
      return { ok: false, status: 403 };
    }

    // MFA is enforced in the Cloudflare Access policy; if the token explicitly carries
    // an `amr` claim (RFC 8176), reject password-only assertions lacking a second factor.
    const requireAmrClaim = process.env.CF_ACCESS_REQUIRE_MFA_CLAIM === '1';
    if (Array.isArray(payload.amr)) {
      const methods = payload.amr
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.toLowerCase());
      const hasMfa = methods.some((m) => MFA_AMR_METHODS.has(m));
      if (!hasMfa && (requireAmrClaim || methods.includes('pwd'))) {
        return { ok: false, status: 403 };
      }
    } else if (requireAmrClaim) {
      return { ok: false, status: 403 };
    }

    const tokenEmail = normalizeEmail(payload.email);
    if (!tokenEmail || !constantTimeEquals(tokenEmail, allowedEmail)) {
      return { ok: false, status: 403 };
    }

    return { ok: true, actor: allowedEmail };
  } catch {
    return { ok: false, status: 403 };
  }
}

function computeBackoffMs(failures: number): number {
  if (failures < 3) return 0;
  if (failures === 3) return 5_000;
  if (failures === 4) return 15_000;
  if (failures === 5) return 60_000;
  if (failures === 6) return 5 * 60_000;
  return 15 * 60_000;
}

function rateLimitKey(kind: 'ip' | 'actor', value: string): string {
  const digest = createHmac('sha256', process.env.ORIGIN_VERIFY_SECRET || 'loopback-only')
    .update(value)
    .digest('hex');
  return `admin:auth:rl:${kind}:${digest}`;
}

function sessionStorageKey(token: string): string {
  return `admin:session:${sha256Hex(token)}`;
}

async function checkLoginLockout(
  kv: KV,
  ipKey: string,
  actorKey: string,
  now: number,
): Promise<number> {
  const [ipRecord, actorRecord] = await Promise.all([
    kv.get<RateLimitRecord>(ipKey),
    kv.get<RateLimitRecord>(actorKey),
  ]);
  const ipLock = ipRecord && ipRecord.expiresAt > now ? ipRecord.lockedUntil : 0;
  const actorLock = actorRecord && actorRecord.expiresAt > now ? actorRecord.lockedUntil : 0;
  return Math.max(ipLock, actorLock);
}

class LoginLocked extends Error {}
async function recordLoginFailure(kv: KV, key: string, now: number): Promise<RateLimitRecord> {
  const expiresAt = now + RATE_LIMIT_WINDOW_MS;
  return kv.update<RateLimitRecord>(
    key,
    (old) => {
      if (old && old.lockedUntil > now) throw new LoginLocked();
      const activeFailures = old && old.expiresAt > now ? old.failures : 0;
      const failures = activeFailures + 1;
      const backoff = computeBackoffMs(failures);
      return {
        failures,
        lockedUntil: backoff > 0 ? now + backoff : 0,
        expiresAt,
      };
    },
    expiresAt,
  );
}

async function loadAndRefreshSession(
  kv: KV,
  token: string,
  expectedActor: string,
  expectedHost: string,
  expectedVerifierFp: string,
  now: number,
): Promise<SessionRecord | null> {
  const key = sessionStorageKey(token);
  class Ended extends Error {}
  try {
    // Refresh in a single transaction. A concurrent logout must not revive the token.
    return await kv.update<SessionRecord>(
      key,
      (record) => {
        if (
          !record ||
          now >= record.idleExpiresAt ||
          now >= record.absoluteExpiresAt ||
          !constantTimeEquals(record.actor, expectedActor) ||
          record.host !== expectedHost ||
          !constantTimeEquals(record.verifierFp, expectedVerifierFp)
        )
          throw new Ended();
        return {
          ...record,
          lastActiveAt: now,
          idleExpiresAt: Math.min(now + SESSION_IDLE_MS, record.absoluteExpiresAt),
        };
      },
      (record) => record.idleExpiresAt,
    );
  } catch (error) {
    if (error instanceof Ended) return null;
    throw error;
  }
}

/**
 * Authenticates and authorizes `/api/admin` requests.
 * - Returns a `Response` directly for `login`, `logout`, unauthenticated `GET` (`{ authenticated: false }`),
 *   rate-limited requests, CSRF rejections, or unauthorized origins/identities.
 * - Returns `{ actor }` when the request is fully authorized to execute `action`.
 */
export async function authorize(
  request: Request,
  action: string,
  password: unknown,
  kv: KV,
): Promise<{ actor: string } | Response> {
  const localMode = isLocalModeEnabled();
  const origin = trustedOrigin(request);
  if (!origin || !isAdminHost(origin.host)) {
    return jsonResponse({ error: 'Forbidden' }, 403);
  }

  const method = request.method.toUpperCase();
  if (action === 'get') {
    if (method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405, { Allow: 'GET, POST' });
    }
  } else {
    if (method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405, { Allow: 'GET, POST' });
    }
    if (typeof action !== 'string' || !ACTION_RE.test(action)) {
      return jsonResponse({ error: 'Invalid action' }, 400);
    }
    const csrfRejection = validateCsrfAndPostHeaders(request, origin.host, localMode);
    if (csrfRejection) {
      return csrfRejection;
    }
  }

  const passwordHash =
    localMode && import.meta.env.MODE === 'development' && !process.env.ADMIN_PASSWORD_HASH
      ? readFileSync('.chat-data/admin.hash', 'utf8').trim()
      : (process.env.ADMIN_PASSWORD_HASH?.trim() ?? '');
  if (!ARGON2ID_PHC_RE.test(passwordHash)) {
    return jsonResponse({ error: 'Service unavailable' }, 503);
  }

  let actor: string;
  if (!localMode) {
    const accessResult = await verifyCloudflareAccessIdentity(request);
    if (!accessResult.ok) {
      return jsonResponse(
        { error: accessResult.status === 503 ? 'Service unavailable' : 'Forbidden' },
        accessResult.status,
      );
    }
    actor = accessResult.actor;
  } else {
    actor = normalizeEmail(process.env.ADMIN_EMAIL) ?? 'local@localhost';
  }

  const verifierFp = sha256Hex(passwordHash).slice(0, 32);
  const cookieCfg = resolveCookieConfig(request, localMode);
  const cookieInfo = extractCookieToken(request, cookieCfg.name);
  const now = Date.now();

  if (action === 'login') {
    const ipRlKey = rateLimitKey('ip', origin.ip);
    const actorRlKey = rateLimitKey('actor', actor);
    const lockedUntil = await checkLoginLockout(kv, ipRlKey, actorRlKey, now);
    if (lockedUntil > now) {
      const retryAfterSec = Math.max(1, Math.ceil((lockedUntil - now) / 1000));
      return jsonResponse(
        { error: 'Demasiados intentos. Espera antes de volver a intentarlo.' },
        429,
        { 'Retry-After': String(retryAfterSec) },
      );
    }

    const validInput =
      typeof password === 'string' && password.length >= 1 && password.length <= MAX_PASSWORD_CHARS;
    const candidate = validInput ? password : '\0';

    // Reserve an attempt before the expensive verification, including simultaneous logins.
    try {
      await Promise.all([
        recordLoginFailure(kv, ipRlKey, now),
        recordLoginFailure(kv, actorRlKey, now),
      ]);
    } catch (error) {
      if (error instanceof LoginLocked) return jsonResponse({ error: 'Demasiados intentos.' }, 429);
      throw error;
    }

    let passwordMatches = false;
    try {
      const verified = await argon2Verify(passwordHash, candidate);
      passwordMatches = validInput && verified;
    } catch {
      passwordMatches = false;
    }

    if (!passwordMatches) {
      const extraHeaders = cookieInfo.present
        ? { 'Set-Cookie': serializeClearCookie(cookieCfg.name, cookieCfg.secure) }
        : undefined;
      return jsonResponse({ error: 'Credencial incorrecta o sesión caducada.' }, 401, extraHeaders);
    }

    // Rotate any pre-existing session and clear failure counters
    const cleanupTasks: Promise<unknown>[] = [kv.delete(ipRlKey), kv.delete(actorRlKey)];
    if (cookieInfo.token) {
      cleanupTasks.push(kv.delete(sessionStorageKey(cookieInfo.token)));
    }
    await Promise.all(cleanupTasks);

    const newToken = randomBytes(32).toString('base64url');
    const idleExpiresAt = now + SESSION_IDLE_MS;
    const absoluteExpiresAt = now + SESSION_ABSOLUTE_MS;
    const session: SessionRecord = {
      actor,
      host: origin.host,
      verifierFp,
      createdAt: now,
      lastActiveAt: now,
      idleExpiresAt,
      absoluteExpiresAt,
    };
    await kv.set(sessionStorageKey(newToken), session, idleExpiresAt);

    return jsonResponse({ ok: true }, 200, {
      'Set-Cookie': serializeSessionCookie(newToken, cookieCfg.name, cookieCfg.secure),
    });
  }

  if (action === 'logout') {
    if (cookieInfo.token) {
      await kv.delete(sessionStorageKey(cookieInfo.token));
    }
    return jsonResponse({ ok: true }, 200, {
      'Set-Cookie': serializeClearCookie(cookieCfg.name, cookieCfg.secure),
    });
  }

  let validSession: SessionRecord | null = null;
  if (cookieInfo.token) {
    validSession = await loadAndRefreshSession(
      kv,
      cookieInfo.token,
      actor,
      origin.host,
      verifierFp,
      now,
    );
  }

  if (!validSession) {
    const clearHeaders = cookieInfo.present
      ? { 'Set-Cookie': serializeClearCookie(cookieCfg.name, cookieCfg.secure) }
      : undefined;
    if (action === 'get') {
      return jsonResponse({ authenticated: false }, 200, clearHeaders);
    }
    return jsonResponse({ error: 'Credencial incorrecta o sesión caducada.' }, 401, clearHeaders);
  }

  return { actor: validSession.actor };
}
