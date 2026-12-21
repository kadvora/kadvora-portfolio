import { getKV } from './kv';
import { catalog, baseProfile } from '../content/loader';
import { expertiseChoices } from '../chat/expertise';
import type { ChatFailure } from '../chat/router';

const dayMs = 86_400_000;
const dayFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' });
const dateKey = (now: number) => dayFormatter.format(now);
type Counts = Record<string, number>;
function emptyDay(date: string) {
  return {
    date,
    views: 0,
    clicks: 0,
    chats: 0,
    questions: 0,
    local: 0,
    ai: 0,
    unknown: 0,
    errors: 0,
    incidents: {} as Partial<Record<ChatFailure, { count: number; lastAt: number }>>,
    externalAnswers: 0,
    localFallbacks: 0,
    interrupted: 0,
    interruptedAI: 0,
    cost: 0,
    tokens: 0,
    latencyMs: 0,
    model: '',
    providerAt: 0,
    providerFailed: false,
    topics: {} as Counts,
    routes: {} as Counts,
    links: {} as Counts,
  };
}
type Daily = ReturnType<typeof emptyDay>;
export type Turn = {
  topic: string;
  unknown: boolean;
  ai: boolean;
  cost: number;
  tokens: number;
  latencyMs: number;
  newChat: boolean;
  error: boolean;
  failure?: ChatFailure;
  outcome?: 'local' | 'external' | 'fallback' | 'interrupted';
  model?: string;
};
const knownTopics = new Set([
  'identity',
  'experience',
  'languages',
  'education',
  'stack',
  'automation',
  'projects',
  'contact',
  'rates',
  'workflow',
  'unknown',
  'incidents',
  'liveMedia',
  'unrelated',
  'site',
  'greeting',
  'portfolio',
  'general',
  'policy',
  'scope',
  'error',
  ...baseProfile.automations.map((_, i) => 'example' + i),
  ...expertiseChoices,
  ...catalog.map((p) => p.slug),
]);
const count = (c: Counts, k: string, amount = 1) => {
  c[k] = (c[k] ?? 0) + amount;
};
async function record(fn: (d: Daily) => void) {
  const at = Date.now(),
    date = dateKey(at);
  try {
    await getKV().update<Daily>(
      'daily:' + date,
      (old) => {
        const row = old ?? emptyDay(date);
        fn(row);
        return row;
      },
      at + 90 * dayMs,
    );
  } catch {
    console.warn('Aggregate metric unavailable');
  }
}
export async function recordTurn(turn: Turn) {
  const subject = turn.topic?.split('.')[0];
  const topic = knownTopics.has(turn.topic)
    ? turn.topic
    : knownTopics.has(subject)
      ? subject
      : 'other';
  await record((d) => {
    d.chats += Number(turn.newChat);
    d.questions++;
    if (turn.ai) {
      d.ai++;
      d.providerAt = Date.now();
      d.providerFailed = turn.error;
    } else d.local++;
    if (turn.outcome === 'external') d.externalAnswers = (d.externalAnswers ?? 0) + 1;
    if (turn.outcome === 'fallback') d.localFallbacks = (d.localFallbacks ?? 0) + 1;
    if (turn.outcome === 'interrupted') {
      d.interrupted = (d.interrupted ?? 0) + 1;
      if (turn.ai) d.interruptedAI = (d.interruptedAI ?? 0) + 1;
    }
    if (turn.error) {
      d.errors++;
      const code = turn.failure ?? 'processing';
      d.incidents ??= {};
      const previous = d.incidents[code];
      d.incidents[code] = { count: (previous?.count ?? 0) + 1, lastAt: Date.now() };
    }
    if (turn.unknown) d.unknown++;
    if (turn.model && /^[\w./:-]{1,120}$/.test(turn.model)) d.model = turn.model;
    d.cost += turn.cost || 0;
    d.tokens += turn.tokens || 0;
    d.latencyMs += turn.latencyMs || 0;
    count(d.topics, topic);
  });
}
export function recordView(path: string) {
  const [, lang, section, slug] = path.split('/');
  const route =
    section === 'projects' && slug && catalog.some((p) => p.slug === slug)
      ? lang + '/' + slug
      : lang + '/' + (section || 'home');
  return record((d) => {
    d.views++;
    count(d.routes, route);
  });
}
export const linkKinds = ['email', 'github', 'linkedin', 'demo', 'packagist'] as const;
export function recordLink(kind: (typeof linkKinds)[number]) {
  return record((d) => {
    d.clicks++;
    count(d.links, kind);
  });
}

export async function getMetrics(spent: number) {
  const rows = await getKV().list<Daily>('daily:', 30);
  const map = new Map(rows.map(({ value }) => [value.date, value]));
  const topics: Counts = {},
    routes: Counts = {},
    links: Counts = {};
  let model = '';
  let providerAt = 0;
  let providerFailed = false;
  const days = Array.from({ length: 30 }, (_, i) => {
    const date = new Date(Date.parse(dateKey(Date.now())) - (29 - i) * dayMs)
      .toISOString()
      .slice(0, 10);
    const { topics: t, routes: r, links: l, model: m, ...day } = map.get(date) ?? emptyDay(date);
    if (m) model = m;
    if (day.providerAt) {
      providerAt = day.providerAt;
      providerFailed = day.providerFailed;
    }
    for (const [target, source] of [
      [topics, t],
      [routes, r],
      [links, l],
    ])
      for (const [k, v] of Object.entries(source)) count(target, k, v);
    return {
      ...day,
      topics: t,
      routes: r,
      links: l,
      latencyMs: day.questions ? Math.round(day.latencyMs / day.questions) : 0,
    };
  });
  return {
    days,
    topics,
    routes,
    links,
    exampleLabels: Object.fromEntries(
      baseProfile.automations.map((example, i) => ['example' + i, example.title.es]),
    ),
    spent,
    providerAt,
    providerFailed,
    model: model || 'Sin consultas al proveedor',
  };
}
