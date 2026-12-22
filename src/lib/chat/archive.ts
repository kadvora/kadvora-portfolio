import { z } from 'zod';
import { reviewMode } from '@/lib/legal';
import type { KV } from '@/lib/admin/kv';
import type { ActiveLocale } from '@/lib/schemas/content';
import { type ArchiveProof, isSensitive, redactPersonalData } from './contract';
import { ChatIssue, DAY } from './moderation';

// Existing voluntary archives keep their original purpose and version.
export const NOTICE_VERSION = 'review-v1';
const versions = { consent: NOTICE_VERSION, interest: 'review-interest-v1', off: 'review-off-v1' };

export function archivePolicy() {
  const mode = reviewMode();
  return { reviewMode: mode, archiveEnabled: mode !== 'off', consentVersion: versions[mode] };
}

export function requireArchiveVersion(proof: ArchiveProof) {
  const policy = archivePolicy();
  if (!policy.archiveEnabled || proof.consentVersion !== policy.consentVersion)
    throw new ChatIssue('ARCHIVE_EXPIRED');
  return policy.consentVersion;
}

export const RETENTION = 30 * DAY;
export const MAX_TURNS = 50;
const indexPrefix = 'chat:index:';
const archiveKey = (id: unknown) => 'chat:conversation:' + z.uuid().parse(id).toLowerCase();

export type ArchiveTurn = {
  question: string;
  answer: string;
  at: number;
  topic: string;
  mode: 'mock' | 'live';
  usage?: { external: boolean; model?: string; cost?: number; tokens?: number };
  unknown: boolean;
};

type Authorized = {
  at: number;
  expiresAt: number;
  consentVersion: string;
  owner: string;
  locale: ActiveLocale;
  messages: ArchiveTurn[];
  reported: boolean;
  reviewed: boolean;
  ref?: string;
};

type Tombstone = {
  withdrawnAt: number;
  expiresAt: number;
  consentVersion: string;
};

type Conversation = Authorized | Tombstone;

function metadata(row: Conversation) {
  if (!('messages' in row) || !row.messages.length) return;
  const { at, expiresAt, locale, messages, reported, reviewed, ref } = row;
  return {
    at,
    expiresAt,
    locale,
    reviewMode: row.consentVersion === versions.interest ? 'interest' : 'consent',
    reported,
    reviewed,
    ref,
    count: messages.length,
    topic: messages.at(-1)!.topic,
    topics: [...new Set(messages.map((turn) => turn.topic))],
    unknown: messages.some((turn) => turn.unknown),
  };
}

// Once linked to an appeal, an archive must never absorb later questions.
// A full archive stays intact and erasable until its original deadline.
function closed(row: Conversation): boolean {
  return !('messages' in row) || !!row.ref || row.messages.length >= MAX_TURNS;
}

function sanitizeTurn(turn: ArchiveTurn): ArchiveTurn {
  if (isSensitive(turn.question) || isSensitive(turn.answer)) throw new ChatIssue('INVALID');
  return {
    ...turn,
    question: redactPersonalData(turn.question),
    answer: redactPersonalData(turn.answer),
  };
}

function current(row: Conversation | undefined, now: number): row is Authorized {
  return !!row && 'messages' in row && row.expiresAt > now;
}

// A withdrawn conversation becomes a short-lived tombstone, so a late reply
// or stale tab cannot recreate it. No text, network identifier or token survives.
function erase(row: Authorized, now: number): Tombstone {
  return { withdrawnAt: now, expiresAt: row.expiresAt, consentVersion: row.consentVersion };
}

export class Archive {
  constructor(
    private readonly kv: KV,
    private readonly sign: (value: string) => string,
  ) {}

  // The admin overview lists this metadata index only. The index and the
  // protected transcript share both the transaction and absolute deadline.
  private change(id: unknown, mutate: (row: Conversation | undefined) => Conversation) {
    const uuid = z.uuid().parse(id).toLowerCase();
    return this.kv.update<Conversation>(archiveKey(uuid), mutate, (row) => row.expiresAt, {
      key: indexPrefix + uuid,
      value: metadata,
    });
  }

  private credential(id: string, token: string) {
    return this.sign('owner:' + id + ':' + token);
  }

