import {
  ArchiveProofSchema,
  ReviewTurnSchema,
  MAX_MESSAGE_CHARS,
  isSensitive,
  redactPersonalData,
  type ArchiveProof,
  type ChatStatus,
} from '@/lib/chat/contract';
import { z } from 'zod';
import { OBJECTION_KEY, ERASURE_PREFIX, REVIEW_PERIOD, purgeExpiredKeys } from './device';
export { REVIEW_PERIOD } from './device';

const SESSION_KEY = 'kadvora-chat-v4';
const REVIEW_KEY = 'kadvora-review-v1';
export const IDLE_PERIOD = 30 * 60_000;

const exchange = ReviewTurnSchema.extend({
  receipt: ReviewTurnSchema.shape.receipt.optional(),
  receiptVersion: z.string().optional(),
  archiveIds: z.array(z.uuid()).optional(),
  project: z.string().optional(),
  id: z.string(),
});
export type Exchange = z.infer<typeof exchange>;
const session = z.object({
  expiresAt: z.number().int().positive(),
  history: z.array(exchange).max(50),
});

function read(key: string): unknown {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
type Session = z.infer<typeof session>;

export function readSession(): Session {
  const result = session.safeParse(read(SESSION_KEY));
  if (result.success && result.data.expiresAt > Date.now()) return invalidateReceipts(result.data);
  write(SESSION_KEY, null);
  return { history: [], expiresAt: 0 };
}

export function saveSession(history: Exchange[]): Session {
  const value = { history: history.slice(-50), expiresAt: history.length ? Date.now() + IDLE_PERIOD : 0 };
  write(SESSION_KEY, history.length ? value : null);
  return value;
}

// A report or a normal archive may contain the same turn. Erasing either
// removes that turn's receipt without erasing its text or extending its session.
export function invalidateReceipts(current: Session, removedId?: string): Session {
  let changed = false;
  const history = current.history.map((turn) => {
    // A turn created before archive IDs were recorded cannot safely be re-submitted.
    if (
      !turn.receipt ||
      (turn.archiveIds && !turn.archiveIds.some((id) => id === removedId || !hasProof(id)))
    )
      return turn;
    changed = true;
    return { ...turn, receipt: undefined, receiptVersion: undefined, archiveIds: undefined };
  });
  if (!changed) return current;
  const next = { ...current, history };
  write(SESSION_KEY, next);
  return next;
}

export function markReported(current: Session, ids: string[], archiveId: string): Session {
  const next = {
    ...current,
    history: current.history.map((turn) =>
      ids.includes(turn.id) && turn.receipt
        ? { ...turn, archiveIds: [...new Set([...(turn.archiveIds ?? []), archiveId])] }
        : turn,
    ),
  };
  write(SESSION_KEY, next);
  return next;
}

const localProof = ArchiveProofSchema.extend({
  isReport: z.boolean().optional(),
  linkedReport: z.boolean().optional(),
});
type LocalProof = z.infer<typeof localProof> & { threadId?: string; reportId?: string; closed?: boolean };

// Each archive has an independent erasure record so one tab cannot overwrite
// another's controls. The thread and report selection exist only in this page.
export function rememberProof(proof: LocalProof) {
  try {
    const key = ERASURE_PREFIX + proof.conversationId;
    const value = JSON.stringify(localProof.parse(proof));
    localStorage.setItem(key, value);
    return localStorage.getItem(key) === value;
  } catch {
    return false;
  }
}

export function forgetProof(id: string) {
  try {
    localStorage.removeItem(ERASURE_PREFIX + id);
  } catch {
    /* Cleared server-side. */
  }
}

function hasProof(id: string) {
  try {
    return localStorage.getItem(ERASURE_PREFIX + id) !== null;
  } catch {
    return false;
  }
}

export function readProofs(active: LocalProof[] = []): LocalProof[] {
  const proofs: LocalProof[] = [];
  // Migrate the former session format without persisting thread or turn IDs.
  const legacy = read(REVIEW_KEY);
  if (legacy) {
    const previous = (Array.isArray(legacy) ? legacy : [legacy]).flatMap((value) => {
      const parsed = localProof.safeParse(value);
      return parsed.success && parsed.data.archiveStartedAt + REVIEW_PERIOD > Date.now()
        ? [parsed.data]
        : [];
    });
    if (previous.every(rememberProof)) write(REVIEW_KEY, null);
    else return previous;
  }
  purgeExpiredKeys();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(ERASURE_PREFIX)) continue;
      const parsed = localProof.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'));
      if (!parsed.success || key !== ERASURE_PREFIX + parsed.data.conversationId) continue;
      const existing = active.find((p) => p.conversationId === parsed.data.conversationId);
      proofs.push(existing ?? parsed.data);
    }
    return proofs.sort((a, b) => a.archiveStartedAt - b.archiveStartedAt);
  } catch {
    return active;
  }
}

