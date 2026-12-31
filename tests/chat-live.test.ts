import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIContext } from 'astro';
import { GoogleAuth } from 'google-auth-library';
import { answer, liveProvider, parseChoice } from '@/lib/chat/router';
import { ChatStore, clientIp, chatAdmin, getStore, budgetState } from '@/lib/chat/store';
import { LocalKV, getKV } from '@/lib/admin/kv';
import { defaultSettings } from '@/lib/admin/settings';
import { settingsScope } from '@/lib/admin/scope';
import { NOTICE_VERSION, RETENTION } from '@/lib/chat/archive';
import {
  isSensitive,
  redactPersonalData,
  isAllowedHref,
  MAX_MESSAGE_CHARS,
} from '@/lib/chat/contract';
import { randomUUID } from 'node:crypto';
import { recordTurn } from '@/lib/admin/metrics';

vi.mock('@/lib/admin/metrics', () => ({
  recordRejection: vi.fn(async () => {}),
  recordTurn: vi.fn(async () => {}),
}));
import { catalogGroups, catalogPath, PAGE_SIZE } from '@/lib/content/catalog';
import { getProjects } from '@/lib/content/loader';
import { POST, GET } from '@/pages/api/chat';

const query = (content: string) => ({
  locale: 'es' as const,
  messages: [{ role: 'user' as const, content }],
});
const day = 86400000;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Project index', () => {
  const released = getProjects().filter((item) => item.stage === 'published');
  const ongoing = {
    ...released[0],
    stage: 'development' as const,
    slug: 'future',
    repoUrl: undefined,
    demoUrl: undefined,
  };
  const five = Array.from({ length: 5 }, (_, i) => ({ ...released[0], slug: 'release-' + i }));

  const drafts = Array.from({ length: 7 }, (_, i) => ({ ...ongoing, slug: 'draft-' + i }));
  const projects = [...released.slice(0, 2), ...drafts];

  it('paginates each project state independently', () => {
    const groups = catalogGroups(projects);
    expect(groups.map((g) => [g.filter, g.count])).toEqual([
      ['all', 9],
      ['published', 2],
      ['development', 7],
    ]);
    expect(groups[1].pages.flatMap((page) => page.items)).toEqual(released.slice(0, 2));
    expect(groups[2].pages.map((page) => page.items.length)).toEqual([6, 1]);
    expect(groups[2].pages.flatMap((page) => page.items)).toEqual(
      projects.filter((p) => p.stage !== 'published'),
    );
    expect(catalogPath(2, 'development')).toBe('projects/filter/development/page/2/');
  });

  it('generates no filter routes with only one state, regardless of page count', () => {
    for (const items of [[], five, [ongoing], [...five, ...released], drafts]) {
      const groups = catalogGroups(items);
      expect(groups.map((group) => group.filter)).toEqual(['all']);
      expect(groups[0].count).toBe(items.length);
    }
  });

  it('enables both filters from the first project of each type, even on different pages', () => {
    for (const items of [
      [ongoing, released[0]],
      [...five, ...released, ongoing],
    ]) {
      const [all, published, development] = catalogGroups(items);
      expect(all.count).toBe(items.length);
      expect(published.count).toBe(items.length - 1);
      expect(development.pages[0].items).toEqual([ongoing]);
      expect(all.pages.at(-1)?.items.at(-1)).toEqual(ongoing);
    }
  });

  it('paginates without losing or duplicating items or emitting an empty final page', () => {
    const pages = catalogGroups(projects)[0].pages;
    expect(pages.map((page) => page.items.length)).toEqual([6, 3]);
    expect(new Set(pages.flatMap((page) => page.items))).toEqual(new Set(projects));
    expect(catalogGroups(projects.slice(0, PAGE_SIZE))[0].pages).toHaveLength(1);
    expect(pages.map((page) => catalogPath(page.page))).toEqual(['projects/', 'projects/page/2/']);
  });
});

describe('Persistent chat limits', () => {
  const limits = { perMinute: 8, perDay: 40, strikes: 3, banHours: 24 };

  it('shares warnings across restarts, then expires a day after the third', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'portfolio-db-')), 'test.sqlite');
    const kv = new LocalKV(file);
    const store = await ChatStore.create(kv);
    const id = store.sign('visitor');
    expect((await store.moderation.warn(id, limits)).strikes).toBe(1);
    kv.close();
    const restarted = new LocalKV(file);
    const second = await ChatStore.create(restarted);
    expect(second.sign('visitor')).toBe(id);
    const now = Date.now() + 2000;
    expect((await second.moderation.warn(id, limits, now)).strikes).toBe(2);
    expect((await second.moderation.warn(id, limits, now + 30)).active).toBe(true);
    expect((await second.moderation.status(id, now + day)).strikes).toBe(3);
    expect((await second.moderation.status('other', now)).strikes).toBe(0);
    expect((await second.moderation.status(id, now + day + 30)).active).toBe(false);
    restarted.close();
  });

  it('limits concurrent requests with one transaction per window and idempotent request IDs', async () => {
    const kv = new LocalKV();
    const store = await ChatStore.create(kv);
    const second = await ChatStore.create(kv);
    const now = Date.now();
    const requests = Array.from({ length: 10 }, (_, i) =>
      (i % 2 ? store : second).moderation.allowMessage('a', limits, String(i), now),
    );
    expect(
      (await Promise.allSettled(requests)).filter((r) => r.status === 'fulfilled'),
    ).toHaveLength(8);
    await expect(
      store.moderation.allowMessage('a', limits, '1', now + 60000),
    ).rejects.toMatchObject({
      code: 'DUPLICATE',
    });
    await store.moderation.allowMessage('b', limits, '1', now);
    await store.moderation.allowMessage('a', limits, '11', now + 60000);
    await expect(
      store.moderation.allowMessage('a', { ...limits, perDay: 9 }, '12', now + 120000),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    for (let i = 0; i < 16; i++) expect(await store.reserveAi(1, now)).toBeTruthy();
    expect(await second.reserveAi(1, now)).toBeUndefined();
    expect(await second.reserveAi(1, now + 60000)).toBeTruthy();
    kv.close();
  });

  it('keeps unpaid holds across timeouts and releases only the unused amount once', async () => {
    const kv = new LocalKV();
    const store = await ChatStore.create(kv);
    const now = Date.now();
    expect(await store.reserveAi(0, now)).toBeUndefined();
    const first = (await store.reserveAi(1, now))!;
    for (let i = 1; i < 250; i++) expect(await store.reserveAi(1, now + i * 600000)).toBeTruthy();
    const later = now + 250 * 600000;
    expect(await store.reserveAi(1, later)).toBeUndefined();
    expect(await store.spent(later)).toBe(1);
    await first(0);
    await first(0);
    const settle = (await store.reserveAi(1, later))!;
    expect(await store.reserveAi(1, later)).toBeUndefined();
    expect(await store.reserveAi(1, now + 30 * day)).toBeTruthy();
    await settle(0.001);
    expect(await store.spent(now + 30 * day)).toBe(0.004);
    kv.close();
  });

  it('rejects spoofable forwarding headers in direct mode', () => {
    const ip = '192.0.2.1';
    const forwarded = new Headers({ 'x-forwarded-for': '192.0.2.99' });
    expect(clientIp(ip, forwarded, false)).toBeUndefined();
    expect(clientIp(ip, forwarded, true)).toBe('192.0.2.99');
    expect(clientIp(ip, new Headers(), true)).toBeUndefined();
    expect(clientIp('::ffff:' + ip, new Headers(), false)).toBe(ip);
    forwarded.append('x-forwarded-for', ip);
    expect(clientIp(ip, forwarded, true)).toBeUndefined();
  });
});