  private authorize(
    row: Conversation | undefined,
    proof: ArchiveProof,
    locale: ActiveLocale,
    now: number,
  ) {
    const { consentVersion, conversationId, deleteToken, archiveStartedAt } = proof;
    requireArchiveVersion(proof);
    const owner = this.credential(conversationId, deleteToken);
    if (
      conversationId === deleteToken ||
      archiveStartedAt > now + 60_000 ||
      archiveStartedAt + RETENTION <= now
    ) {
      throw new ChatIssue('ARCHIVE_EXPIRED');
    }
    if (!row) {
      const at = Math.min(now, archiveStartedAt);
      return {
        at,
        expiresAt: at + RETENTION,
        consentVersion,
        owner,
        locale,
        messages: [],
        reported: false,
        reviewed: false,
      } satisfies Authorized;
    }
    if (!current(row, now) || row.owner !== owner || row.consentVersion !== consentVersion) {
      throw new ChatIssue('ARCHIVE_EXPIRED');
    }
    return row;
  }

  // Register the current notice before dispatch. Erasure during classification
  // is checked again by append in the same transaction that writes the turn.
  async start(proof: ArchiveProof, locale: ActiveLocale, now = Date.now()) {
    await this.change(proof.conversationId, (row) => {
      const current = this.authorize(row, proof, locale, now);
      if (closed(current)) throw new ChatIssue('ARCHIVE_FULL');
      return current;
    });
  }

  async append(proof: ArchiveProof, locale: ActiveLocale, message: ArchiveTurn, now = Date.now()) {
    const sanitized = sanitizeTurn(message);
    const result = await this.change(proof.conversationId, (row) => {
      if (!current(row, now)) throw new ChatIssue('ARCHIVE_EXPIRED');
      this.authorize(row, proof, locale, now);
      if (closed(row)) throw new ChatIssue('ARCHIVE_FULL');
      return { ...row, reviewed: false, messages: [...row.messages, sanitized] };
    });
    return closed(result);
  }

  async report(
    proof: ArchiveProof,
    locale: ActiveLocale,
    messages: ArchiveTurn[],
    ref?: string,
    now = Date.now(),
  ) {
    const turns = messages.map(sanitizeTurn);
    const result = await this.change(proof.conversationId, (old) => {
      const row = this.authorize(old, proof, locale, now);
      const at = Math.min(row.at, ...turns.map((turn) => turn.at));
      if (at + RETENTION <= now) throw new ChatIssue('ARCHIVE_EXPIRED');
      const same = (left: ArchiveTurn, right: ArchiveTurn) =>
        left.at === right.at && left.question === right.question && left.answer === right.answer;
      // Only link the exact exchanges the visitor chose to send for an appeal.
      if (ref && row.messages.some((item) => !turns.some((turn) => same(item, turn))))
        throw new ChatIssue('ARCHIVE_FULL');
      const combined = [...row.messages];
      for (const turn of turns) {
        if (!combined.some((item) => same(item, turn))) combined.push(turn);
      }
      if (row.reported && combined.length === row.messages.length && (!ref || ref === row.ref))
        return row;
      if (row.ref || combined.length > MAX_TURNS) throw new ChatIssue('ARCHIVE_FULL');
      return {
        ...row,
        at,
        expiresAt: at + RETENTION,
        messages: combined.sort((a, b) => a.at - b.at),
        reported: true,
        reviewed: false,
        ...(ref ? { ref } : {}),
      };
    });
    return closed(result);
  }

  async list(now = Date.now()) {
    const rows = await this.kv.list<NonNullable<ReturnType<typeof metadata>>>(
      indexPrefix,
      Infinity,
    );
    return rows
      .filter(({ value }) => value.expiresAt > now)
      .map(({ key, value }) => ({ id: key.slice(indexPrefix.length), ...value }))
      .sort((a, b) => b.at - a.at);
  }

  async read(id: unknown, now = Date.now()) {
    const row = await this.kv.get<Conversation>(archiveKey(id));
    if (!current(row, now)) throw new ChatIssue('INVALID');
    return row.messages.map(({ question, answer, at, usage, topic, unknown }) => ({
      question,
      answer,
      at,
      usage,
      topic,
      unknown,
    }));
  }

  async review(id: unknown, now = Date.now()) {
    await this.change(id, (row) => {
      if (!current(row, now)) throw new ChatIssue('INVALID');
      return { ...row, reviewed: true };
    });
  }

  async delete(id: string, token?: string, now = Date.now()) {
    // A withdrawal can arrive before the first turn reaches the archive.
    // Remember it without retaining either credential or the network ID.
    const { consentVersion } = archivePolicy();
    await this.change(id, (row) => {
      if (!row && token !== undefined)
        return { withdrawnAt: now, expiresAt: now + RETENTION, consentVersion };
      if (!row || row.expiresAt <= now) throw new ChatIssue('INVALID');
      if ('withdrawnAt' in row) return row;
      if (token !== undefined && this.credential(id, token) !== row.owner)
        throw new ChatIssue('INVALID');
      return erase(row, now);
    });
  }
}
