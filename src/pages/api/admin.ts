import { boundedText } from '@/lib/admin/request';
import type { APIRoute } from 'astro';
import { z } from 'zod';
import {
  authorize,
  isAdminHost,
  isLocalModeEnabled,
  validateCsrfAndPostHeaders,
} from '@/lib/admin/auth';
import { catalog } from '@/lib/content/loader';
import { Conflict, getSettings, saveSettings, history } from '@/lib/admin/settings';
import { getKV } from '@/lib/admin/kv';
import { getMetrics } from '@/lib/admin/metrics';
import {
  thresholds,
  budgetMessage,
  smtpReady,
  type Maintenance,
  type MailObservation,
} from '@/lib/admin/alerts';
import { chatAdmin, budgetState, withinCycleLimit } from '@/lib/chat/store';
import { ChatIssue } from '@/lib/chat/moderation';
import { configuredModel, liveProvider } from '@/lib/chat/router';
import { randomUUID } from 'node:crypto';

export const prerender = false;
const actions = z.enum([
  'login',
  'logout',
  'save',
  'restore',
  'block',
  'unblock',
  'read',
  'delete',
  'review',
]);
const messages = {
  locked: 'Límite de acceso alcanzado',
  login: 'Inicio de sesión',
  logout: 'Cierre de sesión',
  block: 'Bloqueo temporal',
  unblock: 'Retirada de bloqueo o avisos',
  review: 'Revisión de conversación',
  read: 'Consulta de conversación',
  delete: 'Supresión de conversación',
};
type Event = { at: number; actor: string; action: string; detail: string };
function error(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}
async function audit(actor: string, action: keyof typeof messages, detail = '') {
  const at = Date.now();
  await getKV().set<Event>(
    'audit:' + at + ':' + randomUUID(),
    { at, actor, action: messages[action], detail },
    at + 90 * 86_400_000,
  );
}
type Overview = Awaited<
  ReturnType<typeof import('@/lib/chat/archive').Archive.prototype.list>
>[number];
type Block = Awaited<
  ReturnType<typeof import('@/lib/chat/moderation').Moderation.prototype.list>
