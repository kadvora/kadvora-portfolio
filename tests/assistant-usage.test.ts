import { afterEach, describe, expect, it, vi } from 'vitest';
import type { APIContext } from 'astro';
import { GoogleAuth } from 'google-auth-library';
import {
  formatUsd,
  incidentTitle,
  metricLabel,
  formatMadridDateKey,
} from '@/components/admin/presentation';
import { getKV, LocalKV } from '@/lib/admin/kv';
import { getMetrics, recordTurn } from '@/lib/admin/metrics';
import { settingsScope } from '@/lib/admin/scope';
import { defaultSettings } from '@/lib/admin/settings';
import { budgetState, ChatStore, withinCycleLimit } from '@/lib/chat/store';
import { vertexCostUsd } from '@/lib/chat/router';
import { POST } from '@/pages/api/chat';

const model = 'gemini-3.5-flash-lite';
const dayKey = () => 'daily:' + formatMadridDateKey(Date.now());
const success = (usageMetadata?: unknown, text = '{"topic":"example1"}') =>
  Response.json({
    modelVersion: model,
    usageMetadata,
    candidates: [{ content: { parts: [{ text }] } }],
  });

async function ask() {
  const settings = defaultSettings();
  const address = '192.0.2.175';
  const context = {
    request: new Request('http://localhost:4322/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:4322' },
      body: JSON.stringify({
        locale: 'es',
        messages: [{ role: 'user', content: '¿Cómo investiga picos de CPU en una web?' }],
      }),
    }),
    locals: { settings, clientIp: address },
    clientAddress: address,
  } as APIContext;
  const response = await settingsScope.run(settings, () => POST(context));
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result).not.toHaveProperty('failure');
  const metrics = await getMetrics(0);
  return { day: metrics.days.at(-1)!, budget: await budgetState(), metrics };
}

