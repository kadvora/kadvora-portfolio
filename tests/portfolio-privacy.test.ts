import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ERASURE_PREFIX,
  OBJECTION_KEY,
  isReviewStorageKey,
  purgeExpiredKeys,
} from '@/components/chat/device';
import { isAllowedHref } from '@/lib/chat/contract';
import { parseSafeMarkdown } from '@/lib/chat/safe-markdown';
import { assertPublicNotices, publicNotice, reviewMode } from '@/lib/legal';
import {
  createId,
  prepareQuestion,
  questionPayload,
  readProofs,
  setObjection,
  shouldArchive,
  credentialForReview,
  closeArchive,
  reviewPreference,
  reportableTurns,
  readSession,
  rememberProof,
  forgetProof,
  markReported,
  invalidateReceipts,
  selectedTurns,
  saveSession,
  IDLE_PERIOD,
  REVIEW_PERIOD,
} from '@/components/chat/session';

describe('Public privacy notices', () => {
  const values = {
    LEGAL_OWNER: 'Example Owner',
    LEGAL_CONTACT: 'rights@example.org',
    PRIVACY_VERIFIED_ON: '2026-01-30',
    ...Object.fromEntries(
      [
        'LEGAL_DETAILS',
        'PRIVACY_BASIS',
        'PRIVACY_PROVIDERS',
        'PRIVACY_RETENTION',
        'PRIVACY_TRANSFERS',
      ].flatMap((key) => ['ES', 'EN'].map((locale) => [`${key}_${locale}`, `Reviewed ${locale}`])),
    ),
  };

  it('requires reviewed fields in both languages before deployment', () => {
    expect(() => assertPublicNotices(values)).not.toThrow();
    for (const key of Object.keys(values)) {
      expect(() => assertPublicNotices({ ...values, [key]: '' })).toThrow(key);
    }
    expect(() => assertPublicNotices({ ...values, LEGAL_DETAILS_EN: '[Insert business address]' })).toThrow(
      'LEGAL_DETAILS_EN',
    );
    expect(() => assertPublicNotices({ ...values, PRIVACY_VERIFIED_ON: '2026-02-31' })).toThrow(
      'PRIVACY_VERIFIED_ON',
    );
  });

  it('only exposes selected public fields for the requested locale', () => {
    const data = publicNotice('es', { ...values, SOME_PRIVATE_SETTING: 'Not public' });
    expect(data.summary.email).toBe(values.LEGAL_CONTACT);
    expect(data.summary.transfers).toBe('Reviewed ES');
    expect(JSON.stringify(data)).not.toMatch(/Not public|Reviewed EN/);
    expect(publicNotice('en', { ...values, LEGAL_CONTACT: 'invalid' }).summary.email).toBe('');
  });

  it('uses the verified controller and contact independently from the public profile', () => {
    expect(publicNotice('es', {}).summary).toMatchObject({
      owner: 'Alberto Brunet Llinas',
      email: 'abrunetl@kadvora.com',
    });
  });
  it('requires a recorded assessment and matching notice before publishing the interest variant', () => {
    const env = {
      K_SERVICE: 'web',
      CHAT_REVIEW_MODE: 'interest',
      PRIVACY_INTEREST_VALIDATED_ON: '2025-01-30',
    };
    expect(reviewMode(env)).toBe('consent');
    expect(reviewMode({ ...env, PRIVACY_VERIFIED_ON: '2025-01-29' })).toBe('consent');
    expect(reviewMode({ ...env, PRIVACY_VERIFIED_ON: '2025-02-01' })).toBe('interest');
    expect(reviewMode({ ...env, CHAT_REVIEW_MODE: 'off' })).toBe('off');
  });
  it('allows only the configured mailto address in the chat renderer', () => {
    const email = values.LEGAL_CONTACT;
    expect(isAllowedHref('mailto:' + email, email)).toBe(true);
    expect(isAllowedHref('mailto:abrunetl@kadvora.com', email)).toBe(false);
    expect(isAllowedHref('mailto:' + email + '?subject=private', email)).toBe(false);
    const blocks = parseSafeMarkdown(
      '[ok](mailto:rights@example.org) [bad](mailto:other@example.org)',
      email,
    );
    expect(JSON.stringify(blocks)).toContain('mailto:rights@example.org');
    expect(JSON.stringify(blocks)).not.toContain('mailto:other@example.org');
  });
});

