import { describe, it, expect } from 'vitest';
import { FirestoreKV, LocalKV, getKV } from '@/lib/admin/kv';
import {
  getSettings,
  saveSettings,
  defaultSettings,
  settingsSchema,
  unavailableSettings,
  history,
} from '@/lib/admin/settings';
import { settingsScope } from '@/lib/admin/scope';
import { getProjects, getProfile } from '@/lib/content/loader';
import { compileKnowledgeBase } from '@/lib/chat/knowledge';
import { answer } from '@/lib/chat/router';
import { getMetrics, recordTurn, recordLink, recordView } from '@/lib/admin/metrics';
import { thresholds } from '@/lib/admin/alerts';
import { ChatStore } from '@/lib/chat/store';

const localEmulator = !!process.env.FIRESTORE_EMULATOR_HOST?.match(/^127\.0\.0\.1:\d+$/);
it('purges expired local data on first use and throttles follow-up sweeps', async () => {
  const db = new LocalKV();
  try {
    await db.set('first', true, Date.now() - 1);
    db.cleanupIfDue();
    expect(await db.prune()).toBe(0);
    await db.set('second', true, Date.now() - 1);
    db.cleanupIfDue();
    expect(await db.get('second')).toBeUndefined();
    expect(await db.prune()).toBe(1);
  } finally {
    db.close();
  }
});

for (const engine of ['sqlite', 'firestore']) {
  describe.skipIf(engine === 'firestore' && !localEmulator)(engine, () => {
    it('serializes competing writes, isolates prefixes, expires immediately and purges', async () => {
      const db =
        engine === 'sqlite'
          ? new LocalKV()
          : new FirestoreKV('demo-portfolio', 'test' + Date.now());
      try {
        await Promise.all(
          Array.from({ length: 4 }, () => db.update<number>('key:counter', (v) => (v ?? 0) + 1)),
        );
        expect(await db.get('key:counter')).toBe(4);
        await db.set('key:deleted', true);
        await db.delete('key:deleted');
        await db.set('key:expired', true, Date.now() - 1);
        await db.update(
          'key:old',
          () => ({ until: Date.now() - 2 }),
          (v) => v.until,
        );
        await db.set('other:key', false);
        expect(await db.list('key:')).toEqual([{ key: 'key:counter', value: 4 }]);
        expect(await db.get('key:expired')).toBeUndefined();
        expect(await db.prune()).toBe(2);
        const [first, second] = await Promise.all([ChatStore.create(db), ChatStore.create(db)]);
        expect(first.sign('test')).toEqual(second.sign('test'));
        const reservations = await Promise.all([first.reserveAi(0.004), second.reserveAi(0.004)]);
        expect(reservations.filter(Boolean)).toHaveLength(1);
        await reservations.find(Boolean)?.(0.001);
        expect(await first.spent()).toBe(0.001);
        const proof = {
          conversationId: crypto.randomUUID(),
          deleteToken: crypto.randomUUID(),
          consentVersion: 'review-v1',
          archiveStartedAt: Date.now(),
        };
        await first.archive.start(proof, 'es');
        await first.archive.append(proof, 'es', {
          question: 'example',
          answer: 'yes',
          topic: 'general',
          mode: 'mock',
          unknown: false,
          at: Date.now(),
        });
        const list = await db.list('chat:index:', 100, { before: '' });
        expect(list).toHaveLength(1);
        expect(JSON.stringify(list)).not.toContain('example');
        expect(await second.archive.read(proof.conversationId)).toHaveLength(1);
        await second.archive.delete(proof.conversationId, proof.deleteToken);
        expect(await db.list('chat:index:', 100, { before: '' })).toHaveLength(0);
      } finally {
        await db.close();
      }
    }, 90000);
  });
}
it('guards updates with versions and restores a previous revision without rewriting it', async () => {
  const initial = await getSettings();
  const saved = await saveSettings('test', { ...initial, jobs: false, hidden: initial.order });
  expect(saved.version).toBe(1);
  await expect(saveSettings('test', { ...initial, chat: false })).rejects.toThrow();
  const restored = await saveSettings('test', undefined, 0);
  expect(restored).toEqual({ ...initial, version: 2 });
  expect((await history()).map((r) => r.version)).toEqual([2, 1, 0]);
});
it('normalizes and restores old revisions without weakening writes or rewriting history', async () => {
  const kv = getKV();
  const original = await kv.get('settings');
  const defaults = defaultSettings();
  expect(defaults.workflow).toBe(true);
  expect(unavailableSettings().workflow).toBe(false);
  const retired = 'kadvora-project-manager';
  const order = [retired, ...defaults.order.toReversed()];
  const legacy = { ...defaults, workflow: undefined, order };
  const old = [
    { settings: { ...legacy, version: 5, hidden: order } },
    { settings: { ...legacy, version: 4, hidden: [retired, 'locksonar'] } },
  ];
  try {
    await kv.set('settings', old);
    const empty = await getSettings();
    expect(empty).toMatchObject({
      version: 5,
      workflow: false,
      order: order.slice(1),
      hidden: order.slice(1),
    });
    await expect(saveSettings('test', { ...empty, workflow: undefined })).rejects.toThrow();
    expect(await saveSettings('test', empty)).toEqual(empty);
    expect(await saveSettings('test', undefined, 5, 5)).toEqual(empty);
    expect(await kv.get('settings')).toStrictEqual(JSON.parse(JSON.stringify(old)));
    const visible = await saveSettings('test', undefined, 4, 5);
    expect(visible).toMatchObject({
      version: 6,
      workflow: true,
      order: order.slice(1),
      hidden: ['locksonar'],
    });
    expect(await saveSettings('test', undefined, 5, 6)).toEqual({ ...empty, version: 7 });
    expect((await history()).map(({ version }) => version)).toEqual([7, 6, 5, 4]);
    const enabled = await saveSettings('test', { ...empty, version: 7, workflow: true });
    expect(await getSettings()).toEqual({ ...empty, version: 8, workflow: true });
    expect((await history())[0].detail).toBe('workflow');
    expect(enabled.hidden).toEqual(enabled.order);
  } finally {
    if (original === undefined) await kv.delete('settings');
    else await kv.set('settings', original);
  }
});

