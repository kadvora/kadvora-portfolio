import { createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getKV, type KV } from '@/lib/admin/kv';
import { Archive } from './archive';
import { advance, ChatIssue, DAY, Moderation } from './moderation';

export { clientIp } from './moderation';

const BUDGET_KEY = 'chat:budget';
const MICRO_USD = 1_000_000;
const HOLD = 4_000;
export const AI_RESERVATION_USD = HOLD / MICRO_USD;
export const AI_PERIOD_LIMIT = 1500;

export function validCost(cost: unknown): cost is number {
  return typeof cost === 'number' && cost >= 0 && Number.isSafeInteger(Math.ceil(cost * MICRO_USD));
}

export function withinCycleLimit(budget: number, committedMicros: number, attempts: number) {
  return (
    Number.isFinite(budget) &&
    attempts < AI_PERIOD_LIMIT &&
    committedMicros + HOLD <= Math.floor(budget * MICRO_USD)
  );
}

export type AiLimit = 'quota' | 'budget';
class ReservationDenied extends Error {
  constructor(readonly reason: AiLimit) {
    super(reason);
  }
}

type Budget = {
  minute: ReturnType<typeof advance>;
  day: ReturnType<typeof advance>;
  month: ReturnType<typeof advance>;
  spent: number;
  // The old format only recorded a single combined amount in microdollars.
  legacy?: number;
  pending?: number;
};

export class ChatStore {
  readonly moderation: Moderation;
  readonly archive: Archive;

  private constructor(
    private readonly kv: KV,
    private readonly salt: string,
  ) {
    this.moderation = new Moderation(kv);
    this.archive = new Archive(kv, (value) => this.sign(value));
  }

  static async create(kv: KV) {
    const key = 'chat:secret';
    const candidate = randomBytes(32).toString('hex');
    const salt =
      (await kv.get<string>(key)) ?? (await kv.update<string>(key, (old) => old ?? candidate));
    return new ChatStore(kv, salt);
  }

  sign(data: string) {
    return createHmac('sha256', this.salt).update(data).digest('hex');
  }

  async spent(now = Date.now()) {
    return (await budgetState(this.kv, now)).spent;
  }

  // Reserve before dispatch across all replicas. Missing usage keeps the hold.
  async reserveAi(budget: number, now = Date.now(), denied?: (reason: AiLimit) => void) {
    if (!Number.isFinite(budget) || budget * MICRO_USD < HOLD) {
      denied?.('budget');
      return;
    }
    let reservation: Budget;
    try {
      reservation = await this.kv.update<Budget>(
        BUDGET_KEY,
        (old) => {
          const minute = advance(old?.minute, now, 60_000);
          const day = advance(old?.day, now, DAY);
          const month = advance(old?.month, now, 30 * DAY);
          const current = old && old.month.until > now ? old : undefined;
          const previous = current?.spent ?? 0;
          if (minute.hits > 16 || day.hits > 150 || month.hits > AI_PERIOD_LIMIT)
            throw new ReservationDenied('quota');
          if (!withinCycleLimit(budget, previous, current?.month.hits ?? 0))
            throw new ReservationDenied('budget');
          return {
            minute,
            day,
            month,
            spent: previous + HOLD,
            legacy: current?.legacy ?? current?.spent ?? 0,
            pending: (current?.pending ?? 0) + 1,
          };
        },
        expiry,
      );
    } catch (error) {
      if (error instanceof ReservationDenied) {
        denied?.(error.reason);
        return;
      }
      throw error;
    }
    let settled = false;
    return async (cost: unknown) => {
      if (settled || !validCost(cost)) return;
      settled = true;
      const charge = Math.ceil(cost * MICRO_USD);
      await this.kv.update<Budget>(
        BUDGET_KEY,
        (current) => {
          if (!current) throw new ChatIssue('STALE');
          if (current.month.until !== reservation.month.until) return current;
          return {
            ...current,
            spent: current.spent - HOLD + charge,
            pending: Math.max(0, (current.pending ?? 0) - 1),
          };
        },
        expiry,
      );
    };
  }
}

export async function budgetState(kv: KV = getKV(), now = Date.now()) {
  const saved = await kv.get<Budget>(BUDGET_KEY);
  const row = saved && saved.month.until > now ? saved : undefined;
  const total = row?.spent ?? 0;
  const legacy = row?.legacy ?? total;
  const held = (row?.pending ?? 0) * HOLD;
  return {
    spent: total / MICRO_USD,
    legacy: legacy / MICRO_USD,
    reserved: held / MICRO_USD,
    accounted: (total - legacy - held) / MICRO_USD,
    pending: row?.pending ?? 0,
    attempts: row?.month.hits ?? 0,
    limit: AI_PERIOD_LIMIT,
    hold: AI_RESERVATION_USD,
    expiresAt: row?.month.until ?? 0,
  };
}

function expiry(row: Budget) {
  return Math.max(row.minute.until, row.day.until, row.month.until);
}

let store: Promise<ChatStore> | undefined;
export function getStore() {
  store ??= ChatStore.create(getKV()).catch((error) => {
    store = undefined;
    throw error;
  });
  return store;
}

type Overview = {
  blocks: Awaited<ReturnType<Moderation['list']>>;
  conversations: Awaited<ReturnType<Archive['list']>>;
  spent: number;
};

type AdminResult = { ok: true; messages?: Awaited<ReturnType<Archive['read']>> };

export function chatAdmin(action: 'get', body?: Record<string, unknown>): Promise<Overview>;
export function chatAdmin(
  action: string,
  body?: Record<string, unknown>,
): Promise<Overview | AdminResult>;
export async function chatAdmin(
  action: string,
  body: Record<string, unknown> = {},
): Promise<Overview | AdminResult> {
  const store = await getStore();
  if (action === 'get') {
    const [blocks, conversations, spent] = await Promise.all([
      store.moderation.list(),
      store.archive.list(),
      store.spent(),
    ]);
    return { blocks, conversations, spent };
  }
  switch (action) {
    case 'block':
      await store.moderation.block(body);
      break;
    case 'unblock':
      await store.moderation.unblock(body.id);
      break;
    case 'review':
      await store.archive.review(body.id);
      break;
    case 'delete':
      await store.archive.delete(z.uuid().parse(body.id));
      break;
    case 'read':
      return { ok: true, messages: await store.archive.read(body.id) };
    default:
      throw new ChatIssue('INVALID');
  }
  return { ok: true };
}