>[number];
export async function pageOf<T extends { id: string; expiresAt: number }>(
  prefix: 'chat:index:' | 'chat:block:',
  before = '',
) {
  if (
    before &&
    (!/^\d{13}:chat:(?:index|block):[a-f0-9-]{36,64}$/.test(before) ||
      !before.startsWith(prefix, 14))
  )
    throw new SyntaxError();
  const rows = await getKV().list<Omit<T, 'id'>>(prefix, 101, { before });
  const visible = rows.slice(0, 100);
  const items = visible.map(({ key, value }) => ({ id: key.slice(prefix.length), ...value }));
  const last = visible.at(-1);
  return { items, cursor: rows.length > 100 && last ? last.value.expiresAt + ':' + last.key : '' };
}
async function dashboard() {
  const [settings, chat, changes, events, blocks, conversations, maintenance, mail] =
    await Promise.all([
      getSettings(),
      budgetState(),
      history(),
      getKV().list<Event>('audit:', 101),
      pageOf<Block>('chat:block:'),
      pageOf<Overview>('chat:index:'),
      getKV().get<Maintenance>('maintenance:last'),
      getKV().get<MailObservation>('maintenance:mail'),
    ]);
  const metrics = await getMetrics(chat.spent);
  const at = Date.now();
  const alerts = thresholds(chat.spent, settings.budget).map((level) =>
    budgetMessage(level, chat.spent, settings.budget),
  );
  const provider = liveProvider();
  const canReserve = withinCycleLimit(
    settings.budget,
    Math.round(chat.spent * 1_000_000),
    chat.attempts,
  );
  const live = provider && settings.chat && canReserve;
  const stale = at - metrics.providerAt >= 86_400_000;
  const mailAt = Math.max(mail?.accepted ?? 0, mail?.failed ?? 0);
  const recentMail = mailAt > 0 && at - mailAt < 86_400_000;
  const health = [
    { name: 'Portfolio', status: 'ok', detail: 'Configuración v' + settings.version, at },
    {
      name: 'Datos',
      status: 'ok',
      detail: process.env.PORTFOLIO_STORE === 'firestore' ? 'Firestore' : 'SQLite local',
      at,
    },
    {
      name: 'Asistente',
      status: settings.chat ? 'ok' : 'off',
      detail: settings.chat ? 'Disponible' : 'Desactivado',
      at,
    },
    {
      name:
        provider === 'openrouter'
          ? 'OpenRouter'
          : provider === 'vertex'
            ? 'Vertex AI (Gemini)'
            : 'Clasificación externa',
      status: !live
        ? 'off'
        : !metrics.providerAt || stale
          ? 'unknown'
          : metrics.providerFailed
            ? 'degraded'
            : 'ok',
      detail: live
        ? !metrics.providerAt
          ? 'Sin intentos observados en 30 días'
          : stale
            ? 'Sin comprobación reciente. Último intento ' +
              (metrics.providerFailed ? 'con incidencia' : 'sin incidencias')
            : metrics.providerFailed
              ? 'Último intento con incidencia. Consulta el detalle en Asistente IA.'
              : metrics.model
        : !provider
          ? 'Modo local'
          : !settings.chat
            ? 'Asistente desactivado'
            : 'Sin margen para otra reserva',
      at: live ? metrics.providerAt : at,
    },
    {
      name: 'Limpieza y avisos',
      status: !maintenance
        ? 'unknown'
        : maintenance.ok && at - maintenance.at < 45 * 60000
          ? 'ok'
          : 'degraded',
      detail: !maintenance
        ? 'Sin ejecuciones registradas'
        : !maintenance.ok
          ? 'Error en la última ejecución'
          : at - maintenance.at >= 45 * 60000
            ? 'Sin ejecución reciente'
            : maintenance.deleted +
              ' registros caducados eliminados · ' +
              maintenance.sent +
              ' avisos enviados',
      at: maintenance?.at ?? 0,
    },
    {
      name: 'Correo',
      status: !smtpReady()
        ? 'off'
        : !recentMail
          ? 'Configurado'
          : mailAt === mail?.failed
            ? 'degraded'
            : 'Aceptado',
      detail: !smtpReady()
        ? 'Avisos solo en el panel'
        : !mailAt
          ? 'Sin envíos registrados'
          : (recentMail ? '' : 'Sin comprobación reciente. ') +
            (mailAt === mail?.failed
              ? 'Falló el último envío'
              : 'El servidor de correo aceptó el último envío'),
      at: smtpReady() ? mailAt : 0,
    },
  ];
  const entries = [...changes, ...events.slice(0, 100).map((e) => e.value)].sort(
    (a, b) => b.at - a.at,
  );
  return Response.json({
    authenticated: true,
    snapshotAt: at,
    settings,
    projects: catalog.map(({ title, slug, stage, summary }) => ({
      slug,
      title,
      stage,
      summary,
      url: import.meta.env.DEV ? 'http://127.0.0.1:4322' : new URL(import.meta.env.SITE).origin,
    })),
    metrics: { ...metrics, budget: chat, canReserve, configuredModel: configuredModel(), provider },
    health,
    alerts,
    audit: entries,
    auditPartial: events.length > 100 || settings.version > changes.length,
    blocks: blocks.items,
    conversations: conversations.items,
    cursors: { blocks: blocks.cursor, conversations: conversations.cursor },
  });
}
export const ALL: APIRoute = async ({ request, locals }) => {
  if (!locals.originHost || !isAdminHost(locals.originHost))
    return new Response(null, { status: 404 });
  try {
    if (!['GET', 'POST'].includes(request.method)) return error('Método no permitido.', 405);
    let body: Record<string, unknown> = {};
    if (request.method === 'POST') {
      const rejected = validateCsrfAndPostHeaders(request, locals.originHost, isLocalModeEnabled());
      if (rejected) return rejected;
      if (
        request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
        'application/json'
      )
        return error('Solicitud inválida.');
      const text = await boundedText(request, 65536);
      if (!text) return error('Solicitud inválida.');
      body = z.record(z.string(), z.unknown()).parse(JSON.parse(text));
    }
    const action = request.method === 'GET' ? 'get' : actions.parse(body.action);
    const auth = await authorize(request, action, body.password, getKV());
    if (auth instanceof Response) {
      if ((action === 'login' || action === 'logout') && auth.ok)
        await audit(process.env.ADMIN_EMAIL || 'local@localhost', action);
      if (auth.status === 429) await audit(process.env.ADMIN_EMAIL || 'local@localhost', 'locked');
      return auth;
    }
    if (action === 'get') {
      const params = new URL(request.url).searchParams;
      const more = params.get('more');
      if (!more) return await dashboard();
      const prefix =
        z.enum(['blocks', 'conversations']).parse(more) === 'blocks'
          ? 'chat:block:'
          : 'chat:index:';
      return Response.json(await pageOf(prefix, params.get('before') ?? ''));
    }
    if (action === 'save' || action === 'restore') {
      const version =
        action === 'restore' ? z.number().int().nonnegative().parse(body.version) : undefined;
      const settings = await saveSettings(
        auth.actor,
        body.settings,
        version,
        action === 'restore' ? z.number().int().nonnegative().parse(body.current) : undefined,
      );
      return Response.json({ ok: true, settings });
    }
    if (action === 'login' || action === 'logout') return error('Sesión inválida.', 403);
    const result = await chatAdmin(action, body);
    const reference = typeof body.id === 'string' ? body.id.slice(0, 8) : '';
    const detail =
      action === 'block'
        ? `Red ${reference} · ${body.hours} h`
        : action === 'unblock'
          ? 'Red ' + reference
          : 'Conversación ' + reference;
    await audit(auth.actor, action, detail);
    return Response.json(result);
  } catch (err) {
    if (err instanceof Conflict)
      return error('La configuración ha cambiado. Recarga antes de guardar.', 409);
    if (err instanceof z.ZodError || err instanceof SyntaxError || err instanceof ChatIssue)
      return error('Revisa los datos o actualiza el panel.');
    return error('No se pudo completar la operación.', 503);
  }
};