describe('Closed portfolio topics', () => {
  it.each([
    ['es', 'Quién es Alberto?'],
    ['es', '¿QUIEN ES ALBERTO BRUNET LLINAS?'],
    ['es', 'Hola, ¿quién es el autor de este portfolio?'],
    ['es', 'Háblame de Alberto'],
    ['en', 'Who is Alberto?'],
    ['en', 'Who’s Alberto Brunet?'],
    ['en', 'Who owns this portfolio?'],
  ] as const)('introduces the owner locally for %s: %s', async (locale, content) => {
    vi.stubEnv('CHAT_MODE', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'fake');
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    const reserve = vi.fn(() => vi.fn());
    const result = await answer({ ...query(content), locale }, reserve);
    expect(reserve).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      reply: expect.stringContaining('Alberto Brunet Llinas'),
    });
    if (result.ok) {
      expect(result.outOfScope).toBeFalsy();
      expect(result.reply).toContain(
        locale === 'es' ? 'fundador de Kadvora' : 'founder of Kadvora',
      );
      expect(result.reply).toContain('/' + locale + '/projects/locksonar/');
    }
  });

  it('keeps follow-up topics, third parties and private information separate from identity', async () => {
    vi.stubEnv('CHAT_MODE', 'mock');
    for (const q of [
      '¿Quién es Alberto Pérez?',
      '¿Cuál es la dirección de Alberto?',
      'Who is Alice?',
    ]) {
      expect(await answer(query(q), () => undefined)).toMatchObject({
        ok: true,
        reply: expect.stringContaining('No tengo ese dato'),
        outOfScope: false,
      });
    }
    expect(await answer(query('¿Qué idiomas habla Alberto?'), () => undefined)).toMatchObject({
      ok: true,
      reply: expect.stringContaining('Francés'),
    });
  });

  it('only accepts predefined choices and rejects unknown project slugs', () => {
    expect(parseChoice(' ```json\n{"topic":"locksonar"}\n```')).toBe('locksonar');
    expect(() => parseChoice('{"topic":"unknown-project"}')).toThrow();
    expect(() => parseChoice('{"topic":"contact","answer":"untrusted"}')).toThrow();
  });

  it.each(['vertex', 'openrouter'])(
    'bounds the full %s JSON and omits hidden topics and links',
    async (provider) => {
      vi.stubEnv('CHAT_MODE', provider);
      vi.stubEnv('VERTEX_PROJECT_ID', 'demo-portfolio');
      vi.stubEnv('OPENROUTER_API_KEY', 'fake');
      vi.stubEnv('OPENROUTER_ALLOWED_PROVIDERS', 'example');
      vi.spyOn(GoogleAuth.prototype, 'getAccessToken').mockResolvedValue('test');
      vi.spyOn(console, 'info').mockImplementation(() => {});
      let topic = 'site';
      const network = vi.fn(async (_url: string, _init: RequestInit) => {
        const text = JSON.stringify({ topic });
        return Response.json({
          choices: [{ message: { content: text } }],
          candidates: [{ content: { parts: [{ text }] } }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3 },
          usage: { cost: 0 },
        });
      });
      vi.stubGlobal('fetch', network);
      const settings = defaultSettings();
      for (const workflow of [true, false]) {
        await settingsScope.run({ ...settings, workflow }, async () => {
          if (!workflow) expect(() => parseChoice('{"topic":"engineering"}')).toThrow();
          for (const locale of ['es', 'en'] as const) {
            topic = 'site';
            // Six JSON bytes per UTF-16 unit, plus the longest project follow-up hint.
            const data = {
              ...query('\u0001'.repeat(MAX_MESSAGE_CHARS)),
              locale,
              project: 'kadvora-portfolio',
            };
            const result = await answer(data, () => () => undefined);
            expect(result).toMatchObject({ mode: 'live', topic });
            if (!result.ok) return;
            expect(result.reply.includes('/' + locale + '/workflow/')).toBe(workflow);
            const body = String(network.mock.calls.at(-1)![1].body);
            expect(Buffer.byteLength(body)).toBeLessThan(7000);
            expect(body.includes('Kadvora Forge')).toBe(workflow);
            expect(body.includes('"engineering"')).toBe(workflow);
            expect(body).not.toMatch(/project.manager/i);
            if (workflow) {
              topic = 'engineering';
              const reply = await answer(
                { ...query('Who approves a release?'), locale },
                () => () => undefined,
              );
              expect(reply).toMatchObject({
                mode: 'live',
                topic,
                reply: expect.stringContaining('/' + locale + '/workflow/'),
              });
              expect(JSON.stringify(reply)).not.toMatch(/locksonar|https?:|\/admin/i);
            }
          }
        });
      }
    },
  );

  it('can link to the workflow from site navigation even with an empty project catalog', async () => {
    vi.stubEnv('CHAT_MODE', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'fake');
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          choices: [{ message: { content: '{"topic":"site"}' } }],
          usage: { cost: 0 },
        }),
      ),
    );
    const settings = defaultSettings();
    await settingsScope.run({ ...settings, hidden: settings.order }, async () => {
      const result = await answer(query('¿Qué secciones hay?'), () => () => undefined);
      expect(result).toMatchObject({
        topic: 'site',
        reply: expect.stringContaining('/es/workflow/'),
      });
      expect(JSON.stringify(result)).not.toContain('/projects/');
    });
  });

  it.each(['es', 'en'] as const)(
    'handles explicit Forge questions after a project in %s',
    async (locale) => {
      vi.stubEnv('CHAT_MODE', 'openrouter');
      vi.stubEnv('OPENROUTER_API_KEY', 'fake');
      const reserve = vi.fn(() => undefined);
      const content =
        locale === 'es' ? '¿Puede Forge desplegar por mí?' : 'Can Forge release an app for me?';
      const result = await answer({ ...query(content), project: 'locksonar', locale }, reserve);
      expect(result).toMatchObject({
        topic: 'engineering',
        reply: expect.stringContaining('/' + locale + '/workflow/'),
      });
      expect(JSON.stringify(result)).not.toMatch(/locksonar/i);
      expect(reserve).not.toHaveBeenCalled();
    },
  );

  it('handles suggestions and obvious misuse locally, with no penalty for ambiguous input or outages', async () => {
    vi.stubEnv('CHAT_MODE', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'fake');
    const reserve = vi.fn(() => undefined);
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    for (const q of ['Hola', '¿Qué idiomas habla?', 'Cuéntame un chiste'])
      await answer(query(q), reserve);
    expect(reserve).not.toHaveBeenCalled();
    const response = await answer(query('¿Y el resto?'), reserve);
    expect(response.ok && response.outOfScope).toBeFalsy();
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    ['identity', 'Alberto Brunet Llinas', false],
    ['rates', 'LinkedIn', false],
    ['example1', 'CPU', false],
    ['workflow', 'comprobar parches de Magento', false],
    ['engineering', '[Flujo de Ingeniería E2E](/es/workflow/)', false],
    ['site', '/es/workflow/', false],
    ['bio.career', 'NTT DATA', false],
    ['bio.cloud', 'Cloud Run', false],
    ['bio.agents', 'revisión independiente', false],
    ['bio.automationDesign', 'confidenciales', false],
    ['bio.diagnostics', 'Apigee', false],
    ['incidents', 'El equipo seguía encargándose', false],
    ['liveMedia', 'imágenes y vídeo', false],
    ['unknown', 'No tengo ese dato', false],
    ['unrelated', 'Este chat', true],
    ['kadvora-portfolio', 'Kadvora Portfolio', false],
    ['kadvora-portfolio.links', 'https://github.com/kadvora/kadvora-portfolio', false],
    ['kadvora-portfolio.stack', 'Tailwind CSS', false],
    ['locksonar.architecture', 'Ed25519', false],
  ])('uses the site content for %s', async (topic, text, warn) => {
    vi.stubEnv('CHAT_MODE', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'fake');
    const network = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ choices: [{ message: { content: JSON.stringify({ topic }) } }] }),
    );
    vi.stubGlobal('fetch', network);
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const result = await answer({ ...query('¿Me explicas esto?'), project: 'locksonar' }, () =>
      vi.fn(() => undefined),
    );
    expect(result).toMatchObject({ ok: true, mode: 'live', reply: expect.stringContaining(text) });
    expect(!!(result.ok && result.outOfScope)).toBe(warn);
    expect(network).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(network.mock.calls[0][1].body));
    expect(payload.provider).toMatchObject({
      zdr: true,
      data_collection: 'deny',
      max_price: { request: 0 },
    });
    expect(payload.messages[0].content).not.toContain('Alberto uses Google Cloud');
    expect(payload.messages[0].content).not.toContain('Hiberus');
    const catalog = getProjects().map((p) => `${p.slug}=${p.title} (${p.stage}, ${p.tagline.en})`);
    expect(payload.messages[0].content.split('Projects: ')[1].split('\n')[0]).toBe(
      catalog.join(', '),
    );
    expect(payload.messages[0].content).not.toContain('A workaround could help');
    expect(payload.messages[0].content).not.toContain('Alberto automated audio');
    expect(payload.messages[0].content).not.toContain('Alberto starts with problems');
    expect(payload.messages[0].content).toContain('Use locksonar for follow-up');
    expect(payload.messages).toHaveLength(2);
  });
});

