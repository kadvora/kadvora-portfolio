import { boundedText, clientOrigin } from '@/lib/admin/request';
import type { APIContext, APIRoute } from 'astro';
import { z } from 'zod';
import { recordRejection, recordTurn, type Turn } from '@/lib/admin/metrics';
import { getSettings, type Settings } from '@/lib/admin/settings';
import {
  archivePolicy,
  requireArchiveVersion,
  RETENTION,
  MAX_TURNS,
  type ArchiveTurn,
} from '@/lib/chat/archive';
import {
  ArchiveProofSchema,
  ChatRequestSchema,
  ChatSuccessResponseSchema,
  ReviewTurnSchema,
  MAX_MESSAGE_CHARS,
  isSensitive,
  redactPersonalData,
  type ChatRequest,
  type ChatStatus,
} from '@/lib/chat/contract';
import { ChatIssue } from '@/lib/chat/moderation';
import { answer, liveMode, liveProvider } from '@/lib/chat/router';
import { clientIp, getStore, validCost, type ChatStore } from '@/lib/chat/store';
import { ActiveLocaleSchema } from '@/lib/schemas/content';

export const prerender = false;
const review = ArchiveProofSchema.extend({
  report: z.array(ReviewTurnSchema).min(1).max(MAX_TURNS),
  appealRef: z
    .string()
    .regex(/^[0-9a-f]{20}$/)
    .optional(),
  locale: ActiveLocaleSchema,
}).strict();
const rights = z.discriminatedUnion('action', [
  ArchiveProofSchema.pick({ conversationId: true, deleteToken: true })
    .extend({ action: z.literal('delete') })
    .strict(),
  z.object({ action: z.literal('appeal') }).strict(),
]);

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

const invalid = () =>
  json({ ok: false, code: 'BAD_REQUEST', message: 'Invalid request.', status: 400 }, 400);
const unavailable = () =>
  json({ ok: false, code: 'UPSTREAM_UNAVAILABLE', message: 'Unavailable.', status: 503 }, 503);

async function readJson(request: Request, limit: number): Promise<unknown> {
  const text = await boundedText(request, limit);
  try {
    return text ? JSON.parse(text) : undefined;
  } catch {
    return;
  }
}

async function visitor(context: APIContext) {
  const ip =
    context.locals?.clientIp ||
    (import.meta.env.DEV &&
      clientIp(
        context.clientAddress,
        context.request.headers,
        process.env.CHAT_TRUST_PROXY === '1',
      ));
  if (!ip) throw new ChatIssue('INVALID');
  const store = await getStore();
  const settings = context.locals?.settings ?? (await getSettings());
  return { store, settings, id: store.sign('ip:' + ip) };
}

type Visitor = Awaited<ReturnType<typeof visitor>>;

async function state({ id, store, settings }: Visitor): Promise<ChatStatus> {
  const block = await store.moderation.status(id);
  return {
    strikes: block.strikes,
    expiresAt: block.expiresAt,
    blocked: block.active,
    ref: block.ref,
    maxStrikes: settings.strikes,
    blockHours: settings.banHours,
    perMinute: settings.perMinute,
    perDay: settings.perDay,
    enabled: settings.chat,
    live: settings.chat && liveMode(),
    ...(settings.chat && liveProvider() ? { provider: liveProvider() } : {}),
    ...archivePolicy(),
  };
}

function receipt(
  store: ChatStore,
  question: string,
  reply: string,
  at: number,
  mode: 'live' | 'mock',
  version: string,
) {
  const tag = mode === 'live' ? 'l' : 'm';
  return (
    at + '.' + tag + '.' + store.sign(JSON.stringify(['turn', version, at, tag, question, reply]))
  );
}

async function reportTurns(data: z.infer<typeof review>, { store, id }: Visitor) {
  const version = requireArchiveVersion(data);
  const now = Date.now();
  const messages = data.report.map(({ question, answer, receipt: signature }): ArchiveTurn => {
    const [stamp, tag] = signature.split('.');
    const at = Number(stamp);
    const mode = tag === 'l' ? 'live' : 'mock';
    if (
      at > now ||
      now - at >= RETENTION ||
      signature !== receipt(store, question, answer, at, mode, version)
    )
      throw new ChatIssue('INVALID');
    return { question, answer, at, mode, topic: 'review', unknown: false };
  });
  // A shared network can have an outstanding appeal. Never infer that a
  // voluntary editorial report should be attached to it from the IP alone.
  if (data.appealRef && data.appealRef !== (await store.moderation.status(id)).ref) {
    throw new ChatIssue('INVALID');
  }
  await store.moderation.allowReport(id);
  return store.archive.report(data, data.locale, messages, data.appealRef);
}

async function revalidate(snapshot: Settings) {
  const current = await getSettings();
  if (!current.chat || current.version !== snapshot.version) throw new ChatIssue('STALE');
}

