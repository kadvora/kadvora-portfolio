import { randomUUID } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { pageOf } from '@/pages/api/admin';
import { getKV } from '@/lib/admin/kv';
import { maintain } from '@/lib/admin/alerts';
import { boundedText } from '@/lib/admin/request';
import { reviewMode, publicNotice } from '@/lib/legal';
import { defaultSettings } from '@/lib/admin/settings';
import { settingsScope } from '@/lib/admin/scope';
import { answer } from '@/lib/chat/router';
import worker from '../infra/worker/src/index.js';

const send = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: send }) }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('supports streamed bodies and enforces byte limits independently of reported size', async () => {
  const body = () => new Request('https://example.test', { method: 'POST', body: '€€' });
  expect(await boundedText(body(), 6)).toBe('€€');
  expect(await boundedText(body(), 5)).toBeUndefined();
});
it('requires a current assessment for general archiving outside development', () => {
  expect(reviewMode({ CHAT_REVIEW_MODE: 'interest' })).toBe('consent');
  expect(
    reviewMode({
      CHAT_REVIEW_MODE: 'interest',
      PRIVACY_INTEREST_VALIDATED_ON: '2026-01-03',
      PRIVACY_VERIFIED_ON: '2026-01-02',
    }),
  ).toBe('consent');
  expect(
    reviewMode({
      CHAT_REVIEW_MODE: 'interest',
      PRIVACY_INTEREST_VALIDATED_ON: '2025-01-02',
      PRIVACY_VERIFIED_ON: '2025-01-02',
    }),
  ).toBe('interest');
  expect(publicNotice('es', {}).summary).toMatchObject({
    email: 'abrunetl@kadvora.com',
    owner: 'Alberto Brunet Llinas',
  });
});
it('splits the moderation index into pages without loading transcripts or repeating IDs', async () => {
  const kv = getKV(),
    end = Date.now() + 60000;
  for (let i = 0; i < 106; i++) {
    await kv.set('chat:index:' + randomUUID(), { expiresAt: end, at: 1 }, end);
  }
  const first = await pageOf('chat:index:');
  const second = await pageOf('chat:index:', first.cursor);
  expect(first.items).toHaveLength(100);
  expect(second.items).toHaveLength(6);
  expect(second.cursor).toBe('');
  expect(new Set([...first.items, ...second.items].map((r) => r.id)).size).toBe(106);
  await expect(pageOf('chat:block:', first.cursor)).rejects.toThrow();
});
it('sends each budget threshold at most once per billing period and clears expired records', async () => {
  for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'ALERT_TO', 'ALERT_FROM'])
    vi.stubEnv(key, 'localhost');
  const kv = getKV();
  const end = Date.now() + 60000;
  await kv.set('chat:budget', { spent: 805000, month: { until: end } }, end);
  await kv.set('expired', 'obsolete', 1);
  const first = await Promise.all([maintain(), maintain()]);
  expect(first.reduce((total, row) => total + row.deleted, 0)).toBe(1);
  expect(send).toHaveBeenCalledTimes(2);
  expect(await kv.get('maintenance:mail')).toMatchObject({ accepted: expect.any(Number) });
  await kv.set('chat:budget', { spent: 1000000, month: { until: end } }, end);
  await maintain();
  expect(send).toHaveBeenCalledTimes(3);
  await maintain();
  expect(send).toHaveBeenCalledTimes(3);
});
it('keeps hidden projects out of classification even when continuing an older chat', async () => {
  vi.stubEnv('CHAT_MODE', 'openrouter');
  vi.stubEnv('OPENROUTER_API_KEY', 'fake');
  const network = vi.fn(async (_request: unknown, _init: RequestInit) =>
    Response.json({
      choices: [{ message: { content: '{"topic":"identity"}' } }],
      usage: { cost: 0 },
    }),
  );
  vi.stubGlobal('fetch', network);
  const settings = defaultSettings();
  await settingsScope.run({ ...settings, hidden: settings.order, workflow: false }, async () => {
    for (const project of [...settings.order, 'kadvora-project-manager']) {
      for (const text of ['Háblame de ' + project, '¿Qué más?']) {
        const result = await answer(
          { locale: 'es', project, messages: [{ role: 'user', content: text }] },
          () => () => undefined,
        );
        expect(result).toMatchObject({ unknown: true });
      }
    }
    for (const content of [
      'Project Manager',
      'What is PM?',
      '¿Puede Forge desplegar por mí?',
      'Kadvora Forge',
      'E2E',
    ]) {
      const result = await answer(
        { locale: 'es', messages: [{ role: 'user', content }] },
        () => () => undefined,
      );
      expect(result).toMatchObject({ unknown: true, topic: 'unknown' });
      expect(JSON.stringify(result)).not.toMatch(/forge|\/workflow\/|project.manager/i);
    }
    expect(network).not.toHaveBeenCalled();
    const result = await answer(
      { locale: 'es', messages: [{ role: 'user', content: '¿Cuál es su experiencia?' }] },
      () => () => undefined,
    );
    expect(network).toHaveBeenCalledTimes(1);
    expect(String(network.mock.calls[0][1].body) + JSON.stringify(result)).not.toMatch(
      /locksonar|kadvora.portfolio|project.manager|forge|\/workflow\/|"engineering"/i,
    );
  });
});
it('authenticates the scheduled purge separately and denies the visitor route on both hosts', async () => {
  const env = {
    PUBLIC_HOST: 'example.test',
    ADMIN_HOST: 'panel.example.test',
    ORIGIN_URL: 'https://demo.run.app',
    MAINTENANCE_SECRET: 'm'.repeat(40),
    ORIGIN_VERIFY_SECRET: 'k'.repeat(40),
  };
  const network = vi.fn(
    async (_input: unknown, _init: RequestInit) => new Response(null, { status: 204 }),
  );
  vi.stubGlobal('fetch', network);
  for (const host of [env.PUBLIC_HOST, env.ADMIN_HOST]) {
    for (const path of ['/api/maintenance', '/api/maintenance/']) {
      const result = await worker.fetch(
        new Request('https://' + host + path, { headers: { 'cf-connecting-ip': '192.0.2.1' } }),
        env,
      );
      expect(result.status).toBe(404);
    }
  }
  expect(network).not.toHaveBeenCalled();
  const direct = vi.fn();
  vi.stubGlobal('fetch', direct);
  await worker.scheduled(
    {},
    { ...env, CLOUD_RUN: { fetch: network }, MAINTENANCE_SECRET: env.MAINTENANCE_SECRET + '\n' },
  );
  expect(direct).not.toHaveBeenCalled();
  expect(network).toHaveBeenCalledTimes(1);
  const req = network.mock.calls[0][1];
  expect(new Headers(req.headers).get('authorization')).toBe('Bearer ' + env.MAINTENANCE_SECRET);
  expect(new Headers(req.headers).get('x-kadvora-origin-secret')).toBe(env.ORIGIN_VERIFY_SECRET);
  expect(req.redirect).toBe('error');
  expect(String(network.mock.calls[0][0])).toBe('https://demo.run.app/api/maintenance');

  // 5-minute intermediate ticks send a lightweight GET /api/health warm pulse without maintenance auth
  network.mockClear();
  await worker.scheduled(
    { scheduledTime: Date.parse('2026-12-21T12:05:00Z') },
    { ...env, CLOUD_RUN: { fetch: network } },
  );
  expect(network).toHaveBeenCalledTimes(1);
  expect(String(network.mock.calls[0][0])).toBe('https://demo.run.app/api/health');
  expect(network.mock.calls[0][1].method).toBe('GET');
  expect(new Headers(network.mock.calls[0][1].headers).get('authorization')).toBeNull();
  expect(new Headers(network.mock.calls[0][1].headers).get('x-kadvora-origin-secret')).toBe(
    env.ORIGIN_VERIFY_SECRET,
  );

  // 15-minute boundary ticks run full POST /api/maintenance
  network.mockClear();
  await worker.scheduled(
    { scheduledTime: Date.parse('2026-12-21T12:15:00Z') },
    { ...env, CLOUD_RUN: { fetch: network } },
  );
  expect(network).toHaveBeenCalledTimes(1);
  expect(String(network.mock.calls[0][0])).toBe('https://demo.run.app/api/maintenance');
  expect(network.mock.calls[0][1].method).toBe('POST');
});
it('keeps scheduled requests local until both independent secrets and the origin are configured', async () => {
  const config = {
    PUBLIC_HOST: 'example.test',
    ADMIN_HOST: 'panel.example.test',
    ORIGIN_URL: 'https://demo.run.app',
    MAINTENANCE_SECRET: 'm'.repeat(40),
    ORIGIN_VERIFY_SECRET: 'k'.repeat(40),
  };
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  for (const change of [
    { ADMIN_HOST: 'panel-REPLACE_ME.example.test' },
    { MAINTENANCE_SECRET: '' },
    { MAINTENANCE_SECRET: config.ORIGIN_VERIFY_SECRET },
    { ORIGIN_URL: 'https://demo-REPLACE_ME.run.app' },
    { ORIGIN_URL: 'https://demo.run.app/prefix' },
    { ORIGIN_URL: 'https://demo.run.app:8443' },
  ]) {
    await expect(worker.scheduled({}, { ...config, ...change })).rejects.toThrow(
      'Invalid maintenance configuration',
    );
  }
  expect(network).not.toHaveBeenCalled();
});
it('limits the public notice bundle to the reviewed fields', async () => {
  const { loadNotices } = await import('@/lib/legal');
  const fields = Object.fromEntries(
    [
      'LEGAL_DETAILS',
      'PRIVACY_BASIS',
      'PRIVACY_PROVIDERS',
      'PRIVACY_RETENTION',
      'PRIVACY_TRANSFERS',
    ].flatMap((k) => ['ES', 'EN'].map((l) => [k + '_' + l, 'Validated public copy'])),
  );
  const notices = { ...fields, PRIVACY_VERIFIED_ON: '2026-01-01' };
  const env: NodeJS.ProcessEnv = { PUBLIC_NOTICES_JSON: JSON.stringify(notices) };
  loadNotices(env);
  expect(env.LEGAL_OWNER).toBe('Alberto Brunet Llinas');
  expect(env.PUBLIC_NOTICES_JSON).toBeUndefined();
  expect(() =>
    loadNotices({
      PUBLIC_NOTICES_JSON: JSON.stringify({ ...notices, ADMIN_EMAIL: 'user@example.org' }),
    }),
  ).toThrow();
  expect(() => loadNotices({})).toThrow();
});