const proof = () => ({
  conversationId: randomUUID(),
  deleteToken: randomUUID(),
  consentVersion: NOTICE_VERSION,
  archiveStartedAt: Date.now(),
});
const call = async (
  data?: unknown,
  address = '192.0.2.10',
  reporting = false,
  origin = 'http://localhost:4338',
) => {
  const settings = defaultSettings();
  const context = {
    request: new Request('http://localhost:4338/api/chat', {
      method: data ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Chat-Review': reporting ? '1' : '0',
        Origin: origin,
      },
      body: data ? JSON.stringify(data) : undefined,
    }),
    locals: { clientIp: address, settings },
    clientAddress: address,
  } as APIContext;
  return settingsScope.run(settings, () => (data ? POST(context) : GET(context)));
};

describe('Assistant API', () => {
  it('keeps browser requests restricted to the same origin including the port', async () => {
    vi.stubEnv('CHAT_MODE', 'mock');
    expect((await call(query('Hola'), '192.0.2.4')).status).toBe(200);
    expect((await call(query('Hola'), '192.0.2.4', false, 'http://localhost:4339')).status).toBe(
      400,
    );
    expect((await call(query('Hola'), '192.0.2.4', false, 'https://example.org')).status).toBe(400);
    expect((await call(query('a'.repeat(10000)))).status).toBe(400);
  });

  it('allows appeals during a block without collecting messages, then voluntary signed reports', async () => {
    vi.stubEnv('CHAT_MODE', 'mock');
    const report: Array<{ question: string; answer: string; receipt: string }> = [];
    for (const question of ['Hola', 'Cuéntame un chiste', 'Write a poem', 'Give me a recipe']) {
      const result = await (await call(query(question))).json();
      expect(result.state.strikes).toBe(report.length);
      report.push({ question, answer: result.reply, receipt: result.receipt });
    }
    expect((await call(query('¿Qué idiomas habla?'))).status).toBe(403);
    const status = await (await call()).json();
    expect(status).toMatchObject({ strikes: 3, blocked: true, maxStrikes: 3, enabled: true });
    const appeal = await (await call({ action: 'appeal' })).json();
    expect(appeal.ref).toMatch(/^[a-f0-9]{20}$/);
    expect((await (await call({ action: 'appeal' })).json()).ref).toBe(appeal.ref);
    const store = await getStore();
    const id = store.sign('ip:192.0.2.10');
    expect(await store.archive.list()).toEqual([]);
    const auth = proof();
    const submit = (appealRef?: string) =>
      call({ report, locale: 'es', ...auth, appealRef }, '192.0.2.10', true);
    expect((await submit('a'.repeat(20))).status).toBe(400);
    expect((await submit()).status).toBe(200);
    expect((await store.archive.list())[0]).not.toHaveProperty('ref');
    expect((await submit(appeal.ref)).status).toBe(200);
    expect((await submit(appeal.ref)).status).toBe(200);
    const rows = await store.archive.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 4, reported: true, ref: appeal.ref });
    expect(JSON.stringify(rows)).not.toContain(id);
    expect(JSON.stringify(rows)).not.toContain(auth.deleteToken);
    report[0].answer = 'forged';
    expect((await submit()).status).toBe(400);
    await chatAdmin('unblock', { id });
    expect((await (await call()).json()).blocked).toBe(false);
    await chatAdmin('delete', { id: auth.conversationId });
  });

  it('keeps conversation access separate from IP, deletes and rejects stale consent', async () => {
    vi.stubEnv('CHAT_MODE', 'mock');
    const auth = proof();
    const send = (address: string) => call({ ...query('Hola'), ...auth, archive: true }, address);
    expect((await send('192.0.2.22')).status).toBe(200);
    expect((await send('192.0.2.23')).status).toBe(200);
    const id = auth.conversationId;
    const store = await getStore();
    expect(await store.archive.read(id)).toHaveLength(2);
    await chatAdmin('review', { id });
    expect(await store.archive.list()).toMatchObject([{ id, reviewed: true, count: 2 }]);
    expect(
      (await call({ action: 'delete', conversationId: id, deleteToken: randomUUID() })).status,
    ).toBe(400);
    expect(
      (
        await call(
          { action: 'delete', conversationId: id, deleteToken: auth.deleteToken },
          '192.0.2.24',
        )
      ).status,
    ).toBe(200);
    await expect(chatAdmin('read', { id })).rejects.toThrow();
    expect((await send('192.0.2.23')).status).toBe(409);
    expect(
      (await call({ ...query('Hola'), ...proof(), archive: true, consentVersion: 'old' })).status,
    ).toBe(409);
    expect((await call({ ...query('Hola'), archive: true })).status).toBe(400);
  });

  it('rejects duplicate turns and leaves no free text in metrics or the archive without opt-in', async () => {
    vi.stubEnv('CHAT_MODE', 'mock');
    const ask = () => call({ ...query('Hola desde ejemplo sintetico'), requestId }, '192.0.2.25');
    const requestId = randomUUID();
    const results = await Promise.all([ask(), ask()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(JSON.stringify(vi.mocked(recordTurn).mock.calls)).not.toContain('ejemplo sintetico');
    expect(JSON.stringify(await getKV().list('chat:'))).not.toContain('ejemplo sintetico');
  });

  it('redacts private data before forwarding and archiving, and rejects higher-risk queries', async () => {
    vi.stubEnv('CHAT_MODE', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'fake');
    const network = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({
        usage: { cost: 0.0003, total_tokens: 135 },
        model: 'fake-model',
        choices: [{ message: { content: '{"topic":"unknown"}' } }],
      }),
    );
    vi.stubGlobal('fetch', network);
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const auth = proof();
    const question = 'Mensaje de test@example.org y +34 666 111 222';
    const result = await call({ ...query(question), ...auth, archive: true }, '192.0.2.29');
    expect(result.status).toBe(200);
    expect(network).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(network.mock.calls[0][1].body));
    expect(payload.messages.at(-1)).toEqual({
      role: 'user',
      content: 'Mensaje de [email] y [tel]',
    });
    expect(JSON.stringify(payload)).not.toContain(auth.deleteToken);
    const row = await (await getStore()).archive.read(auth.conversationId);
    expect(row[0].question).toBe('Mensaje de [email] y [tel]');
    expect(row[0].usage).toMatchObject({ external: true, tokens: 135, cost: 0.0003 });
    expect(recordTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        topic: 'unknown',
        unknown: true,
        ai: true,
        cost: 0.0003,
        tokens: 135,
      }),
    );
    expect((await call(query('password: secret-example'), '192.0.2.29')).status).toBe(400);
    expect(network).toHaveBeenCalledTimes(1);
    await chatAdmin('delete', { id: auth.conversationId });
  });
});

