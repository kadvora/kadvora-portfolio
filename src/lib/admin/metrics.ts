import { getKV } from './kv';
import { catalog, baseProfile } from '../content/loader';
import { expertiseChoices } from '../chat/expertise';
import type { ChatFailure } from '../chat/router';

const dayMs = 86_400_000;
const dayFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' });
const dateKey = (now: number) => dayFormatter.format(now);
type Counts = Record<string, number>;
function details() {
  return {
    actions: {} as Counts,
    languages: {} as Counts,
    sources: {} as Counts,
    questionLanguages: {} as Counts,
    rejected: 0,
    blocked: 0,
    quota: 0,
    budget: 0,
    direct: 0,
    settled: 0,
    settledCost: 0,
    localMs: 0,
    localSamples: 0,
    aiMs: 0,
    aiSamples: 0,
  };
}
export type MetricDetails = ReturnType<typeof details>;

function emptyDay(date: string) {
  return {
    date,
    detail: undefined as MetricDetails | undefined,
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
  language?: 'es' | 'en';
  limit?: import('../chat/store').AiLimit;
  settled?: boolean;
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
  'engineering',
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
// Independent of the store. A cold start or a different replica cannot report this observation.
let lossAt = 0;
let throttledAt = 0;
// Bound unauthenticated analytics writes without retaining addresses or visitor keys.
export function writeLimit(max: number) {
  let second = 0,
    writes = 0;
  return () => {
    const now = Math.floor(Date.now() / 1000);
    if (now !== second) {
      second = now;
      writes = 0;
    }
    if (++writes <= max) return true;
    throttledAt = Date.now();
    return false;
  };
}
const acceptRejection = writeLimit(10);
function noteMetricLoss() {
  lossAt = Date.now();
}
async function record(fn: (d: Daily, detail: MetricDetails) => void) {
  const at = Date.now(),
    date = dateKey(at);
  try {
    await getKV().update<Daily>(
      'daily:' + date,
      (old) => {
        const row = old ?? emptyDay(date);
        row.detail = { ...details(), ...row.detail };
        fn(row, row.detail);
        return row;
      },
      at + 90 * dayMs,
    );
  } catch {
    noteMetricLoss();
    console.warn('Aggregate metric unavailable');
  }
}
export function recordRejection(reason: 'blocked' | 'rejected') {
  if (!acceptRejection()) return;
  return record((_, detail) => {
    detail[reason]++;
  });
}
export async function recordTurn(turn: Turn) {
  const subject = turn.topic?.split('.')[0];
  const topic = knownTopics.has(turn.topic)
    ? turn.topic
    : knownTopics.has(subject)
      ? subject
      : 'other';
  await record((d, detail) => {
    if (turn.language) count(detail.questionLanguages, turn.language);
    if (turn.outcome === 'local') detail[turn.limit ?? 'direct']++;
    if (turn.ai && turn.settled) {
      detail.settled++;
      detail.settledCost += turn.cost;
    }
    if (!turn.error && turn.outcome !== 'interrupted') {
      detail[turn.ai ? 'aiSamples' : 'localSamples']++;
      detail[turn.ai ? 'aiMs' : 'localMs'] += turn.latencyMs;
    }
    d.chats += Number(turn.newChat);
    d.questions++;
    if (turn.ai) {
      d.ai++;
      if (turn.failure !== 'cancelled' && turn.outcome !== 'interrupted') {
        d.providerAt = Date.now();
        d.providerFailed = turn.error;
      }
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
    if (topic !== 'error') count(d.topics, topic);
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

export function recordAction(language: 'es' | 'en', source: string, kind: string, slug?: string) {
  return record((d, detail) => {
    d.clicks++;
    const channel =
      kind === 'github' && (source === 'hero' || source === 'contact') ? 'personal' : kind;
    count(d.links, channel);
    const group = slug
      ? 'project/' + slug
      : kind === 'talk' || kind === 'projects'
        ? 'cta'
        : source === 'hero' ||
            source === 'contact' ||
            (source === 'chat' && (kind === 'email' || kind === 'linkedin'))
          ? 'profile'
          : 'other';
    count(detail.actions, group + ':' + channel);
    count(detail.sources, group + ':' + source);
    count(detail.languages, group + ':' + language);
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
  const today = Date.parse(dateKey(Date.now()));
  const days = Array.from({ length: 30 }, (_, i) => {
    const date = new Date(today - (29 - i) * dayMs).toISOString().slice(0, 10);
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
      recorded: map.has(date),
      topics: t,
      routes: r,
      links: l,
      latencyMs: day.questions ? Math.round(day.latencyMs / day.questions) : 0,
    };
  });
  return {
    days,
    lossAt,
    throttledAt,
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
