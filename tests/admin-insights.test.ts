import { afterEach, expect, it, vi } from 'vitest';
import type { APIContext } from 'astro';
import { getKV } from '@/lib/admin/kv';
import { getMetrics, recordView, recordTurn, type Turn } from '@/lib/admin/metrics';
import { settingsScope } from '@/lib/admin/scope';
import { defaultSettings } from '@/lib/admin/settings';
import { ChatStore, getStore } from '@/lib/chat/store';
import { POST as click } from '@/pages/api/click';
import { POST as chat } from '@/pages/api/chat';
import { getDirtyFields, metricLabel, FIELD_LABELS } from '@/components/admin/presentation';
import { interest, weeks } from '@/components/admin/Interest';

const origin = 'https://example.test';
const dayMs = 86_400_000;
const today = Date.parse('2026-03-30T12:00:00Z');
const turn: Turn = {
  topic: 'experience',
  outcome: 'local',
  language: 'es',
  ai: false,
  unknown: false,
  error: false,
  newChat: true,
  latencyMs: 0,
  tokens: 0,
  cost: 0,
};
const latest = async () => (await getMetrics(0)).days.at(-1)!;
async function send(body: string, hidden: string[] = [], from = origin) {
  const settings = { ...defaultSettings(), hidden };
  const request = new Request(origin + '/api/click', {
    method: 'POST',
    headers: { Origin: from },
    body,
  });
  const response = await settingsScope.run(settings, () =>
    click({ request, locals: { settings } } as APIContext),
  );
  return response.status;
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  for (const { key } of await getKV().list('daily:')) await getKV().delete(key);
});
it('keeps professional contact, navigation, repositories, legal links and legacy counts distinct', async () => {
  for (const body of [
    'es:hero:talk',
    'es:contact:copy',
    'en:hero:linkedin',
    'en:hero:github',
    'es:other:email',
    'es:chat:email',
    'en:catalog:case:locksonar',
    'es:home:code:locksonar',
    'en:chat:demo:locksonar',
    'es:detail:packagist:locksonar',
    'github',
  ])
    expect(await send(body)).toBe(204);
  await recordView('/es/privacy/');
  await recordView('/en/legal/');
  await recordView('/en/projects/locksonar/');
  await recordTurn({ ...turn, topic: 'locksonar.stack' });
  const day = await latest(),
    stats = interest([day]);
  expect(day.clicks).toBe(11);
  expect(stats).toMatchObject({
    contact: 3,
    profile: 1,
    projects: 4,
    missing: 1,
    legal: 2,
    visits: 1,
  });
  expect(stats.project('locksonar')).toEqual({
    es: 0,
    en: 1,
    questions: 1,
    home: 1,
    detail: 1,
    chat: 1,
    catalog: 1,
    open: 1,
    code: 1,
    packagist: 1,
    demo: 1,
    esClicks: 2,
    enClicks: 2,
  });
});
it('tracks the workflow page and engineering topic independently of projects', async () => {
  const settings = defaultSettings();
  expect(getDirtyFields({ ...settings, workflow: false }, settings)).toEqual(['workflow']);
  expect(FIELD_LABELS.workflow).toBe('Flujo de ingeniería E2E');
  for (const lang of ['en', 'es']) {
    await recordView('/' + lang + '/workflow/');
    expect(metricLabel('routes', lang + '/workflow', [])).toBe('Flujo E2E · ' + lang.toUpperCase());
  }
  await recordTurn({ ...turn, topic: 'engineering' });
  await recordTurn({ ...turn, topic: 'workflow' });
  const day = await latest();
  expect(day.routes).toEqual({ 'es/workflow': 1, 'en/workflow': 1 });
  expect(day.topics).toEqual({ engineering: 1, workflow: 1 });
  expect(interest([day])).toMatchObject({ visits: 2, projects: 0 });
  for (const slug of settings.order) {
    expect(interest([day]).project(slug)).toMatchObject({ en: 0, es: 0, questions: 0 });
  }
});
it('discards hidden or unknown projects, invalid dimensions, excessive lengths and foreign origins', async () => {
  for (const raw of [
    'es:contact:email:abc',
    'fr:contact:copy',
    'en:home:code:https://example.test',
    'es:home:code:__proto__',
    'es:chat:free text',
    'en:hero:copy',
    'a'.repeat(97),
  ])
    expect(await send(raw)).toBe(400);
  expect(await send('email', [], 'https://other.example')).toBe(400);
  for (const slug of ['hidden', 'locksonar'])
    expect(await send('es:home:demo:' + slug, ['locksonar'])).toBe(204);
  expect(await send('en:detail:packagist:kadvora-portfolio')).toBe(204);
  expect(await send('es:home:case:kadvora-project-manager')).toBe(204);
  expect(await send('en:home:case:workflow')).toBe(204);
  expect((await latest()).clicks).toBe(0);
});
it('bounds write bursts per process without storing a client key', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(today);
  for (let n = 0; n < 41; n++) await send('es:contact:copy');
  expect((await latest()).clicks).toBe(40);
  expect((await getMetrics(0)).throttledAt).toBe(today);
  vi.setSystemTime(today + 1000);
  await send('es:contact:copy');
  expect((await latest()).clicks).toBe(41);
});
it('uses Madrid days at the DST boundary and compares full weeks excluding today', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  for (let i = 37; i >= 0; i--) {
    vi.setSystemTime(today - i * dayMs);
    await recordView('/es/');
    if (i === 14 || i === 8 || i === 1 || i === 0) await send('es:contact:copy');
  }
  const { days } = await getMetrics(0);
  expect(days).toHaveLength(30);
  expect(days[0].date).toBe('2026-03-01');
  expect(days.at(-1)?.date).toBe('2026-03-30');
  expect(weeks(days)).toMatchObject({
    prev: { visits: 7, contact: 2 },
    last: { visits: 7, contact: 1 },
    detailed: true,
  });
  expect(
    weeks(days.map((day, i) => (i < 16 ? { ...day, detail: undefined } : day)))?.detailed,
  ).toBe(false);
  expect(weeks(days.slice(-15))).toBeUndefined();
  vi.setSystemTime(new Date('2026-03-30T22:00:00Z'));
  expect((await latest()).date).toBe('2026-03-31');
  expect((await latest()).recorded).toBe(false);
});
it('keeps old totals out of new means, counts zero ms and excludes cancelled calls from provider health', async () => {
  const base = await latest();
  await getKV().set('daily:' + base.date, { ...base, questions: 1, local: 1, latencyMs: 80 });
  await recordTurn(turn);
  await recordTurn({
    ...turn,
    ai: true,
    outcome: 'external',
    latencyMs: 15,
    cost: 0.0002,
    settled: true,
  });
  const { providerAt } = await getMetrics(0);
  await recordTurn({
    ...turn,
    ai: true,
    outcome: 'fallback',
    error: true,
    failure: 'cancelled',
    latencyMs: 80,
  });
  await recordTurn({ ...turn, ai: true, outcome: 'interrupted', error: true, topic: 'error' });
  const result = await getMetrics(0);
  expect(result).toMatchObject({ providerAt, providerFailed: false });
  expect(result.days.at(-1)).toMatchObject({
    questions: 5,
    errors: 2,
    detail: {
      direct: 1,
      localSamples: 1,
      localMs: 0,
      aiSamples: 1,
      aiMs: 15,
      settled: 1,
      settledCost: 0.0002,
    },
  });
  expect(result.topics).not.toHaveProperty('error');
});
it('counts rate limited requests separately from admitted questions', async () => {
  vi.stubEnv('CHAT_MODE', 'mock');
  const settings = { ...defaultSettings(), perMinute: 1 };
  const ask = () =>
    settingsScope.run(settings, () =>
      chat({
        request: new Request('http://localhost/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locale: 'es', messages: [{ role: 'user', content: 'Hola' }] }),
        }),
        locals: { clientIp: '192.0.2.1', settings },
      } as APIContext),
    );
  expect((await ask()).status).toBe(200);
  expect((await ask()).status).toBe(429);
  const store = await getStore();
  await store.moderation.warn(store.sign('ip:192.0.2.1'), settings);
  await store.moderation.block({ id: store.sign('ip:192.0.2.1'), reason: 'test', hours: 1 });
  expect((await ask()).status).toBe(403);
  expect(await latest()).toMatchObject({
    questions: 1,
    chats: 1,
    local: 1,
    ai: 0,
    errors: 0,
    detail: { rejected: 1, blocked: 1 },
  });
});
it('distinguishes quota from budget without debiting a denied reservation', async () => {
  const store = await ChatStore.create(getKV()),
    reason = vi.fn();
  await store.reserveAi(0, Date.now(), reason);
  for (let i = 0; i < 16; i++) {
    const settle = await store.reserveAi(1);
    await settle!(0);
  }
  await store.reserveAi(1, Date.now(), reason);
  expect(reason.mock.calls).toEqual([['budget'], ['quota']]);
  expect(await store.spent()).toBe(0);
});
it('reports known collection loss independently from daily writes', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(getKV(), 'update').mockRejectedValueOnce(new Error('synthetic'));
  const start = Date.now();
  await recordView('/es/');
  const result = await getMetrics(0);
  expect(result.lossAt).toBeGreaterThanOrEqual(start);
  expect(result.days.at(-1)?.recorded).toBe(false);
});