describe('Archive rights and moderation', () => {
  it('holds the original archive deadline and suppresses expired and deleted replies', async () => {
    const kv = new LocalKV();
    const store = await ChatStore.create(kv);
    const auth = proof();
    const start = auth.archiveStartedAt;
    await store.archive.start(auth, 'es', start);
    const turn = {
      question: 'Test',
      answer: 'Answer',
      at: start,
      topic: 'projects',
      mode: 'mock' as const,
      unknown: false,
    };
    await store.archive.append(auth, 'es', turn, start + day);
    expect((await store.archive.list(start + day))[0].expiresAt).toBe(start + RETENTION);
    expect(await store.archive.list(start + RETENTION)).toEqual([]);
    await expect(store.archive.read(auth.conversationId, start + RETENTION)).rejects.toThrow();
    await store.archive.delete(auth.conversationId, auth.deleteToken, start + day * 2);
    await expect(store.archive.append(auth, 'es', turn, start + day * 2)).rejects.toThrow();
    expect(JSON.stringify(await kv.list('chat:conversation:'))).not.toContain('Answer');
    kv.close();
  });

  it('extends manual network blocks without resetting provider cost and handles shared networks', async () => {
    const kv = new LocalKV();
    const store = await ChatStore.create(kv);
    const now = Date.now();
    const id = store.sign('ip:192.0.2.55');
    await store.moderation.warn(id, { strikes: 4, banHours: 24, perDay: 40, perMinute: 8 }, now);
    await store.reserveAi(1, now);
    await store.moderation.block({ id, reason: 'Review', hours: 48 }, now);
    await store.moderation.block({ id, reason: 'Review continued', hours: 1 }, now);
    expect((await store.moderation.status(id, now + day)).active).toBe(true);
    await store.moderation.unblock(id);
    expect((await store.moderation.status(id)).strikes).toBe(0);
    expect(await store.spent(now)).toBe(0.004);
    kv.close();
  });

  it('allows only the configured mailto and filters synthetic private details', () => {
    expect(isAllowedHref('mailto:test@example.org', 'test@example.org')).toBe(true);
    expect(isAllowedHref('mailto:abrunetl@kadvora.com', 'test@example.org')).toBe(false);
    expect(isAllowedHref('mailto:test@example.org?body=private', 'test@example.org')).toBe(false);
    expect(isSensitive('contraseña: ejemplo')).toBe(true);
    expect(isSensitive('Me han diagnosticado un problema de salud')).toBe(true);
    expect(redactPersonalData('Visita https://example.org/?test=private')).not.toContain('private');
  });
});
describe('Changes during a question', () => {
  const updateSettings = async (delta: Partial<ReturnType<typeof defaultSettings>>) => {
    const next = { ...defaultSettings(), ...delta };
    await getKV().set('settings', [{ settings: next }]);
    return next;
  };

  afterEach(async () => {
    await getKV().delete('settings');
  });

  it('refuses disabled requests without disabling erasure, review or appeal', async () => {
    const grant = proof();
    const id = '192.0.2.61';
    vi.stubEnv('CHAT_MODE', 'mock');
    const question = 'Cuéntame un chiste';
    const turn = await (await call({ ...query(question), ...grant, archive: true }, id)).json();
    const settings = await updateSettings({ chat: false, version: 1 });
    const post = (body: unknown, review = false) =>
      POST({
        request: new Request('http://localhost/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-chat-review': review ? '1' : '0' },
          body: JSON.stringify(body),
        }),
        locals: { settings, clientIp: id },
      } as APIContext);
    expect(await (await post(query('Hola'))).json()).toMatchObject({
      code: 'DISABLED',
      state: { enabled: false },
    });
    expect((await post({ action: 'appeal' })).status).toBe(200);
    expect(
      (
        await post(
          {
            locale: 'es',
            report: [{ question, answer: turn.reply, receipt: turn.receipt }],
            ...grant,
          },
          true,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await post({
          action: 'delete',
          conversationId: grant.conversationId,
          deleteToken: grant.deleteToken,
        })
      ).status,
    ).toBe(200);
  });

  it.each([
    { topic: 'locksonar', change: { hidden: ['locksonar'] } },
    { topic: 'engineering', change: { workflow: false } },
  ])(
    'drops stale $topic replies when visibility changes during classification',
    async ({ topic, change }) => {
      vi.stubEnv('CHAT_MODE', 'openrouter');
      vi.stubEnv('OPENROUTER_API_KEY', 'fake');
      vi.spyOn(console, 'info').mockImplementation(() => {});
      const network = vi.fn(async () => {
        await updateSettings({ version: 1, ...change });
        return Response.json({
          usage: { cost: 0 },
          choices: [{ message: { content: JSON.stringify({ topic }) } }],
        });
      });
      vi.stubGlobal('fetch', network);
      const result = await call(query('Me ayudas a entender esto?'), '192.0.2.62');
      expect(network).toHaveBeenCalledOnce();
      expect(result.status).toBe(409);
      expect(await result.text()).not.toMatch(/LockSonar|Forge|\/workflow\//i);
    },
  );

  it('falls back to local replies without a request when the budget is zero', async () => {
    vi.stubEnv('CHAT_MODE', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'fake');
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    const settings = await updateSettings({ version: 1, budget: 0 });
    const result = await POST({
      request: new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(query('¿Explica qué es Magento?')),
      }),
      locals: { clientIp: '192.0.2.63', settings },
    } as APIContext);
    expect(result.status).toBe(200);
    expect(recordTurn).toHaveBeenLastCalledWith(
      expect.objectContaining({ ai: false, limit: 'budget', outcome: 'local' }),
    );
    expect(network).not.toHaveBeenCalled();
  });

  it('keeps the conservative reservation and counts an error on a failed external classification', async () => {
    vi.stubEnv('CHAT_MODE', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'fake');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    const before = await budgetState();
    const result = await call(query('¿Puedes explicar Magento?'), '192.0.2.64');
    expect(result.status).toBe(200);
    expect((await budgetState()).spent - before.spent).toBeCloseTo(0.004);
    expect(recordTurn).toHaveBeenCalledWith(
      expect.objectContaining({ ai: true, error: true, cost: 0 }),
    );
  });

  it('does not contact the provider when the shared store fails', async () => {
    vi.stubEnv('CHAT_MODE', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'fake');
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    vi.spyOn(getKV(), 'update').mockRejectedValueOnce(new Error('Synthetic store failure'));
    const result = await call(query('¿Cómo trabajas?'), '192.0.2.65');
    expect(result.status).toBe(503);
    expect(await result.text()).not.toContain('Synthetic store failure');
    expect(network).not.toHaveBeenCalled();
  });
});

