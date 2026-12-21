import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { argon2id, hash as argon2Hash } from 'argon2';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import {
  authorize,
  CF_ACCESS_JWT_HEADER,
  isAdminHost,
  LOCAL_SESSION_COOKIE,
  ORIGIN_SECRET_HEADER,
  PROD_SESSION_COOKIE,
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
  TRUSTED_HOST_HEADER,
  TRUSTED_IP_HEADER,
  trustedOrigin,
} from '@/lib/admin/auth';
import worker from '../infra/worker/src/index.js';

type AdminKV = Parameters<typeof authorize>[3];

class MemoryKV implements AdminKV {
  async prune() {
    return 0;
  }
  async list<T>(): Promise<Array<{ key: string; value: T }>> {
    return [];
  }
  private readonly store = new Map<string, { value: unknown; expiresAt?: number }>();

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.store.get(key);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAt !== undefined && entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return structuredClone(entry.value) as T;
  }

  async set<T>(key: string, value: T, expiresAt?: number): Promise<void> {
    this.store.set(key, { value: structuredClone(value), expiresAt });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async update<T>(
    key: string,
    fn: (old: T | undefined) => T,
    expiresAt?: number | ((value: T) => number | undefined),
  ): Promise<T> {
    const current = await this.get<T>(key);
    const next = fn(current);
    await this.set(key, next, typeof expiresAt === 'function' ? expiresAt(next) : expiresAt);
    return structuredClone(next);
  }

  dumpRawStrings(): string {
    return JSON.stringify([...this.store.entries()]);
  }
}

const TEST_PUBLIC_HOST = 'example.test';
const TEST_ADMIN_HOST = 'panel.example.test';
const TEST_ORIGIN_URL = 'https://demo.run.app';
const TEST_ORIGIN_SECRET = 'test-origin-secret-998877665544332211';
const TEST_PREVIOUS_SECRET = 'prev-origin-secret-112233445566778899';
const TEST_ISSUER = 'https://example-team.cloudflareaccess.com';
const TEST_AUD = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const TEST_ADMIN_EMAIL = 'owner@example.test';
const TEST_PASSWORD = 'correct-horse-battery-staple-long-passphrase';
const TEST_PASSWORD_ROTATED = 'rotated-passphrase-for-session-invalidation';
const TEST_KID = 'cf-access-key-1';

const ENV_KEYS = [
  'PUBLIC_HOST',
  'ADMIN_HOST',
  'ORIGIN_VERIFY_SECRET',
  'ORIGIN_VERIFY_SECRET_PREVIOUS',
  'CF_ACCESS_ISSUER',
  'CF_ACCESS_AUD',
  'ADMIN_EMAIL',
  'CF_ACCESS_REQUIRE_MFA_CLAIM',
  'ADMIN_PASSWORD_HASH',
  'ADMIN_LOCAL',
] as const;

let signingKey: CryptoKey;
let attackerKey: CryptoKey;
let publicJwk: JWK;
let passwordHash: string;
let rotatedPasswordHash: string;
let savedEnv: Record<string, string | undefined> = {};

async function signAccessJwt(overrides?: {
  key?: CryptoKey;
  issuer?: string;
  audience?: string;
  email?: string | null;
  expOffsetSec?: number;
  omitExp?: boolean;
  type?: string;
  amr?: string[];
}): Promise<string> {
  const payload: Record<string, unknown> = {
    type: overrides?.type ?? 'app',
  };
  if (overrides?.email !== null) {
    payload.email = overrides?.email ?? TEST_ADMIN_EMAIL;
  }
  if (overrides?.amr !== undefined) {
    payload.amr = overrides.amr;
  }

  let builder = new SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256', kid: TEST_KID })
    .setSubject('user-sub-123')
    .setIssuedAt()
    .setIssuer(overrides?.issuer ?? TEST_ISSUER)
    .setAudience(overrides?.audience ?? TEST_AUD);

  if (!overrides?.omitExp) {
    const nowSec = Math.floor(Date.now() / 1000);
    builder = builder.setExpirationTime(nowSec + (overrides?.expOffsetSec ?? 3600));
  }

  return builder.sign(overrides?.key ?? signingKey);
}

