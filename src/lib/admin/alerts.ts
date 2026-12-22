import { getKV } from './kv';
import { budgetState } from '../chat/store';
import { getSettings } from './settings';

export function thresholds(spent: number, budget: number) {
  return budget > 0 ? [50, 80, 100].filter((n) => spent * 100 >= budget * n) : [];
}
export function budgetMessage(level: number, spent: number, budget: number) {
  return `Asistente · Umbral del ${level} % alcanzado. Presupuesto comprometido con reservas incluidas de ${spent.toFixed(6)} USD sobre ${budget.toFixed(2)} USD en el ciclo de 30 días. La facturación se consulta al proveedor.`;
}
function smtpReady() {
  return ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'ALERT_FROM', 'ALERT_TO'].every(
    (k) => !!process.env[k],
  );
}
export { smtpReady };
export type MailObservation = { accepted?: number; failed?: number };
async function observeMail(result: keyof MailObservation) {
  const at = Date.now();
  await getKV()
    .update<MailObservation>(
      'maintenance:mail',
      (old) => ({ ...old, [result]: at }),
      at + 90 * 86_400_000,
    )
    .catch(() => console.warn('Mail observation unavailable'));
}
async function runMaintenance() {
  const kv = getKV();
  let deleted = 0;
  for (let i = 0; i < 8; i++) {
    const count = await kv.prune(200);
    deleted += count;
    if (count < 200) break;
  }
  const { spent, expiresAt } = await budgetState();
  const { budget } = await getSettings();
  const levels = thresholds(spent, budget);
  if (!smtpReady() || !levels.length) return { deleted, sent: 0 };
  const { createTransport } = await import('nodemailer');
  const port = Number(process.env.SMTP_PORT || 465);
  const transport = createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: true,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    connectionTimeout: 5000,
    socketTimeout: 10000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  let sent = 0;
  for (const level of levels) {
    const key = 'alert:' + expiresAt + ':' + level;
    const owner = crypto.randomUUID();
    const now = Date.now();
    const claim = await kv.update<{ owner: string; until: number }>(
      key,
      (old) => (old && old.until > now ? old : { owner, until: now + 5 * 60_000 }),
      expiresAt,
    );
    if (claim.owner !== owner) continue;
    try {
      await transport.sendMail({
        from: process.env.ALERT_FROM,
        to: process.env.ALERT_TO,
        subject: 'Kadvora · Presupuesto de IA al ' + level + ' %',
        text: budgetMessage(level, spent, budget),
      });
    } catch (error) {
      await observeMail('failed');
      throw error;
    }
    await kv.set(key, { owner, until: expiresAt }, expiresAt);
    await observeMail('accepted');
    sent++;
  }
  return { deleted, sent };
}

export type Maintenance = { at: number; ok: boolean; sent: number; deleted: number };
export async function maintain() {
  try {
    const result = await runMaintenance();
    await getKV().set<Maintenance>('maintenance:last', { ...result, at: Date.now(), ok: true });
    return result;
  } catch (error) {
    await getKV().set<Maintenance>('maintenance:last', {
      at: Date.now(),
      ok: false,
      sent: 0,
      deleted: 0,
    });
    throw error;
  }
}