it('rejects unknown hosts, invalid contacts and incoherent limits', () => {
  for (const change of [
    { email: 'me@example.com\nCc:user' },
    { linkedin: 'https://linkedin.com@evil.example/in/user' },
    { github: 'https://github.com.evil.example/org' },
    { personalGithub: 'javascript:void(0)' },
    { budget: -1 },
    { perDay: 1 },
    { hidden: ['fake'] },
    { chat: 1 },
    { workflow: undefined },
    { workflow: null },
    { workflow: 'true' },
  ]) {
    expect(settingsSchema.safeParse({ ...defaultSettings(), ...change }).success).toBe(false);
  }
});
it('isolates rendering, profile, knowledge and classification in concurrent scopes', async () => {
  const settings = defaultSettings();
  const empty = {
    ...settings,
    hidden: settings.order,
    jobs: false,
    freelance: false,
    workflow: false,
    email: 'owner@example.org',
  };
  await Promise.all(
    [empty, settings, empty].map((s) =>
      settingsScope.run(s, async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        expect(getProfile().links.email).toBe(s.email);
        const hidden = s === empty;
        expect(getProjects().length === 0).toBe(hidden);
        for (const locale of ['es', 'en'] as const) {
          const knowledge = compileKnowledgeBase(locale).text;
          expect(/LockSonar|Kadvora Portfolio/i.test(knowledge)).toBe(!hidden);
          for (const content of [
            'Who is Alberto?',
            'development process',
            'AI apps',
            'email',
            'projects',
            'rates',
            'LockSonar',
            'Kadvora Portfolio',
            'Kadvora Forge',
          ]) {
            const response = await answer(
              { locale, messages: [{ role: 'user', content }] },
              () => undefined,
            );
            if (hidden)
              expect(JSON.stringify(response)).not.toMatch(
                /locksonar|kadvora.portfolio|forge|\/workflow\/|abrunetl@kadvora|\/projects\//i,
              );
          }
        }
      }),
    ),
  );
});
it('reports only fixed aggregate dimensions and independent budget levels', async () => {
  await recordView('/es/projects/locksonar/');
  await recordLink('linkedin');
  await recordTurn({
    topic: 'visitor@example.com',
    unknown: true,
    ai: false,
    cost: 0,
    tokens: 0,
    latencyMs: 5,
    newChat: true,
    error: false,
  });
  const summary = await getMetrics(0.8);
  expect(summary.days).toHaveLength(30);
  expect(summary.links.linkedin).toBe(1);
  expect(JSON.stringify(summary)).not.toContain('visitor');
  expect(thresholds(0.8, 1)).toEqual([50, 80]);
  expect(thresholds(0, 0)).toEqual([]);
});