function parseSetCookieToken(setCookie: string | null, cookieName: string): string | null {
  if (!setCookie) {
    return null;
  }
  const prefix = `${cookieName}=`;
  const firstSegment = setCookie.split(';')[0]?.trim() ?? '';
  if (!firstSegment.startsWith(prefix)) {
    return null;
  }
  return firstSegment.slice(prefix.length) || null;
}

function buildProdAdminRequest(options: {
  method?: 'GET' | 'POST';
  jwt?: string | null;
  cookie?: string;
  origin?: string | null;
  contentType?: string | null;
  secFetchSite?: string;
  ip?: string;
  host?: string;
  secret?: string | null;
}): Request {
  const method = options.method ?? 'GET';
  const headers = new Headers();
  if (options.secret !== null) {
    headers.set(ORIGIN_SECRET_HEADER, options.secret ?? TEST_ORIGIN_SECRET);
  }
  headers.set(TRUSTED_HOST_HEADER, options.host ?? TEST_ADMIN_HOST);
  headers.set(TRUSTED_IP_HEADER, options.ip ?? '203.0.113.42');

  if (options.jwt !== null && options.jwt !== undefined) {
    headers.set(CF_ACCESS_JWT_HEADER, options.jwt);
  }
  if (options.cookie) {
    headers.set('Cookie', options.cookie);
  }
  if (method === 'POST') {
    if (options.contentType !== null) {
      headers.set('Content-Type', options.contentType ?? 'application/json');
    }
    if (options.origin !== null) {
      headers.set('Origin', options.origin ?? `https://${TEST_ADMIN_HOST}`);
    }
  }
  if (options.secFetchSite) {
    headers.set('Sec-Fetch-Site', options.secFetchSite);
  }

  // Simulate Cloud Run internal HTTP URL behind TLS proxy
  return new Request('http://demo.run.app/api/admin', {
    method,
    headers,
  });
}

beforeAll(async () => {
  const kp = await generateKeyPair('RS256');
  signingKey = kp.privateKey;
  publicJwk = await exportJWK(kp.publicKey);
  publicJwk.kid = TEST_KID;
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';

  const attackerKp = await generateKeyPair('RS256');
  attackerKey = attackerKp.privateKey;

  passwordHash = await argon2Hash(TEST_PASSWORD, {
    type: argon2id,
    memoryCost: 4096,
    timeCost: 2,
    parallelism: 1,
  });
  rotatedPasswordHash = await argon2Hash(TEST_PASSWORD_ROTATED, {
    type: argon2id,
    memoryCost: 4096,
    timeCost: 2,
    parallelism: 1,
  });
});

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }

  process.env.PUBLIC_HOST = TEST_PUBLIC_HOST;
  process.env.ADMIN_HOST = TEST_ADMIN_HOST;
  process.env.ORIGIN_VERIFY_SECRET = TEST_ORIGIN_SECRET;
  delete process.env.ORIGIN_VERIFY_SECRET_PREVIOUS;
  process.env.CF_ACCESS_ISSUER = TEST_ISSUER;
  process.env.CF_ACCESS_AUD = TEST_AUD;
  process.env.ADMIN_EMAIL = TEST_ADMIN_EMAIL;
  delete process.env.CF_ACCESS_REQUIRE_MFA_CLAIM;
  process.env.ADMIN_PASSWORD_HASH = passwordHash;
  delete process.env.ADMIN_LOCAL;

  const realFetch = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `${TEST_ISSUER}/cdn-cgi/access/certs`) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return realFetch(input, init);
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const key of ENV_KEYS) {
    const prev = savedEnv[key];
    if (prev === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = prev;
    }
  }
});

