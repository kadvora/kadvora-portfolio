import { createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getKV, type KV } from '@/lib/admin/kv';
import { Archive } from './archive';
import { advance, ChatIssue, DAY, Moderation } from './moderation';

export { clientIp } from './moderation';

const BUDGET_KEY = 'chat:budget';
const MICRO_USD = 1_000_000;
const HOLD = 4_000;
type Budget = {
  minute: ReturnType<typeof advance>;
  day: ReturnType<typeof advance>;
  month: ReturnType<typeof advance>;
  spent: number;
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

  // Reserve before dispatch, once for every replica. The price and request
  // limits in router.ts bound each call below this hold. Missing usage keeps it.
  async reserveAi(budget: number, now = Date.now()) {
    if (!Number.isFinite(budget) || budget * MICRO_USD < HOLD) return;
    let reservation: Budget;
    try {
      reservation = await this.kv.update<Budget>(
        BUDGET_KEY,
        (old) => {
          const minute = advance(old?.minute, now, 60_000);
          const day = advance(old?.day, now, DAY);
          const month = advance(old?.month, now, 30 * DAY);
          const spent = (old && old.month.until > now ? old.spent : 0) + HOLD;
          if (
            minute.hits > 16 ||
            day.hits > 150 ||
            month.hits > 1500 ||
            spent > Math.floor(budget * MICRO_USD)
          )
            throw new ChatIssue('RATE_LIMITED');
          return { minute, day, month, spent };
        },
        expiry,
      );
    } catch (error) {
      if (error instanceof ChatIssue && error.code === 'RATE_LIMITED') return;
      throw error;
    }
    let settled = false;
    return async (cost: unknown) => {
      if (settled || typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0) return;
      settled = true;
      const charge = Math.ceil(cost * MICRO_USD);
      if (!Number.isSafeInteger(charge)) return;
      await this.kv.update<Budget>(
        BUDGET_KEY,
        (current) => {
          if (!current) throw new ChatIssue('STALE');
          if (current.month.until !== reservation.month.until) return current;
          return { ...current, spent: current.spent - HOLD + charge };
        },
        expiry,
      );
    };
  }
}

export async function budgetState(kv: KV = getKV(), now = Date.now()) {
  const row = await kv.get<Budget>(BUDGET_KEY);
  return row && row.month.until > now
    ? { spent: row.spent / MICRO_USD, expiresAt: row.month.until }
    : { spent: 0, expiresAt: 0 };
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