async function respond(data: ChatRequest, visitor: Visitor, signal: AbortSignal) {
  const { settings, store, id } = visitor;
  const blocked = async () =>
    json(
      { ok: false, code: settings.chat ? 'BLOCKED' : 'DISABLED', state: await state(visitor) },
      403,
    );
  if (!settings.chat) return blocked();
  if ((await store.moderation.status(id)).active) {
    await recordRejection('blocked');
    return blocked();
  }
  const raw = data.messages.at(-1)!.content;
  if (isSensitive(raw)) return invalid();
  const question = redactPersonalData(raw);
  if (!question.trim() || question.length > MAX_MESSAGE_CHARS) return invalid();
  const proof = data.archive ? ArchiveProofSchema.parse(data) : undefined;
  if (proof) requireArchiveVersion(proof);
  try {
    await store.moderation.allowMessage(
      id,
      settings,
      data.requestId && store.sign('request:' + data.requestId),
    );
  } catch (error) {
    if (error instanceof ChatIssue && error.code === 'RATE_LIMITED')
      await recordRejection('rejected');
    throw error;
  }
  if (proof) await store.archive.start(proof, data.locale);

  const at = Date.now();
  let providerError = false;
  let localFallback = false;
  const metric: Turn = {
    topic: 'error',
    language: data.locale,
    unknown: false,
    ai: false,
    cost: 0,
    tokens: 0,
    latencyMs: 0,
    newChat: data.newChat ?? data.messages.length === 1,
    error: true,
    outcome: 'interrupted',
  };
  try {
    // Whitelist the only fields the router may use. A prior transcript, a
    // consent credential or a report is never part of a classification request.
    const result = await answer(
      {
        locale: data.locale,
        project: data.project,
        messages: [{ role: 'user', content: question }],
      },
      async () => {
        await revalidate(settings);
        const settle = await store.reserveAi(settings.budget, Date.now(), (reason) => {
          metric.limit = reason;
        });
        if (!settle) return;
        metric.ai = true;
        providerError = true;
        return async (cost: unknown, tokens?: number, model?: string) => {
          if (validCost(cost)) {
            metric.cost = cost;
            providerError = false;
          } else {
            metric.failure = 'missing_usage';
          }
          if (tokens !== undefined && Number.isSafeInteger(tokens) && tokens >= 0)
            metric.tokens = tokens;
          if (model && /^[a-zA-Z0-9_.:/-]{1,120}$/.test(model)) metric.model = model;
          try {
            await settle(cost);
            metric.settled = validCost(cost);
          } catch {
            metric.failure = 'accounting';
            providerError = true;
          }
        };
      },
      signal,
      (code) => {
        localFallback = true;
        if (metric.failure !== 'accounting') metric.failure = code;
      },
    );
    if (!result.ok) return json(result, result.status);
    const checked = ChatSuccessResponseSchema.parse(result);
    if (isSensitive(checked.reply)) return unavailable();
    await revalidate(settings);
    if ((await store.moderation.status(id)).active) return blocked();
    if (checked.outOfScope) await store.moderation.warn(id, settings);
    const topic = checked.topic ?? checked.project ?? (checked.outOfScope ? 'scope' : 'portfolio');
    const unknown = checked.unknown ?? topic === 'unknown';
    let archiveFull = false;
    if (proof) {
      archiveFull = await store.archive.append(proof, data.locale, {
        question,
        answer: checked.reply,
        at,
        topic,
        unknown,
        mode: checked.mode,
        usage: {
          external: metric.ai,
          model: metric.model,
          cost: providerError ? undefined : metric.cost,
          tokens: metric.tokens || undefined,
        },
      });
    }
    const status = await state(visitor);
    Object.assign(metric, {
      topic,
      unknown,
      error: providerError || !!metric.failure || (metric.ai && checked.mode === 'mock'),
      outcome: !metric.ai ? 'local' : localFallback ? 'fallback' : 'external',
    });
    return json({
      ...checked,
      state: status,
      archived: !!proof,
      archiveFull,
      receipt: status.archiveEnabled
        ? receipt(store, question, checked.reply, at, checked.mode, status.consentVersion)
        : undefined,
    });
  } finally {
    metric.latencyMs = Date.now() - at;
    // Counter failures must not retry a paid turn or write any message into a log.
    await recordTurn(metric).catch(() => undefined);
  }
}

export const GET: APIRoute = async (context) => {
  try {
    return json(await state(await visitor(context)));
  } catch (error) {
    return error instanceof ChatIssue ? invalid() : unavailable();
  }
};

export const POST: APIRoute = async (context) => {
  const { request } = context;
  const origin = request.headers.get('origin');
  if (
    (origin && origin !== clientOrigin(request, context.locals?.originHost)) ||
    !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')
  )
    return invalid();

  const reporting = request.headers.get('x-chat-review') === '1';
  const body = await readJson(request, reporting ? 360_000 : 8192);
  const parsed = reporting ? review.safeParse(body) : rights.or(ChatRequestSchema).safeParse(body);
  if (!parsed.success) return invalid();

  try {
    const current = await visitor(context);
    const { store, id } = current;
    const data = parsed.data;
    let archiveFull: boolean | undefined;
    if ('report' in data) {
      archiveFull = await reportTurns(data, current);
    } else if ('action' in data) {
      if (data.action === 'delete') {
        await store.moderation.allowWithdrawal(id);
        await store.archive.delete(data.conversationId, data.deleteToken);
      } else await store.moderation.appeal(id);
    } else {
      const response = await respond(data, current, request.signal);
      if (response.ok) await revalidate(current.settings);
      return response;
    }
    const status = await state(current);
    return json({ ok: true, state: status, ref: status.ref, archiveFull });
  } catch (error) {
    if (error instanceof ChatIssue) {
      if (error.code === 'INVALID') return invalid();
      if (error.code === 'RATE_LIMITED')
        return json(
          { ok: false, code: error.code, status: 429, message: 'Too many requests.' },
          429,
        );
      try {
        const current = await visitor(context);
        return json(
          {
            ok: false,
            code: error.code,
            status: 409,
            state: await state({ ...current, settings: await getSettings() }),
          },
          409,
        );
      } catch {
        return unavailable();
      }
    }
    return unavailable();
  }
};