describe('assistant usage and incidents', () => {
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await getKV().delete('chat:budget');
    await getKV().delete(dayKey());
  });

  function vertex() {
    vi.stubEnv('CHAT_MODE', 'vertex');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'demo-portfolio');
    vi.stubEnv('VERTEX_LOCATION', 'global');
    vi.stubEnv('VERTEX_MODEL', model);
    vi.spyOn(GoogleAuth.prototype, 'getAccessToken').mockResolvedValue('test-only');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
  }

  it('distinguishes known non-billable HTTP failures from timeouts and successful requests', async () => {
    vertex();
    const network = vi
      .fn()
      .mockResolvedValueOnce(new Response('private response body', { status: 404 }))
      .mockRejectedValueOnce(new DOMException('private upstream text', 'TimeoutError'))
      .mockResolvedValueOnce(
        success({
          promptTokenCount: 600,
          candidatesTokenCount: 8,
          thoughtsTokenCount: 2,
          totalTokenCount: 610,
        }),
      );
    vi.stubGlobal('fetch', network);
    const rejected = await ask();
    expect(rejected.budget).toMatchObject({ attempts: 1, spent: 0, reserved: 0, pending: 0 });
    expect(rejected.day.incidents?.http_404?.count).toBe(1);
    expect((await ask()).budget).toMatchObject({
      attempts: 2,
      spent: 0.004,
      reserved: 0.004,
      pending: 1,
    });
    const { day, metrics, budget } = await ask();
    expect(network).toHaveBeenCalledTimes(3);
    expect(day).toMatchObject({
      questions: 3,
      ai: 3,
      errors: 2,
      tokens: 610,
      externalAnswers: 1,
      localFallbacks: 2,
    });
    expect(day.incidents?.timeout?.count).toBe(1);
    expect(day.detail).toMatchObject({ settled: 2, aiSamples: 1 });
    expect(day.detail?.settledCost).toBeCloseTo(0.000205, 9);
    expect(day.cost).toBeCloseTo(0.000205, 9);
    expect(budget).toMatchObject({ reserved: 0.004, accounted: 0.000205, spent: 0.004205 });
    expect(JSON.stringify(metrics)).not.toMatch(
      /private response|private upstream|picos de CPU en una web/,
    );
    expect(metrics.exampleLabels.example1).toContain('CPU');
  });

  it('retains the hold if token usage is unavailable or incomplete', async () => {
    vertex();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(success())
        .mockResolvedValueOnce(success({ promptTokenCount: 6 })),
    );
    await ask();
    const { day, budget } = await ask();
    expect(budget).toMatchObject({ pending: 2, reserved: 0.008, accounted: 0 });
    expect(day).toMatchObject({ externalAnswers: 2, errors: 2, localFallbacks: 0 });
    expect(day.incidents?.missing_usage?.count).toBe(2);
    expect(day.detail).toMatchObject({ settled: 0, settledCost: 0, aiSamples: 0 });
  });

  it('records a billed response even if classification cannot be used', async () => {
    vertex();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          success({ promptTokenCount: 500, candidatesTokenCount: 10 }, 'not valid'),
        ),
    );
    const { day, budget } = await ask();
    expect(budget).toMatchObject({ pending: 0, accounted: 0.000175 });
    expect(day.incidents?.invalid_response?.count).toBe(1);
    expect(day.localFallbacks).toBe(1);
  });

  it('keeps old balances separate through concurrent settlements and a cycle reset', async () => {
    const kv = new LocalKV();
    try {
      const now = Date.now();
      const until = now + 10000;
      await kv.set('chat:budget', { spent: 9000, month: { hits: 3, until } });
      const store = await ChatStore.create(kv);
      expect(await budgetState(kv, now)).toMatchObject({
        legacy: 0.009,
        accounted: 0,
        reserved: 0,
      });
      const [a, b] = await Promise.all([store.reserveAi(1, now), store.reserveAi(1, now)]);
      await a!(0.0001001);
      await a!(0);
      expect(await budgetState(kv, now)).toMatchObject({
        legacy: 0.009,
        reserved: 0.004,
        accounted: 0.000101,
        spent: 0.013101,
      });
      await store.reserveAi(1, until);
      await b!(0);
      expect(await budgetState(kv, until)).toMatchObject({
        legacy: 0,
        reserved: 0.004,
        pending: 1,
        accounted: 0,
        spent: 0.004,
      });
    } finally {
      kv.close();
    }
  });

  it('requires room for the entire next reservation and respects the attempt limit', () => {
    expect(withinCycleLimit(1, 996000, 1499)).toBe(true);
    expect(withinCycleLimit(1, 996001, 1499)).toBe(false);
    expect(withinCycleLimit(1, 0, 1500)).toBe(false);
    expect(withinCycleLimit(0, 0, 0)).toBe(false);
  });

  it('keeps small costs legible and decodes fixed dimensions', () => {
    expect(formatUsd(0.0000003)).toBe('$0,0000003');
    expect(vertexCostUsd(model, 1000, 20, 'global')).toBeCloseTo(0.00035, 9);
    expect(vertexCostUsd(model, 1000, 20, 'eu')).toBeCloseTo(0.000385, 9);
    expect(vertexCostUsd('unknown-model', 1000, 20, 'global')).toBeUndefined();
    expect(metricLabel('routes', 'es/home', [])).toBe('Inicio · ES');
    expect(metricLabel('links', 'github', [])).toBe('GitHub');
    expect(incidentTitle('http_404')).toContain('404');
    expect(incidentTitle('private sample')).not.toContain('private');
  });

  it('does not charge for a failure before a model request was sent', async () => {
    vertex();
    vi.spyOn(GoogleAuth.prototype, 'getAccessToken').mockRejectedValueOnce(
      new Error('private token failure'),
    );
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { day, budget } = await ask();
    expect(fetch).not.toHaveBeenCalled();
    expect(day.incidents?.credentials?.count).toBe(1);
    expect(budget).toMatchObject({ spent: 0, pending: 0, attempts: 1 });
  });

  it('counts failures by cause without reclassifying older aggregate-only data', async () => {
    const day = (await getMetrics(0)).days.at(-1)!;
    await getKV().set(dayKey(), {
      ...day,
      incidents: undefined,
      questions: 8,
      ai: 4,
      local: 4,
      errors: 2,
      unknown: 3,
    });
    for (let i = 0; i < 2; i++)
      await recordTurn({
        topic: 'unknown',
        ai: true,
        unknown: true,
        error: true,
        failure: 'http_404',
        outcome: 'fallback',
        newChat: false,
        latencyMs: 12,
        cost: 0,
        tokens: 0,
      });
    const updated = (await getMetrics(0)).days.at(-1)!;
    expect(updated).toMatchObject({
      questions: 10,
      ai: 6,
      local: 4,
      errors: 4,
      unknown: 5,
      localFallbacks: 2,
    });
    expect(updated.incidents).toEqual({ http_404: { count: 2, lastAt: expect.any(Number) } });
  });
});