describe('Private archive metadata index', () => {
  it('lists recent and older conversations above a single KV page, without messages or credentials', async () => {
    const kv = new LocalKV();
    const store = await ChatStore.create(kv);
    const credentials = Array.from({ length: 251 }, () => proof());
    const turn = {
      question: 'private-input',
      answer: 'private-output',
      at: Date.now(),
      mode: 'mock' as const,
      topic: 'experience',
      unknown: false,
    };
    for (const grant of credentials) {
      await store.archive.start(grant, 'en');
      await store.archive.append(grant, 'en', turn);
    }
    const list = vi.spyOn(kv, 'list');
    const rows = await store.archive.list();
    expect(rows).toHaveLength(251);
    expect(list).toHaveBeenCalledWith('chat:index:', Infinity);
    expect(JSON.stringify(await kv.list('chat:index:', Infinity))).not.toMatch(
      /private-input|private-output|owner|messages|deleteToken/,
    );
    const id = credentials[0].conversationId;
    await store.archive.delete(id);
    expect(await kv.get('chat:index:' + id)).toBeUndefined();
    expect(await store.archive.list()).toHaveLength(250);
    kv.close();
  });

  it('withdrawal arriving before the first request prevents a delayed archive write', async () => {
    const kv = new LocalKV();
    const store = await ChatStore.create(kv);
    const grant = proof();
    await store.archive.delete(grant.conversationId, grant.deleteToken);
    const tombstone = await kv.get('chat:conversation:' + grant.conversationId);
    expect(tombstone).toHaveProperty('withdrawnAt');
    expect(tombstone).not.toHaveProperty('messages');
    expect(tombstone).not.toHaveProperty('owner');
    await expect(store.archive.start(grant, 'es')).rejects.toThrow('ARCHIVE_EXPIRED');
    expect(await store.archive.list()).toEqual([]);
    kv.close();
  });
});