describe('Chat privacy in a tab', () => {
  const storage = new Map<string, string>();
  const device = new Map<string, string>();
  function browserStorage(store: Map<string, string>) {
    return {
      get length() {
        return store.size;
      },
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    };
  }
  const row = { id: 'turn1', question: 'First question', answer: 'First answer', project: 'project-slug' };
  function proof() {
    return {
      conversationId: createId(),
      deleteToken: createId(),
      archiveStartedAt: Date.now(),
      consentVersion: 'example',
    };
  }
  beforeEach(() => {
    storage.clear();
    vi.useFakeTimers();
    device.clear();
    vi.stubGlobal('localStorage', browserStorage(device));
    vi.stubGlobal('sessionStorage', browserStorage(storage));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const thread = { threadId: createId() };
  const interest = { reviewMode: 'interest', archiveEnabled: true, consentVersion: 'interest-v1' } as const;
  const consent = { reviewMode: 'consent', archiveEnabled: true, consentVersion: 'consent-v1' } as const;
  const off = { reviewMode: 'off', archiveEnabled: false, consentVersion: 'off-v1' } as const;
  it('archives by default only in interest mode and requires fresh permission in consent mode', () => {
    expect(shouldArchive(interest, reviewPreference())).toBe(true);
    expect(shouldArchive(consent, reviewPreference())).toBe(false);
    expect(shouldArchive(consent, reviewPreference(), interest.consentVersion)).toBe(false);
    expect(shouldArchive(consent, reviewPreference(), consent.consentVersion)).toBe(true);
    expect(shouldArchive(off, reviewPreference(), off.consentVersion)).toBe(false);
    expect(credentialForReview(off, [], thread)).toBeNull();
  });
  it('preserves objection after clearing history, erasure and reloading the same tab', () => {
    const first = credentialForReview(interest, [], thread)!;
    expect(questionPayload('en', [], 'First', false, first.credential)).toMatchObject({
      archive: true,
      consentVersion: 'interest-v1',
    });
    saveSession([row]);
    expect(setObjection(true)).toBe('objected');
    saveSession([]);
    expect(readProofs()).toEqual([first.credential]);
    expect(shouldArchive(interest, reviewPreference())).toBe(false);
    forgetProof(first.credential.conversationId);
    vi.advanceTimersByTime(REVIEW_PERIOD);
    expect(reviewPreference()).toBe('objected');
    expect(shouldArchive(interest, reviewPreference())).toBe(false);
    expect(setObjection(false)).toBe('default');
    expect(shouldArchive(interest, reviewPreference())).toBe(true);
  });
  it('keeps old erasure keys when the review mode changes', () => {
    const a = credentialForReview(consent, [], thread)!;
    const b = credentialForReview(interest, readProofs(), thread)!;
    expect(a.credential.conversationId).not.toBe(b.credential.conversationId);
    expect(readProofs()).toEqual([a.credential, b.credential]);
  });
  it('keeps a report linked to an appeal separate from all ordinary messages', () => {
    const a = credentialForReview(interest, [], thread)!;
    const report = credentialForReview(interest, readProofs(), {
      ...thread,
      linkedReport: true,
      reportId: row.id,
    })!;
    expect(report.credential.conversationId).not.toBe(a.credential.conversationId);
    expect(credentialForReview(interest, readProofs(a.proofs), thread)?.credential).toEqual(a.credential);
    expect(
      selectedTurns(
        [
          { ...row, receipt: 'older', receiptVersion: 'other' },
          { ...row, receipt: 'current', receiptVersion: interest.consentVersion },
        ],
        interest.consentVersion,
        [row.id],
      ),
    ).toEqual([{ question: row.question, answer: row.answer, receipt: 'current' }]);
  });
  it('rotates a full archive or new conversation and keeps older archives erasable', () => {
    const first = credentialForReview(interest, [], thread)!;
    const closed = closeArchive(first.proofs, first.credential.conversationId);
    const second = credentialForReview(interest, readProofs(closed), thread)!;
    expect(second.credential.conversationId).not.toBe(first.credential.conversationId);
    const third = credentialForReview(interest, readProofs(), { threadId: createId() })!;
    expect(third.credential.conversationId).not.toBe(second.credential.conversationId);
    expect(readProofs().map((p) => p.deleteToken)).toEqual(
      [first, second, third].map((item) => item.credential.deleteToken),
    );
    forgetProof(second.credential.conversationId);
    expect(readProofs().map((p) => p.deleteToken)).toEqual(
      [first, third].map((item) => item.credential.deleteToken),
    );
  });
  it('allows a separately requested error report after objection without reactivating archiving', () => {
    setObjection(true);
    const context = { ...thread, reportId: row.id };
    const report = credentialForReview(interest, [], context)!;
    expect(credentialForReview(interest, readProofs(report.proofs), context)?.credential).toEqual(
      report.credential,
    );
    expect(credentialForReview(interest, readProofs(), thread)).toBeNull();
    expect(shouldArchive(interest, reviewPreference())).toBe(false);
    expect(reviewPreference()).toBe('objected');
    const question = questionPayload('es', [], 'Experiencia', true, null);
    expect(question.archive).toBe(false);
    expect(question).not.toHaveProperty('conversationId');
    expect(question).not.toHaveProperty('deleteToken');
  });
  it('permits a question without archiving when the erasure key cannot be saved', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('storage disabled');
      },
    });
    const result = credentialForReview(interest, [], thread);
    expect(result).toBeNull();
    const payload = questionPayload('es', [], 'Mi pregunta', true, result?.credential ?? null);
    expect(payload.archive).toBe(false);
    expect(payload.messages[0].content).toBe('Mi pregunta');
    expect(setObjection(true)).toBe('unavailable');
    expect(shouldArchive(interest, 'unavailable')).toBe(false);
    vi.stubGlobal('sessionStorage', undefined);
    expect(reviewPreference()).toBe('unavailable');
  });

  it('keeps only a boolean objection and erasure controls on the device across tabs', () => {
    const saved = credentialForReview(interest, [], thread)!;
    const second = credentialForReview(interest, saved.proofs, {
      ...thread,
      reportId: row.id,
      linkedReport: true,
    })!;
    saveSession([row]);
    setObjection(true);
    expect(device.get(OBJECTION_KEY)).toBe('1');
    expect(JSON.stringify([...device])).not.toContain(thread.threadId);
    expect(JSON.stringify([...device])).not.toMatch(/First question|First answer|project-slug|turn1/);
    storage.clear();
    expect(readSession().history).toHaveLength(0);
    expect(reviewPreference()).toBe('objected');
    expect(credentialForReview(interest, readProofs(), thread)).toBeNull();
    setObjection(false);
    const fresh = credentialForReview(interest, readProofs(), thread)!;
    expect(fresh.credential.conversationId).not.toBe(saved.credential.conversationId);
    expect(readProofs()).toHaveLength(3);
    forgetProof(second.credential.conversationId);
    expect(readProofs()).toHaveLength(2);
    expect(isReviewStorageKey(OBJECTION_KEY)).toBe(true);
    expect(isReviewStorageKey(ERASURE_PREFIX + saved.credential.conversationId)).toBe(true);
    expect(isReviewStorageKey(null)).toBe(true);
    expect(isReviewStorageKey('kadvora-theme')).toBe(false);
  });

  it('purges expired erasure keys independently without opening the chat panel', () => {
    const older = proof();
    rememberProof(older);
    vi.advanceTimersByTime(IDLE_PERIOD);
    const newer = proof();
    rememberProof(newer);
    setObjection(true);
    vi.advanceTimersByTime(REVIEW_PERIOD - IDLE_PERIOD);
    purgeExpiredKeys();
    expect(device.has(ERASURE_PREFIX + older.conversationId)).toBe(false);
    expect(device.has(ERASURE_PREFIX + newer.conversationId)).toBe(true);
    expect(reviewPreference()).toBe('objected');
  });

  it('reports only explicitly selected turns and removes receipts when the archive or report is erased', () => {
    const archive = proof(),
      report = proof();
    rememberProof(archive);
    rememberProof(report);
    const receipt = '1700000000000.m.' + 'a'.repeat(64);
    const entry = { ...row, receipt, receiptVersion: interest.consentVersion, archiveIds: [] };
    const initial = saveSession([
      { ...entry, archiveIds: [archive.conversationId] },
      { ...entry, id: 'second', question: 'Second' },
      { ...entry, id: 'third' },
    ]);
    expect(selectedTurns(initial.history, interest.consentVersion, [])).toEqual([]);
    expect(selectedTurns(initial.history, interest.consentVersion, ['second'])).toEqual([
      { question: 'Second', answer: row.answer, receipt },
    ]);
    const sent = markReported(initial, ['second'], report.conversationId);
    expect(sent.expiresAt).toBe(initial.expiresAt);
    expect(JSON.stringify([...device])).not.toContain(receipt);
    forgetProof(archive.conversationId);
    expect(reportableTurns(readSession().history, interest.consentVersion).map((t) => t.id)).toEqual([
      'second',
      'third',
    ]);
    const erased = invalidateReceipts(sent, report.conversationId);
    expect(erased.expiresAt).toEqual(initial.expiresAt);
    expect(erased.history).toHaveLength(3);
    expect(selectedTurns(erased.history, interest.consentVersion, [row.id, 'second'])).toEqual([]);
    expect(reportableTurns(readSession().history, interest.consentVersion).map((t) => t.id)).toEqual([
      'third',
    ]);
  });

  it('rejects credentials and removes avoidable personal data before networking', () => {
    expect(prepareQuestion('password: sensitive')).toBeNull();
    expect(prepareQuestion('a'.repeat(401))).toBeNull();
    const question = prepareQuestion('Email a@example.org or call +34 600 000 000 from 192.0.2.1');
    expect(question).not.toBeNull();
    expect(question).not.toMatch(/example|600|192/);
  });

  it('does not send the transcript or access credential without permission', () => {
    const saved = proof();
    rememberProof(saved);
    const body = questionPayload('es', [row], 'New question', false, null);
    expect(body.archive).toBe(false);
    expect(JSON.stringify(body)).not.toMatch(
      /conversationId|deleteToken|consentVersion|First|project-slug/,
    );
    const allowed = questionPayload('es', [row], 'New question', true, saved);
    expect(allowed).toMatchObject({ ...saved, archive: true, newChat: false, project: row.project });
    expect(allowed.messages).toEqual([{ role: 'user', content: 'New question' }]);
  });

  it('clears local chat history separately from server erasure access', () => {
    const saved = proof();
    expect(saved.deleteToken).not.toEqual(saved.conversationId);
    rememberProof(saved);
    saveSession([row]);
    saveSession([]);
    expect(readSession().history).toHaveLength(0);
    expect(readProofs()).toEqual([saved]);
    saveSession([row]);
    forgetProof(saved.conversationId);
    expect(readProofs()).toEqual([]);
    expect(readSession().history).toEqual([row]);
  });

  it('bounds local history and expires both stores without extending archive lifetime', () => {
    const saved = proof();
    rememberProof(saved);
    saveSession(Array.from({ length: 51 }, (_, i) => ({ ...row, id: String(i) })));
    expect(readSession().history).toHaveLength(50);
    expect(readSession().history[0].id).toBe('1');
    vi.advanceTimersByTime(IDLE_PERIOD);
    expect(readSession().history).toHaveLength(0);
    expect(readProofs()).toEqual([saved]);
    rememberProof(saved);
    vi.advanceTimersByTime(REVIEW_PERIOD - IDLE_PERIOD);
    expect(readProofs()).toEqual([]);
    expect(storage.size).toBe(0);
  });

  it('does not promise archive management when tab storage is unavailable', () => {
    vi.stubGlobal('sessionStorage', undefined);
    expect(credentialForReview(interest, [], thread)).toBeNull();
    expect(saveSession([row]).history).toEqual([row]);
  });
});