export type ReviewPreference = 'default' | 'objected' | 'unavailable';

export function reviewPreference(): ReviewPreference {
  try {
    if (sessionStorage.getItem(OBJECTION_KEY) !== null) {
      localStorage.setItem(OBJECTION_KEY, '1');
      sessionStorage.removeItem(OBJECTION_KEY);
    }
    return localStorage.getItem(OBJECTION_KEY) === null ? 'default' : 'objected';
  } catch {
    return 'unavailable';
  }
}

export function setObjection(object: boolean): ReviewPreference {
  try {
    if (object) localStorage.setItem(OBJECTION_KEY, '1');
    else localStorage.removeItem(OBJECTION_KEY);
    sessionStorage.removeItem(OBJECTION_KEY);
    const expected = object ? 'objected' : 'default';
    return reviewPreference() === expected ? expected : 'unavailable';
  } catch {
    if (object) write(OBJECTION_KEY, true);
    return 'unavailable';
  }
}

type ReviewSettings = Pick<ChatStatus, 'archiveEnabled' | 'reviewMode' | 'consentVersion'>;

export function shouldArchive(
  status: ReviewSettings,
  preference: ReviewPreference,
  allowedVersion?: string,
) {
  if (!status.archiveEnabled || preference === 'unavailable') return false;
  if (status.reviewMode === 'interest') return preference === 'default';
  return status.reviewMode === 'consent' && allowedVersion === status.consentVersion;
}

interface ReviewContext {
  threadId: string;
  // A local turn ID, never the appeal reference or the question.
  reportId?: string;
  linkedReport?: boolean;
}

export function credentialForReview(status: ReviewSettings, proofs: LocalProof[], context: ReviewContext) {
  if (!status.archiveEnabled || status.reviewMode === 'off' || reviewPreference() === 'unavailable')
    return null;
  if (!context.reportId && status.reviewMode === 'interest' && reviewPreference() !== 'default')
    return null;
  const previous = proofs.find(
    (item) =>
      item.threadId === context.threadId &&
      item.consentVersion === status.consentVersion &&
      item.reportId === context.reportId &&
      !!item.linkedReport === !!context.linkedReport &&
      hasProof(item.conversationId) &&
      !item.closed &&
      item.archiveStartedAt + REVIEW_PERIOD > Date.now(),
  );
  const credential = previous
    ? ArchiveProofSchema.parse(previous)
    : {
        consentVersion: status.consentVersion,
        deleteToken: createId(),
        conversationId: createId(),
        archiveStartedAt: Date.now(),
      };
  if (previous) return { credential, proofs };
  const item = { ...credential, ...context, ...(context.reportId ? { isReport: true } : {}) };
  return rememberProof(item) ? { credential, proofs: [...proofs, item] } : null;
}

// A full transcript is still available for erasure. Never append to it again.
export function closeArchive(proofs: LocalProof[], id: string) {
  return proofs.map((item) => (item.conversationId === id ? { ...item, closed: true } : item));
}

export function createId() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function prepareQuestion(raw: string): string | null {
  if (isSensitive(raw)) return null;
  const question = redactPersonalData(raw.trim());
  return question && question.length <= MAX_MESSAGE_CHARS ? question : null;
}

// A receipt for an earlier submission never counts as permission for new messages.
export function questionPayload(
  locale: string,
  history: Exchange[],
  question: string,
  projectsVisible: boolean,
  permission: ArchiveProof | null,
) {
  return {
    locale,
    requestId: createId(),
    newChat: history.length === 0,
    project: projectsVisible ? history.at(-1)?.project : undefined,
    messages: [{ role: 'user', content: question }],
    archive: !!permission,
    ...(permission ?? {}),
  };
}

export function reportableTurns(history: Exchange[], version: string) {
  return history.filter((turn) => turn.receipt && turn.receiptVersion === version);
}

export function selectedTurns(history: Exchange[], version: string, ids: string[]) {
  return reportableTurns(history, version).flatMap(({ id, question, answer, receipt }) =>
    ids.includes(id) ? [{ question, answer, receipt }] : [],
  );
}