describe('Administrative moderation policy', () => {
  it('applies the current strike threshold and ban length without publishing private reasons', async () => {
    vi.stubEnv('CHAT_MODE', 'mock');
    const settings = { ...defaultSettings(), strikes: 1, banHours: 2, perMinute: 2, perDay: 4 };
    const ip = '192.0.2.121';
    const ask = () =>
      POST({
        request: new Request('http://localhost/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(query('Give me a recipe')),
        }),
        locals: { settings, clientIp: ip },
      } as APIContext);
    const before = Date.now();
    const warning = await (await ask()).json();
    expect(warning.state).toMatchObject({
      blocked: true,
      strikes: 1,
      maxStrikes: 1,
      blockHours: 2,
      perMinute: 2,
      perDay: 4,
    });
    expect(warning.state.expiresAt).toBeGreaterThanOrEqual(before + 2 * 3600000);
    expect(warning.state.expiresAt).toBeLessThanOrEqual(Date.now() + 2 * 3600000);
    const id = (await getStore()).sign('ip:' + ip);
    await chatAdmin('block', { id, reason: 'Administrative detail', hours: 4 });
    const rejected = await ask();
    expect(rejected.status).toBe(403);
    expect(await rejected.text()).not.toContain('Administrative detail');
    const list = await chatAdmin('get');
    expect(list.blocks).toContainEqual(
      expect.objectContaining({ id, active: true, reason: 'Administrative detail' }),
    );
    await chatAdmin('unblock', { id });
  });

  it('removes all archive text and access metadata when permission is withdrawn in flight', async () => {
    const kv = new LocalKV();
    const store = await ChatStore.create(kv);
    const grant = proof();
    await store.archive.start(grant, 'en');
    await store.archive.delete(grant.conversationId, grant.deleteToken);
    await expect(
      store.archive.append(grant, 'en', {
        question: 'Private question',
        answer: 'Private answer',
        topic: 'portfolio',
        mode: 'mock',
        unknown: false,
        at: Date.now(),
      }),
    ).rejects.toMatchObject({ code: 'ARCHIVE_EXPIRED' });
    await expect(store.archive.start(grant, 'en')).rejects.toMatchObject({
      code: 'ARCHIVE_EXPIRED',
    });
    const tombstone = await kv.get('chat:conversation:' + grant.conversationId);
    expect(Object.keys(tombstone as object).sort()).toEqual([
      'consentVersion',
      'expiresAt',
      'withdrawnAt',
    ]);
    expect(await kv.get('chat:index:' + grant.conversationId)).toBeUndefined();
    kv.close();
  });
});