describe('trustedOrigin & isAdminHost', () => {
  it('verifies Worker secret, allowed hosts, IP format, and zero-downtime secret rotation in prod', () => {
    const validReq = buildProdAdminRequest({ ip: '2001:DB8::1' });
    expect(trustedOrigin(validReq)).toEqual({
      host: TEST_ADMIN_HOST,
      ip: '2001:db8::1',
    });
    expect(isAdminHost(TEST_ADMIN_HOST)).toBe(true);
    expect(isAdminHost(TEST_PUBLIC_HOST)).toBe(false);

    // Direct access without secret or wrong secret fails
    expect(trustedOrigin(buildProdAdminRequest({ secret: null }))).toBeNull();
    expect(trustedOrigin(buildProdAdminRequest({ secret: 'wrong-secret-0000000000' }))).toBeNull();

    // Unknown host or malformed IP fails
    expect(trustedOrigin(buildProdAdminRequest({ host: 'evil.example.com' }))).toBeNull();
    expect(trustedOrigin(buildProdAdminRequest({ ip: '999.999.1.1' }))).toBeNull();
    expect(trustedOrigin(buildProdAdminRequest({ ip: 'fe80::1%eth0' }))).toBeNull();

    // Secret rotation via ORIGIN_VERIFY_SECRET_PREVIOUS
    process.env.ORIGIN_VERIFY_SECRET_PREVIOUS = TEST_PREVIOUS_SECRET;
    expect(trustedOrigin(buildProdAdminRequest({ secret: TEST_PREVIOUS_SECRET }))).toEqual({
      host: TEST_ADMIN_HOST,
      ip: '203.0.113.42',
    });
  });

  it('enforces local loopback rules (ADMIN_LOCAL=1, port 4322, no forwarded headers, non-prod build)', () => {
    process.env.ADMIN_LOCAL = '1';

    const localAdminReq = new Request('http://localhost:4322/api/admin', {
      headers: { host: 'localhost:4322' },
    });
    expect(trustedOrigin(localAdminReq)).toEqual({
      host: 'localhost:4322',
      ip: '127.0.0.1',
    });
    expect(isAdminHost('localhost:4322')).toBe(true);
    expect(isAdminHost('127.0.0.1:4322')).toBe(true);
    expect(isAdminHost('[::1]:4322')).toBe(true);
    expect(isAdminHost('localhost:4321')).toBe(false);
    expect(isAdminHost('localhost')).toBe(false);

    // Reject forwarded headers in local mode
    const proxiedReq = new Request('http://localhost:4322/api/admin', {
      headers: { 'x-forwarded-for': '198.51.100.7' },
    });
    expect(trustedOrigin(proxiedReq)).toBeNull();

    // Reject non-loopback or mismatched Host header
    expect(trustedOrigin(new Request('http://example.test:4322/api/admin'))).toBeNull();
    expect(
      trustedOrigin(
        new Request('http://localhost:4322/api/admin', {
          headers: { host: 'evil.example:4322' },
        }),
      ),
    ).toBeNull();

    // Reject local mode in production build
    vi.stubEnv('PROD', true);
    vi.stubEnv('DEV', false);
    expect(trustedOrigin(localAdminReq)).toBeNull();
    expect(isAdminHost('localhost:4322')).toBe(false);
  });
});

