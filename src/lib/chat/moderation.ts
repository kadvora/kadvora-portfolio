import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { z } from 'zod';
import type { KV } from '@/lib/admin/kv';
import { isSensitive, redactPersonalData } from './contract';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const DAY = HOUR * 24;
export type Limits = {
  perMinute: number;
  perDay: number;
  strikes: number;
  banHours: number;
};

export function clientIp(address: string, headers: Headers, trustedProxy: boolean) {
  // Direct requests must not supply a forwarding header. The trusted edge
  // replaces it with one address and authenticates before reaching the API.
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded !== null && (!trustedProxy || forwarded.includes(','))) return;
  if (trustedProxy && !forwarded) return;
  const ip = (forwarded ?? address).trim().replace(/^::ffff:(?=\d+\.)/i, '');
  if (!isIP(ip)) return;
  return isIP(ip) === 6 ? new URL(`http://[${ip}]`).hostname : ip;
}

interface Window {
  hits: number;
  until: number;
}

export function advance(window: Window | undefined, now: number, duration: number): Window {
  if (!window || window.until <= now) return { hits: 1, until: now + duration };
  return { hits: window.hits + 1, until: window.until };
}

interface Usage {
  minute: Window;
  day: Window;
  seen: string[];
}

interface Block {
  strikes: number;
  expiresAt: number;
  reason: string;
  active: boolean;
  ref?: string;
}

export class ChatIssue extends Error {
  constructor(
    public readonly code:
      'RATE_LIMITED' | 'DUPLICATE' | 'ARCHIVE_EXPIRED' | 'ARCHIVE_FULL' | 'INVALID' | 'STALE',
  ) {
    super(code);
  }
}

const blockKey = (id: string) => 'chat:block:' + id;
const blockId = z.string().regex(/^[0-9a-f]{64}$/);

export class Moderation {
  constructor(private readonly kv: KV) {}

  async allowMessage(id: string, limits: Limits, requestId?: string, now = Date.now()) {
    await this.kv.update<Usage>(
      'chat:messages:' + id,
      (old) => {
        const minute = advance(old?.minute, now, MINUTE);
        const day = advance(old?.day, now, DAY);
        const seen = old && old.day.until > now ? old.seen : [];
        if (requestId && seen.includes(requestId)) throw new ChatIssue('DUPLICATE');
        if (minute.hits > limits.perMinute || day.hits > limits.perDay)
          throw new ChatIssue('RATE_LIMITED');
        return { minute, day, seen: requestId ? [...seen, requestId] : seen };
      },
      (v) => Math.max(v.minute.until, v.day.until),
    );
  }

  async status(id: string, now = Date.now()): Promise<Block> {
    const row = await this.kv.get<Block>(blockKey(id));
    return row && row.expiresAt > now ? row : { strikes: 0, expiresAt: 0, reason: '', active: false };
  }

  async warn(id: string, limits: Limits, now = Date.now()) {
    return this.kv.update<Block>(
      blockKey(id),
      (old) => {
        const current = old && old.expiresAt > now ? old : undefined;
        if (current?.active) return current;
        const strikes = (current?.strikes ?? 0) + 1;
        const active = strikes >= limits.strikes;
        const expiresAt = active ? now + limits.banHours * HOUR : (current?.expiresAt ?? now + DAY);
        return {
          strikes,
          active,
          expiresAt,
          reason: 'scope',
          ...(current?.ref && { ref: current.ref }),
        };
      },
      (v) => v.expiresAt,
    );
  }

  async appeal(id: string, now = Date.now()) {
    const ref = randomBytes(10).toString('hex');
    return this.kv.update<Block>(
      blockKey(id),
      (old) => {
        if (!old || old.expiresAt <= now) throw new ChatIssue('INVALID');
        return old.ref ? old : { ...old, ref };
      },
      (v) => v.expiresAt,
    );
  }

  async list(now = Date.now()) {
    const prefix = 'chat:block:';
    const rows = await this.kv.list<Block>(prefix, Infinity);
    return rows
      .filter(({ value }) => value.expiresAt > now)
      .map(({ key, value }) => ({ ...value, id: key.slice(prefix.length) }));
  }

  async unblock(id: unknown) {
    await this.kv.delete(blockKey(blockId.parse(id)));
  }

  async block(body: Record<string, unknown>, now = Date.now()) {
    const { id, hours, reason } = z
      .object({
        id: blockId,
        hours: z.number().int().min(1).max(720),
        reason: z
          .string()
          .trim()
          .min(1)
          .max(180)
          .refine((s) => !isSensitive(s)),
      })
      .parse(body);
    await this.kv.update<Block>(
      blockKey(id),
      (old) => {
        if (!old || old.expiresAt <= now) throw new ChatIssue('INVALID');
        return {
          ...old,
          active: true,
          reason: redactPersonalData(reason),
          expiresAt: Math.max(old.active ? old.expiresAt : 0, now + hours * HOUR),
        };
      },
      (v) => v.expiresAt,
    );
  }

  async allowWithdrawal(id: string, now = Date.now()) {
    await this.kv.update<Window>(
      'chat:withdraw:' + id,
      (old) => {
        const row = advance(old, now, MINUTE);
        if (row.hits > 10) throw new ChatIssue('RATE_LIMITED');
        return row;
      },
      (v) => v.until,
    );
  }

  async allowReport(id: string, now = Date.now()) {
    for (const [key, max] of [
      ['visitor:' + id, 3],
      ['global', 40],
    ] as const) {
      await this.kv.update<Window>(
        'chat:reports:' + key,
        (old) => {
          const window = advance(old, now, DAY);
          if (window.hits > max) throw new ChatIssue('RATE_LIMITED');
          return window;
        },
        (v) => v.until,
      );
    }
  }
}