describe('Editorial retention modes', () => {
  function validatedInterest() {
    vi.stubEnv('CHAT_MODE', 'mock');
    vi.stubEnv('CHAT_REVIEW_MODE', 'interest');
    vi.stubEnv('PRIVACY_INTEREST_VALIDATED_ON', '2025-01-01');
    vi.stubEnv('PRIVACY_VERIFIED_ON', '2025-01-02');
  }

  it('keeps voluntary review until the current notice covers a dated assessment', async () => {
    validatedInterest();
    vi.stubEnv('PRIVACY_INTEREST_VALIDATED_ON', '2025-02-01');
    const status = await (await call(undefined, '192.0.2.130')).json();
    expect(status).toMatchObject({
      reviewMode: 'consent',
      archiveEnabled: true,
      consentVersion: NOTICE_VERSION,
    });
    vi.stubEnv('PRIVACY_INTEREST_VALIDATED_ON', '');
    expect((await (await call(undefined, '192.0.2.130')).json()).reviewMode).toBe('consent');
  });

  it('accepts an interest-based turn using the current notice and respects explicit opposition', async () => {
    validatedInterest();
    const ip = '192.0.2.131';
    const status = await (await call(undefined, ip)).json();
    expect(status).toMatchObject({ reviewMode: 'interest', archiveEnabled: true });
    expect(status.consentVersion).not.toBe(NOTICE_VERSION);
    const grant = { ...proof(), consentVersion: status.consentVersion };
    const turn = await (
      await call({ ...query('Hola desde 192.0.2.131'), archive: true, ...grant }, ip)
    ).json();
    expect(turn).toMatchObject({ ok: true, archived: true, state: { reviewMode: 'interest' } });
    const second = await (
      await call({ ...query('Sin revisión editorial'), archive: false }, ip)
    ).json();
    expect(second).toMatchObject({ ok: true, archived: false });
    const store = await getStore();
    const index = await getKV().get('chat:index:' + grant.conversationId);
    expect(index).toMatchObject({
      reviewMode: 'interest',
      count: 1,
      expiresAt: grant.archiveStartedAt + RETENTION,
    });
    const conversation = await getKV().get('chat:conversation:' + grant.conversationId);
    expect(JSON.stringify([index, conversation])).not.toContain('Sin revisión editorial');
    expect(JSON.stringify([index, conversation])).not.toContain(ip);
    expect(JSON.stringify([index, conversation])).not.toContain(store.sign('ip:' + ip));
    expect((await store.archive.read(grant.conversationId))[0].question).toBe('Hola desde [IP]');
    const remove = {
      action: 'delete',
      conversationId: grant.conversationId,
      deleteToken: grant.deleteToken,
    };
    expect((await call(remove, ip)).status).toBe(200);
    expect((await call({ ...query('Late message'), archive: true, ...grant }, ip)).status).toBe(
      409,
    );
    expect(await getKV().get('chat:index:' + grant.conversationId)).toBeUndefined();
  });

  it('does not reclassify voluntary archives or their old report receipts after a policy change', async () => {
    vi.stubEnv('CHAT_MODE', 'mock');
    vi.stubEnv('CHAT_REVIEW_MODE', 'consent');
    const ip = '192.0.2.132';
    const prior = proof();
    const question = 'Hola';
    const response = await (await call({ ...query(question), ...prior, archive: true }, ip)).json();
    expect(response.archived).toBe(true);
    validatedInterest();
    const status = await (await call(undefined, ip)).json();
    const attempt = { ...query(question), ...prior, archive: true };
    expect((await call(attempt, ip)).status).toBe(409);
    expect((await call({ ...attempt, consentVersion: status.consentVersion }, ip)).status).toBe(
      409,
    );
    const report = [{ question, answer: response.reply, receipt: response.receipt }];
    const review = { locale: 'es', report, ...proof(), consentVersion: status.consentVersion };
    expect((await call(review, ip, true)).status).toBe(400);
    expect(await getKV().get('chat:index:' + prior.conversationId)).toMatchObject({
      reviewMode: 'consent',
      count: 1,
    });
    await chatAdmin('delete', { id: prior.conversationId });
  });

  it('keeps erasure, appeals and ordinary chat available when review is disabled', async () => {
    vi.stubEnv('CHAT_MODE', 'mock');
    vi.stubEnv('CHAT_REVIEW_MODE', 'consent');
    const ip = '192.0.2.133';
    const grant = proof();
    const question = 'Give me a recipe';
    const turn = await (await call({ ...query(question), ...grant, archive: true }, ip)).json();
    vi.stubEnv('CHAT_REVIEW_MODE', 'off');
    const status = await (await call(undefined, ip)).json();
    expect(status).toMatchObject({ archiveEnabled: false, reviewMode: 'off', enabled: true });
    const archived = await call({ ...query('Hola'), ...grant, archive: true }, ip);
    expect(archived.status).toBe(409);
    const report = [{ question, answer: turn.reply, receipt: turn.receipt }];
    expect((await call({ report, locale: 'es', ...grant }, ip, true)).status).toBe(409);
    expect(
      (
        await call(
          { report, locale: 'es', ...grant, consentVersion: status.consentVersion },
          ip,
          true,
        )
      ).status,
    ).toBe(409);
    const ordinary = await (await call({ ...query('Hola'), archive: false }, ip)).json();
    expect(ordinary).toMatchObject({ ok: true, archived: false, state: { reviewMode: 'off' } });
    expect(ordinary).not.toHaveProperty('receipt');
    expect((await call({ action: 'appeal' }, ip)).status).toBe(200);
    expect(
      (
        await call(
          {
            action: 'delete',
            conversationId: grant.conversationId,
            deleteToken: grant.deleteToken,
          },
          ip,
        )
      ).status,
    ).toBe(200);
    expect(await getKV().get('chat:index:' + grant.conversationId)).toBeUndefined();
  });

  it('rejects late messages when review is disabled during classification', async () => {
    validatedInterest();
    const kv = new LocalKV();
    const store = await ChatStore.create(kv);
    const status = await (await call(undefined, '192.0.2.134')).json();
    const grant = { ...proof(), consentVersion: status.consentVersion };
    await store.archive.start(grant, 'en');
    vi.stubEnv('CHAT_REVIEW_MODE', 'off');
    const turn = {
      question: 'test',
      answer: 'test',
      topic: 'general',
      unknown: false,
      at: Date.now(),
      mode: 'mock' as const,
    };
    await expect(store.archive.append(grant, 'en', turn)).rejects.toThrow('ARCHIVE_EXPIRED');
    await expect(store.archive.report(grant, 'en', [turn])).rejects.toThrow('ARCHIVE_EXPIRED');
    expect(await store.archive.list()).toEqual([]);
    kv.close();
  });
});