describe('Cloudflare Access JWT verification', () => {
  it('rejects missing, forged, expired, wrong-aud/iss, non-app, non-MFA amr, and wrong-email JWTs', async () => {
    const kv = new MemoryKV();

    // Missing JWT
    const noJwt = await authorize(buildProdAdminRequest({ jwt: null }), 'get', undefined, kv);
    expect(noJwt).toBeInstanceOf(Response);
    expect((noJwt as Response).status).toBe(403);

    // Forged signature
    const forgedJwt = await signAccessJwt({ key: attackerKey });
    const resForged = await authorize(
      buildProdAdminRequest({ jwt: forgedJwt }),
      'get',
      undefined,
      kv,
    );
    expect((resForged as Response).status).toBe(403);

    // Wrong issuer & audience
    const wrongIss = await signAccessJwt({ issuer: 'https://other.cloudflareaccess.com' });
    expect(
      (
        (await authorize(
          buildProdAdminRequest({ jwt: wrongIss }),
          'get',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    const wrongAud = await signAccessJwt({ audience: '0'.repeat(64) });
    expect(
      (
        (await authorize(
          buildProdAdminRequest({ jwt: wrongAud }),
          'get',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    // Expired or missing exp
    const expiredJwt = await signAccessJwt({ expOffsetSec: -60 });
    expect(
      (
        (await authorize(
          buildProdAdminRequest({ jwt: expiredJwt }),
          'get',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    const noExpJwt = await signAccessJwt({ omitExp: true });
    expect(
      (
        (await authorize(
          buildProdAdminRequest({ jwt: noExpJwt }),
          'get',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    // Wrong email & service token
    const wrongEmailJwt = await signAccessJwt({ email: 'intruder@example.test' });
    expect(
      (
        (await authorize(
          buildProdAdminRequest({ jwt: wrongEmailJwt }),
          'get',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    const serviceTokenJwt = await signAccessJwt({ type: 'org' });
    expect(
      (
        (await authorize(
          buildProdAdminRequest({ jwt: serviceTokenJwt }),
          'get',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    // Single-factor password-only amr rejected
    const pwdOnlyJwt = await signAccessJwt({ amr: ['pwd'] });
    expect(
      (
        (await authorize(
          buildProdAdminRequest({ jwt: pwdOnlyJwt }),
          'get',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    // Valid Access JWT without app session returns 200 { authenticated: false } on GET
    const validJwt = await signAccessJwt({ amr: ['pwd', 'mfa'] });
    const unauthGet = await authorize(
      buildProdAdminRequest({ jwt: validJwt }),
      'get',
      undefined,
      kv,
    );
    expect(unauthGet).toBeInstanceOf(Response);
    expect((unauthGet as Response).status).toBe(200);
    expect(await (unauthGet as Response).json()).toEqual({ authenticated: false });
  });
});

describe('Argon2id login, rate limits, sessions (20m/8h), revocation & CSRF', () => {
  it('completes full login -> authorized actions -> sliding 20m / hard 8h expiry -> logout flow', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));

    const kv = new MemoryKV();
    const jwt = await signAccessJwt({ expOffsetSec: 12 * 3600 });

    // Action before login returns 401
    const preAuthSave = await authorize(
      buildProdAdminRequest({ method: 'POST', jwt }),
      'save',
      undefined,
      kv,
    );
    expect((preAuthSave as Response).status).toBe(401);

    // Login succeeds with Argon2id password
    const loginRes = await authorize(
      buildProdAdminRequest({ method: 'POST', jwt }),
      'login',
      TEST_PASSWORD,
      kv,
    );
    expect(loginRes).toBeInstanceOf(Response);
    const loginHttp = loginRes as Response;
    expect(loginHttp.status).toBe(200);
    expect(await loginHttp.json()).toEqual({ ok: true });

    const setCookie = loginHttp.headers.get('set-cookie');
    expect(setCookie).toContain(`${PROD_SESSION_COOKIE}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).not.toContain('Domain=');

    const token = parseSetCookieToken(setCookie, PROD_SESSION_COOKIE);
    expect(token).toBeTruthy();
    // Raw session token must never be stored in KV
    expect(kv.dumpRawStrings()).not.toContain(token!);

    const cookieHeader = `${PROD_SESSION_COOKIE}=${token}`;

    // Authorized GET and POST return { actor }
    const authedGet = await authorize(
      buildProdAdminRequest({ method: 'GET', jwt, cookie: cookieHeader }),
      'get',
      undefined,
      kv,
    );
    expect(authedGet).toEqual({ actor: TEST_ADMIN_EMAIL });

    // Advance 12 minutes (< 20m idle): activity slides idle window
    vi.advanceTimersByTime(12 * 60 * 1000);
    const authedSave = await authorize(
      buildProdAdminRequest({ method: 'POST', jwt, cookie: cookieHeader }),
      'save',
      undefined,
      kv,
    );
    expect(authedSave).toEqual({ actor: TEST_ADMIN_EMAIL });

    // Advance another 15 minutes (27m since login, 15m since last activity < 20m): still active
    vi.advanceTimersByTime(15 * 60 * 1000);
    expect(
      await authorize(
        buildProdAdminRequest({ method: 'GET', jwt, cookie: cookieHeader }),
        'get',
        undefined,
        kv,
      ),
    ).toEqual({ actor: TEST_ADMIN_EMAIL });

    // Advance 20m + 1ms without activity -> idle timeout expires session
    vi.advanceTimersByTime(SESSION_IDLE_MS + 1);
    const expiredGet = (await authorize(
      buildProdAdminRequest({ method: 'GET', jwt, cookie: cookieHeader }),
      'get',
      undefined,
      kv,
    )) as Response;
    expect(expiredGet.status).toBe(200);
    expect(await expiredGet.json()).toEqual({ authenticated: false });
    expect(expiredGet.headers.get('set-cookie')).toContain('Max-Age=0');

    // Re-login and verify hard 8-hour absolute cap despite activity every 10 minutes
    const relogin = (await authorize(
      buildProdAdminRequest({ method: 'POST', jwt }),
      'login',
      TEST_PASSWORD,
      kv,
    )) as Response;
    const token2 = parseSetCookieToken(relogin.headers.get('set-cookie'), PROD_SESSION_COOKIE)!;
    const cookie2 = `${PROD_SESSION_COOKIE}=${token2}`;

    const stepMs = 10 * 60 * 1000;
    const stepsBefore8h = Math.floor(SESSION_ABSOLUTE_MS / stepMs) - 1;
    for (let i = 0; i < stepsBefore8h; i += 1) {
      vi.advanceTimersByTime(stepMs);
      const res = await authorize(
        buildProdAdminRequest({ method: 'GET', jwt, cookie: cookie2 }),
        'get',
        undefined,
        kv,
      );
      expect(res).toEqual({ actor: TEST_ADMIN_EMAIL });
    }

    // Cross the 8-hour absolute threshold
    vi.advanceTimersByTime(stepMs + 1);
    const absExpired = (await authorize(
      buildProdAdminRequest({ method: 'POST', jwt, cookie: cookie2 }),
      'save',
      undefined,
      kv,
    )) as Response;
    expect(absExpired.status).toBe(401);
  });

  it('revokes session on logout and invalidates sessions when ADMIN_PASSWORD_HASH rotates', async () => {
    const kv = new MemoryKV();
    const jwt = await signAccessJwt();

    const loginRes = (await authorize(
      buildProdAdminRequest({ method: 'POST', jwt }),
      'login',
      TEST_PASSWORD,
      kv,
    )) as Response;
    const token = parseSetCookieToken(loginRes.headers.get('set-cookie'), PROD_SESSION_COOKIE)!;
    const cookie = `${PROD_SESSION_COOKIE}=${token}`;

    // Rotate password hash -> existing session is immediately invalidated
    process.env.ADMIN_PASSWORD_HASH = rotatedPasswordHash;
    const afterRotate = (await authorize(
      buildProdAdminRequest({ method: 'POST', jwt, cookie }),
      'save',
      undefined,
      kv,
    )) as Response;
    expect(afterRotate.status).toBe(401);

    // Login with rotated password, then logout revokes session
    const login2 = (await authorize(
      buildProdAdminRequest({ method: 'POST', jwt }),
      'login',
      TEST_PASSWORD_ROTATED,
      kv,
    )) as Response;
    const token2 = parseSetCookieToken(login2.headers.get('set-cookie'), PROD_SESSION_COOKIE)!;
    const cookie2 = `${PROD_SESSION_COOKIE}=${token2}`;

    const logoutRes = (await authorize(
      buildProdAdminRequest({ method: 'POST', jwt, cookie: cookie2 }),
      'logout',
      undefined,
      kv,
    )) as Response;
    expect(logoutRes.status).toBe(200);
    expect(await logoutRes.json()).toEqual({ ok: true });
    expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0');

    // Replay after logout must fail
    const replay = (await authorize(
      buildProdAdminRequest({ method: 'POST', jwt, cookie: cookie2 }),
      'save',
      undefined,
      kv,
    )) as Response;
    expect(replay.status).toBe(401);
  });

  it('enforces progressive login rate limiting in KV and requires password in local mode too', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T15:00:00Z'));

    process.env.ADMIN_LOCAL = '1';
    const kv = new MemoryKV();

    const makeLocalPost = () =>
      new Request('http://localhost:4322/api/admin', {
        method: 'POST',
        headers: {
          host: 'localhost:4322',
          origin: 'http://localhost:4322',
          'content-type': 'application/json',
        },
      });

    // 3 failed password attempts trigger progressive lockout
    for (let i = 0; i < 3; i += 1) {
      const fail = (await authorize(makeLocalPost(), 'login', 'wrong-password', kv)) as Response;
      expect(fail.status).toBe(401);
    }

    // Immediate 4th attempt is blocked with 429 even if password is right
    const throttled = (await authorize(makeLocalPost(), 'login', TEST_PASSWORD, kv)) as Response;
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);

    // Wait out 5s backoff -> correct password succeeds and sets local HttpOnly cookie
    vi.advanceTimersByTime(5_001);
    const localLogin = (await authorize(makeLocalPost(), 'login', TEST_PASSWORD, kv)) as Response;
    expect(localLogin.status).toBe(200);
    expect(localLogin.headers.get('set-cookie')).toContain(`${LOCAL_SESSION_COOKIE}=`);
    expect(localLogin.headers.get('set-cookie')).toContain('HttpOnly');
  });

  it('blocks CSRF attacks (cross-origin, public-host origin, Sec-Fetch-Site, form content-type, method mismatch)', async () => {
    const kv = new MemoryKV();
    const jwt = await signAccessJwt();

    const loginRes = (await authorize(
      buildProdAdminRequest({ method: 'POST', jwt }),
      'login',
      TEST_PASSWORD,
      kv,
    )) as Response;
    const token = parseSetCookieToken(loginRes.headers.get('set-cookie'), PROD_SESSION_COOKIE)!;
    const cookie = `${PROD_SESSION_COOKIE}=${token}`;

    // Cross-origin & sibling public-host Origin
    expect(
      (
        (await authorize(
          buildProdAdminRequest({ method: 'POST', jwt, cookie, origin: 'https://evil.example' }),
          'save',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    expect(
      (
        (await authorize(
          buildProdAdminRequest({
            method: 'POST',
            jwt,
            cookie,
            origin: `https://${TEST_PUBLIC_HOST}`,
          }),
          'save',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    // Missing Origin & Referer
    expect(
      (
        (await authorize(
          buildProdAdminRequest({ method: 'POST', jwt, cookie, origin: null }),
          'save',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    // Sec-Fetch-Site: cross-site or same-site
    expect(
      (
        (await authorize(
          buildProdAdminRequest({
            method: 'POST',
            jwt,
            cookie,
            secFetchSite: 'same-site',
          }),
          'save',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(403);

    // Form Content-Type
    expect(
      (
        (await authorize(
          buildProdAdminRequest({
            method: 'POST',
            jwt,
            cookie,
            contentType: 'application/x-www-form-urlencoded',
          }),
          'save',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(415);

    // Wrong HTTP methods
    expect(
      (
        (await authorize(
          buildProdAdminRequest({ method: 'POST', jwt, cookie }),
          'get',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(405);

    expect(
      (
        (await authorize(
          buildProdAdminRequest({ method: 'GET', jwt, cookie }),
          'save',
          undefined,
          kv,
        )) as Response
      ).status,
    ).toBe(405);
  });
});

describe('Cloudflare Worker edge proxy & end-to-end integration with auth.ts', () => {
  const workerEnv = {
    PUBLIC_HOST: TEST_PUBLIC_HOST,
    PUBLIC_ENABLED: '1',
    CLOUD_RUN: { fetch: (url: string, init?: RequestInit) => fetch(url, init) },
    ADMIN_HOST: TEST_ADMIN_HOST,
    ORIGIN_URL: TEST_ORIGIN_URL,
    ORIGIN_VERIFY_SECRET: TEST_ORIGIN_SECRET,
  };

  it('requires the private service binding and Access before forwarding, with public routing opt-in', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    const send = vi.fn(async (_url: string, _init: RequestInit) => new Response('ok'));
    const env = { ...workerEnv, PUBLIC_ENABLED: '0', CLOUD_RUN: { fetch: send } };
    const headers = { 'cf-connecting-ip': '192.0.2.1' };
    const admin = new Request(`https://${TEST_ADMIN_HOST}/`, {
      headers: {
        ...headers,
        [CF_ACCESS_JWT_HEADER]: 'assertion',
        authorization: 'omit',
        'x-serverless-authorization': 'omit',
        cookie: 'CF_Authorization=omit; __Host-kadvora_admin=app',
      },
    });
    for (const host of [TEST_PUBLIC_HOST, 'www.' + TEST_PUBLIC_HOST]) {
      expect((await worker.fetch(new Request('https://' + host, { headers }), env)).status).toBe(
        404,
      );
    }
    expect((await worker.fetch(new Request(admin.url, { headers }), env)).status).toBe(403);
    expect((await worker.fetch(admin, { ...env, CLOUD_RUN: undefined })).status).toBe(503);
    expect(send).not.toHaveBeenCalled();
    expect((await worker.fetch(admin, env)).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
    const [target, init] = send.mock.calls[0];
    expect(target).toBe(TEST_ORIGIN_URL + '/admin/');
    const outbound = new Headers(init.headers);
    expect(outbound.get(CF_ACCESS_JWT_HEADER)).toBe('assertion');
    expect(outbound.get('authorization')).toBeNull();
    expect(outbound.get('x-serverless-authorization')).toBeNull();
    expect(outbound.get('cookie')).toBe('__Host-kadvora_admin=app');
    const duplicates = new Request(admin, {
      headers: {
        ...headers,
        [CF_ACCESS_JWT_HEADER]: 'assertion',
        cookie: '__Host-kadvora_admin=one; __Host-kadvora_admin=two',
        'cf-access-client-secret': 'omit',
      },
    });
    await worker.fetch(duplicates, env);
    const duplicateHeaders = new Headers(send.mock.calls[1][1].headers);
    expect(duplicateHeaders.get('cookie')).toBe(
      '__Host-kadvora_admin=one; __Host-kadvora_admin=two',
    );
    expect(duplicateHeaders.has('cf-access-client-secret')).toBe(false);
    expect(network).not.toHaveBeenCalled();
  });

  it('blocks unknown hosts, non-HTTPS, and /admin + /api/admin variants on PUBLIC_HOST', async () => {
    const unknownHostRes = await worker.fetch(
      new Request('https://portfolio.workers.dev/', {
        headers: { 'cf-connecting-ip': '198.51.100.10' },
      }),
      workerEnv,
    );
    expect(unknownHostRes.status).toBe(404);

    const httpRes = await worker.fetch(
      new Request(`http://${TEST_ADMIN_HOST}/`, {
        headers: { 'cf-connecting-ip': '198.51.100.10' },
      }),
      workerEnv,
    );
    expect(httpRes.status).toBe(400);

    for (const blockedPath of ['/admin', '/admin/', '/api/admin', '/%61dmin', '//API//admin']) {
      const res = await worker.fetch(
        new Request(`https://${TEST_PUBLIC_HOST}${blockedPath}`, {
          headers: { 'cf-connecting-ip': '198.51.100.10' },
        }),
        workerEnv,
      );
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toContain('no-store');
    }
  });

  it('canonicalizes only public navigation at the edge, preserving the path and query', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    const headers = { 'cf-connecting-ip': '198.51.100.10' };
    const path = '/es/projects/locksonar/?from=catalog&ref=a%2Fb';
    for (const host of [
      'http://example.test',
      'http://www.example.test',
      'https://www.example.test',
    ]) {
      for (const method of ['GET', 'HEAD']) {
        const res = await worker.fetch(new Request(host + path, { method, headers }), workerEnv);
        expect(res.status).toBe(308);
        expect(res.headers.get('location')).toBe('https://example.test' + path);
      }
    }
    for (const path of ['/admin/', '/api/admin', '/api/maintenance', '/api/chat', '//admin']) {
      const res = await worker.fetch(
        new Request('https://www.example.test' + path, { headers }),
        workerEnv,
      );
      expect(res.status).toBe(404);
      expect(res.headers.get('location')).toBeNull();
    }
    const post = await worker.fetch(
      new Request('https://www.example.test/es/', { method: 'POST', headers }),
      workerEnv,
    );
    expect(post.status).toBe(405);
    expect(post.headers.get('location')).toBeNull();
    expect(network).not.toHaveBeenCalled();
  });

  it('strips forged internal headers, maps private root to /admin/ without redirect, and integrates with authorize()', async () => {
    const kv = new MemoryKV();
    const jwt = await signAccessJwt();
    let capturedOriginReq: Request | null = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

        if (url === `${TEST_ISSUER}/cdn-cgi/access/certs`) {
          return new Response(JSON.stringify({ keys: [publicJwk] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const forwardedReq = new Request(url, init);
        capturedOriginReq = forwardedReq;
        const parsedUrl = new URL(url);

        if (parsedUrl.pathname === '/admin/') {
          return new Response('<html>Admin Shell</html>', {
            status: 200,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              ETag: '"should-be-stripped"',
            },
          });
        }

        if (parsedUrl.pathname === '/api/admin') {
          const authResult = await authorize(forwardedReq, 'login', TEST_PASSWORD, kv);
          if (authResult instanceof Response) {
            return authResult;
          }
          return new Response(JSON.stringify({ ok: true, actor: authResult.actor }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        return new Response('Not Found', { status: 404 });
      }),
    );

    // 1. Private root `/` maps internally to `/admin/` without 3xx redirect and disables cache
    const rootRes = await worker.fetch(
      new Request(`https://${TEST_ADMIN_HOST}/`, {
        headers: {
          'cf-connecting-ip': '203.0.113.77',
          'x-forwarded-for': '1.2.3.4',
          [ORIGIN_SECRET_HEADER]: 'attacker-forged-secret',
          [TRUSTED_IP_HEADER]: '1.2.3.4',
          'cf-access-authenticated-user-email': 'forged@evil.example',
          [CF_ACCESS_JWT_HEADER]: jwt,
        },
      }),
      workerEnv,
    );
    expect(rootRes.status).toBe(200);
    expect(await rootRes.text()).toContain('Admin Shell');
    expect(rootRes.headers.get('cache-control')).toContain('no-store');
    expect(rootRes.headers.get('x-robots-tag')).toContain('noindex');
    expect(rootRes.headers.get('etag')).toBeNull();

    expect(capturedOriginReq).not.toBeNull();
    expect(new URL(capturedOriginReq!.url).pathname).toBe('/admin/');
    expect(capturedOriginReq!.headers.get('x-forwarded-for')).toBeNull();
    expect(capturedOriginReq!.headers.get('cf-access-authenticated-user-email')).toBeNull();
    expect(capturedOriginReq!.headers.get(ORIGIN_SECRET_HEADER)).toBe(TEST_ORIGIN_SECRET);
    expect(capturedOriginReq!.headers.get(TRUSTED_HOST_HEADER)).toBe(TEST_ADMIN_HOST);
    expect(capturedOriginReq!.headers.get(TRUSTED_IP_HEADER)).toBe('203.0.113.77');

    // 2. End-to-end POST /api/admin through Worker -> authorize('login') succeeds without redirect
    const apiRes = await worker.fetch(
      new Request(`https://${TEST_ADMIN_HOST}/api/admin`, {
        method: 'POST',
        headers: {
          'cf-connecting-ip': '203.0.113.77',
          [CF_ACCESS_JWT_HEADER]: jwt,
          origin: `https://${TEST_ADMIN_HOST}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ action: 'login', password: TEST_PASSWORD }),
      }),
      workerEnv,
    );
    expect(apiRes.status).toBe(200);
    expect(await apiRes.json()).toEqual({ ok: true });
    expect(apiRes.headers.get('set-cookie')).toContain(`${PROD_SESSION_COOKIE}=`);
    expect(apiRes.headers.get('cache-control')).toContain('no-store');
  });
});