describe('Review rotation and incident separation', () => {
  it('preserves the first 50 turns and signals a new credential before requesting more AI', async () => {
    vi.stubEnv('CHAT_MODE', 'mock');
    vi.stubEnv('CHAT_REVIEW_MODE', 'consent');
    const grant = proof();
    const store = await getStore();
    await store.archive.start(grant, 'es');
    for (let i = 0; i < 49; i++) {
      const full = await store.archive.append(grant, 'es', {
        at: Date.now(),
        question: 'Pregunta ' + i,
        answer: 'Respuesta ' + i,
        unknown: false,
        topic: 'site',
        mode: 'mock',
      });
      expect(full).toBe(false);
    }
    const ip = '192.0.2.140';
    const last = await (await call({ ...query('Hola'), ...grant, archive: true }, ip)).json();
    expect(last).toMatchObject({ ok: true, archived: true, archiveFull: true });
    vi.stubEnv('CHAT_MODE', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'fake');
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    const stale = await call({ ...query('¿Qué puedo preguntar?'), ...grant, archive: true }, ip);
    expect(stale.status).toBe(409);
    expect((await stale.json()).code).toBe('ARCHIVE_FULL');
    expect(network).not.toHaveBeenCalled();
    const next = proof();
    expect((await call({ ...query('Hola'), ...next, archive: true }, ip)).status).toBe(200);
    const turns = await store.archive.read(grant.conversationId);
    expect(turns).toHaveLength(50);
    expect(turns[0].question).toBe('Pregunta 0');
    expect(turns.at(-1)?.question).toBe('Hola');
    await store.archive.delete(grant.conversationId, grant.deleteToken);
    expect(await store.archive.read(next.conversationId)).toHaveLength(1);
    await store.archive.delete(next.conversationId, next.deleteToken);
  });

  it('keeps an appealed report limited to the exact selected turns', async () => {
    const kv = new LocalKV();
    const store = await ChatStore.create(kv);
    const original = proof();
    const separate = proof();
    const turn = {
      at: Date.now(),
      question: 'Private question',
      answer: 'Original',
      unknown: false,
      topic: 'site',
      mode: 'mock' as const,
    };
    const selected = { ...turn, question: 'Question for appeal' };
    const ref = 'c'.repeat(20);
    await store.archive.start(original, 'en');
    await store.archive.append(original, 'en', turn);
    await expect(store.archive.report(original, 'en', [selected], ref)).rejects.toThrow(
      'ARCHIVE_FULL',
    );
    expect(await store.archive.report(separate, 'en', [selected], ref)).toBe(true);
    await expect(store.archive.start(separate, 'en')).rejects.toThrow('ARCHIVE_FULL');
    await expect(store.archive.append(separate, 'en', turn)).rejects.toThrow('ARCHIVE_FULL');
    expect((await store.archive.read(separate.conversationId)).map((t) => t.question)).toEqual([
      selected.question,
    ]);
    expect(await kv.get('chat:index:' + original.conversationId)).not.toHaveProperty('ref');
    kv.close();
  });

  it('limits pre-request erasure markers, keeps a fixed deadline and expires the quota', async () => {
    const kv = new LocalKV();
    const store = await ChatStore.create(kv);
    const now = Date.now();
    const id = store.sign('ip:192.0.2.141');
    for (let i = 0; i < 10; i++) await store.moderation.allowWithdrawal(id, now);
    await expect(store.moderation.allowWithdrawal(id, now + 1)).rejects.toThrow('RATE_LIMITED');
    await store.moderation.allowWithdrawal(id, now + 60000);
    const grant = proof();
    await store.archive.delete(grant.conversationId, grant.deleteToken, now);
    await store.archive.delete(grant.conversationId, grant.deleteToken, now + day);
    expect(await kv.get('chat:conversation:' + grant.conversationId)).toEqual({
      withdrawnAt: now,
      expiresAt: now + RETENTION,
      consentVersion: NOTICE_VERSION,
    });
    kv.close();
  });

  it('classifies via Vertex AI Gemini Flash-Lite in Europe using IAM and settles exact token cost', async () => {
    vi.stubEnv('CHAT_MODE', 'vertex');
    vi.stubEnv('VERTEX_PROJECT_ID', '');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'demo-portfolio');
    vi.stubEnv('VERTEX_LOCATION', 'europe-southwest1');
    vi.stubEnv('VERTEX_MODEL', 'gemini-2.5-flash-lite');
    vi.spyOn(GoogleAuth.prototype, 'getAccessToken').mockResolvedValue('ya29.vertex-iam-token');

    const network = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({
        modelVersion: 'gemini-2.5-flash-lite-001',
        candidates: [
          {
            content: {
              parts: [
                { text: 'internal reasoning ignored', thought: true },
                { text: '{"topic":"locksonar.architecture"}' },
              ],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 500,
          candidatesTokenCount: 10,
          thoughtsTokenCount: 0,
          totalTokenCount: 510,
        },
      }),
    );
    vi.stubGlobal('fetch', network);

    expect(liveProvider()).toBe('vertex');
    const statusRes = await (await call(undefined, '192.0.2.155')).json();
    expect(statusRes).toMatchObject({ live: true, provider: 'vertex' });

    const settled: Array<[unknown, unknown, unknown]> = [];
    const result = await answer(
      { ...query('¿Cómo verifica firmas este módulo?'), project: 'locksonar' },
      () => (cost, tokens, model) => {
        settled.push([cost, tokens, model]);
      },
    );

    expect(result).toMatchObject({
      ok: true,
      mode: 'live',
      topic: 'locksonar.architecture',
      reply: expect.stringContaining('Ed25519'),
    });
    expect(network).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = network.mock.calls[0];
    expect(calledUrl).toBe(
      'https://europe-southwest1-aiplatform.googleapis.com/v1/projects/demo-portfolio/locations/europe-southwest1/publishers/google/models/gemini-2.5-flash-lite:generateContent',
    );
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ya29.vertex-iam-token');
    const body = JSON.parse(String(init.body));
    expect(body.generationConfig).toMatchObject({
      temperature: 0,
      maxOutputTokens: 4096,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingBudget: 0 },
    });
    expect(settled).toHaveLength(1);
    // 500 * $0.10/1M + 10 * $0.40/1M = $0.000054
    expect(Number(settled[0][0])).toBeCloseTo(0.000054, 8);
    expect(settled[0][1]).toBe(510);
    expect(settled[0][2]).toBe('gemini-2.5-flash-lite-001');
  });
});
