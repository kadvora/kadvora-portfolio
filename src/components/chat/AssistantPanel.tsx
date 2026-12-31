import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Send, ShieldCheck, Trash2, X } from 'lucide-react';
import {
  ChatStatusSchema,
  ChatSuccessResponseSchema,
  MAX_MESSAGE_CHARS,
  type ChatStatus,
  type ArchiveProof,
} from '@/lib/chat/contract';
import type { Opening, PortfolioAssistantProps } from './PortfolioAssistant';
import {
  prepareQuestion,
  questionPayload,
  readProofs,
  credentialForReview,
  closeArchive,
  reportableTurns,
  shouldArchive,
  reviewPreference,
  setObjection,
  readSession,
  forgetProof,
  markReported,
  invalidateReceipts,
  selectedTurns,
  saveSession,
  createId,
  REVIEW_PERIOD,
} from './session';
import SafeMarkdown from './SafeMarkdown';
import { isReviewStorageKey } from './device';

interface Props extends PortfolioAssistantProps {
  opening: Opening | null;
  close: () => void;
}
type Action = 'ask' | 'delete' | 'appeal' | 'report';
type Screen = 'chat' | 'manage' | 'delete' | 'report';

export default function AssistantPanel({
  locale,
  copy,
  contactEmail,
  notice,
  externalHint,
  enabled,
  projectsVisible,
  opening,
  close,
}: Props) {
  const [session, setSession] = useState(readSession);
  const [proofs, setProofs] = useState(() => readProofs());
  const [threadId, setThreadId] = useState(createId);
  const [chosen, setChosen] = useState<string[]>([]);
  const [linkedRef, setLinkedRef] = useState<string>();
  const [selected, setSelected] = useState<ArchiveProof>();
  const [preference, setPreference] = useState(reviewPreference);
  const [allowedVersion, setAllowedVersion] = useState<string>();
  const [status, setStatus] = useState<ChatStatus>();
  const [screen, setScreen] = useState<Screen>('chat');
  const [input, setInput] = useState('');
  const [pending, setPending] = useState('');
  const [busy, setBusy] = useState<Action>();
  const [seenNotice, setSeenNotice] = useState<string>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const settingsRef = useRef<HTMLButtonElement>(null);
  const active = useRef<AbortController | null>(null);
  const open = !!opening;
  const { history } = session;
  const eligible = status?.archiveEnabled ? reportableTurns(history, status.consentVersion) : [];
  const report = status?.archiveEnabled ? selectedTurns(history, status.consentVersion, chosen) : [];
  const rightsEmail = notice.email || contactEmail;
  const canChat = enabled && status?.enabled && !status.blocked;
  const noticeKey =
    status &&
    JSON.stringify([
      locale,
      status.reviewMode,
      status.consentVersion,
      status.live,
      status.maxStrikes,
      status.blockHours,
      status.perMinute,
      status.perDay,
      notice,
    ]);
  const showNotice = status && seenNotice !== noticeKey;
  const interest = status?.reviewMode === 'interest' && status.archiveEnabled;
  const saving = !!status && shouldArchive(status, preference, allowedVersion);
  const currentProof = proofs.find(
    (item) =>
      item.threadId === threadId &&
      !item.reportId &&
      !item.closed &&
      item.consentVersion === status?.consentVersion,
  );
  const management = screen !== 'chat';
  const chatDisabled = !canChat || !!busy || failed;

  useEffect(() => {
    if (!opening) {
      setStatus(undefined);
      return;
    }
    setScreen(opening.manage ? 'manage' : 'chat');
    if (opening.prompt) setInput(opening.prompt.slice(0, MAX_MESSAGE_CHARS));
    closeRef.current?.focus({ preventScroll: true });
  }, [opening]);

  useEffect(() => {
    if (!open || busy) return;
    const controller = new AbortController();
    const update = () => {
      if (document.hidden) return;
      void fetch('/api/chat', { signal: controller.signal, cache: 'no-store' })
        .then(async (response) => {
          if (!response.ok) throw new Error();
          const next = ChatStatusSchema.parse(await response.json());
          if (controller.signal.aborted) return;
          setStatus(next);
          setFailed(false);
          setAllowedVersion((previous) =>
            next.archiveEnabled && next.reviewMode === 'consent' && previous === next.consentVersion
              ? previous
              : undefined,
          );
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(true);
        });
    };
    update();
    document.addEventListener('visibilitychange', update);
    const timer =
      status?.expiresAt && status.expiresAt > Date.now()
        ? window.setTimeout(update, Math.min(2_000_000_000, status.expiresAt - Date.now() + 100))
        : undefined;
    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', update);
      window.clearTimeout(timer);
    };
  }, [open, busy, status?.expiresAt, refresh]);

  useEffect(() => () => active.current?.abort(), []);

  const clearTab = useCallback(() => {
    setSeenNotice(undefined);
    setSession(saveSession([]));
    setThreadId(createId());
    setChosen([]);
    setAllowedVersion(undefined);
    setInput('');
    setMessage('');
    setError('');
  }, []);

  useEffect(() => {
    const sync = () => {
      const current = reviewPreference();
      setPreference(current);
      if (current !== 'default') setAllowedVersion(undefined);
      setProofs((previous) => readProofs(previous));
      setSession((previous) => invalidateReceipts(previous));
      setChosen([]);
      setLinkedRef(undefined);
    };
    const storage = (event: StorageEvent) => {
      if (isReviewStorageKey(event.key)) sync();
    };
    window.addEventListener('storage', storage);
    window.addEventListener('pageshow', sync);
    return () => {
      window.removeEventListener('storage', storage);
      window.removeEventListener('pageshow', sync);
    };
  }, []);

  useEffect(() => {
    const expire = () => {
      if (session.expiresAt && session.expiresAt <= Date.now()) clearTab();
      const current = proofs.filter((item) => item.archiveStartedAt + REVIEW_PERIOD > Date.now());
      if (current.length < proofs.length) {
        for (const proof of proofs) if (!current.includes(proof)) forgetProof(proof.conversationId);
        setProofs(current);
        setSelected(undefined);
        setScreen((previous) => (previous === 'delete' ? 'manage' : previous));
        setAllowedVersion(undefined);
        setSeenNotice(undefined);
        setMessage(copy.expired);
      }
    };
    expire();
    const timer =
      session.expiresAt > Date.now() ? window.setTimeout(expire, session.expiresAt - Date.now()) : undefined;
    const interval = proofs.length ? window.setInterval(expire, 60_000) : undefined;
    document.addEventListener('visibilitychange', expire);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [session.expiresAt, proofs, clearTab, copy.expired]);

  useEffect(() => {
    if (!open || !feedRef.current) return;
    const feed = feedRef.current;
    const scroll = !management && (history.length || pending);
    feed.scrollTop = scroll ? feed.scrollHeight : 0;
  }, [history, pending, open, management, screen]);

  useEffect(() => {
    if (open && management) closeRef.current?.focus({ preventScroll: true });
  }, [screen, open, management]);

  async function submit(action: Action, raw = '') {
    if (active.current || !status) return;
    setError('');
    setMessage('');
    if (session.expiresAt && session.expiresAt <= Date.now()) {
      clearTab();
      if (action === 'ask' || action === 'report') return;
    }
    if (action === 'report') {
      const current = invalidateReceipts(session);
      if (current !== session || !report.length || !status.archiveEnabled) {
        setSession(current);
        setChosen([]);
        return;
      }
    }
    const question = prepareQuestion(raw) ?? '';
    if (action === 'ask') {
      if (chatDisabled || !raw.trim()) return;
      if (!question) {
        setError(copy.sensitive);
        return;
      }
    }

    const controller = new AbortController();
    active.current = controller;
    setBusy(action);
    try {
      // A voluntary error report is always confirmed separately, even after an objection.
      const appealRef = action === 'report' && linkedRef === status.ref ? linkedRef : undefined;
      const archiving = action === 'report' || (action === 'ask' && saving);
      let credential = null;
      if (archiving) {
        const currentPreference = reviewPreference();
        if (action === 'ask' && interest && currentPreference === 'objected') {
          setPreference('objected');
        } else {
          const saved = credentialForReview(status, proofs, {
            threadId,
            ...(action === 'report'
              ? { reportId: chosen.slice().sort().join(','), linkedReport: !!appealRef }
              : {}),
          });
          if (!saved) {
            setAllowedVersion(undefined);
            setPreference('unavailable');
            if (action === 'report') {
              setError(copy.storageRequired);
              return;
            }
          } else {
            credential = saved.credential;
            setProofs(saved.proofs);
          }
        }
      }
      let payload;
      if (action === 'ask') {
        setPending(question);
        setInput('');
        payload = questionPayload(locale, history, question, projectsVisible, credential);
      } else if (action === 'report') {
        payload = { report, locale, ...credential, ...(appealRef ? { appealRef } : {}) };
      } else if (action === 'delete') {
        setAllowedVersion(undefined);
        if (!selected) return;
        if (interest) setPreference(setObjection(true));
        payload = { action, conversationId: selected.conversationId, deleteToken: selected.deleteToken };
      } else payload = { action };

      const response = await fetch('/api/chat', {
        method: 'POST',
        cache: 'no-store',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(action === 'report' ? { 'X-Chat-Review': '1' } : {}),
        },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      const next = ChatStatusSchema.safeParse(result.state);
      if (next.success) setStatus(next.data);
      if (credential && (result.archiveFull === true || result.code === 'ARCHIVE_FULL')) {
        const id = credential.conversationId;
        setProofs((previous) => closeArchive(previous, id));
      }
      if (!response.ok || result.ok !== true) {
        if (action === 'ask') setInput(question);
        if (result.code === 'ARCHIVE_FULL') setError(copy.archiveFull);
        else if (result.code === 'ARCHIVE_EXPIRED') {
          setAllowedVersion(undefined);
          if (interest) setPreference(setObjection(true));
          setSeenNotice(undefined);
          setError(copy.expired);
        } else if (result.code === 'DUPLICATE') setError(copy.duplicate);
        else if (response.status === 429) setError(copy.fallbackRateLimit);
        else if (response.status === 402) setError(copy.fallbackQuota);
        else if (response.status !== 403) setError(action === 'ask' ? copy.fallbackTitle : copy.reportFailed);
        return;
      }
      if (action === 'ask') {
        const parsed = ChatSuccessResponseSchema.parse(result);
        const turn = {
          id: createId(),
          question,
          answer: parsed.reply,
          receipt: parsed.receipt,
          receiptVersion: status.consentVersion,
          archiveIds: credential && parsed.archived ? [credential.conversationId] : [],
          project: parsed.project,
        };
        setSeenNotice(noticeKey);
        // Another tab can erase a copy while this request is in flight.
        setSession((previous) =>
          invalidateReceipts(
            saveSession([...(previous.expiresAt > Date.now() ? previous.history : []), turn]),
          ),
        );
        if (credential && !parsed.archived) setError(copy.unsaved);
      } else {
        setScreen('manage');
        if (action === 'delete') {
          if (!selected) return;
          forgetProof(selected.conversationId);
          setSession((previous) => invalidateReceipts(previous, selected.conversationId));
          setProofs((previous) => previous.filter((item) => item.conversationId !== selected.conversationId));
          setChosen([]);
          setSelected(undefined);
          setMessage(copy.deleted);
        } else if (action === 'report' && credential) {
          const id = credential.conversationId;
          setSession((previous) => invalidateReceipts(markReported(previous, chosen, id)));
          setChosen([]);
          setLinkedRef(undefined);
          setMessage(copy.reported);
        }
      }
    } catch {
      if (!controller.signal.aborted) {
        if (action === 'ask') setInput(question);
        setError(action === 'ask' ? copy.fallbackTitle : copy.reportFailed);
      }
    } finally {
      active.current = null;
      setPending('');
      setBusy(undefined);
    }
  }

  const toggleConsent = (checked: boolean) => {
    setAllowedVersion(checked ? status?.consentVersion : undefined);
    if (!checked && currentProof) {
      setSelected(currentProof);
      setScreen('delete');
    }
  };
  const optOut = () => {
    if (active.current) return;
    setPreference(setObjection(true));
    setMessage('');
    setError('');
  };
  const permission = canChat &&
    status?.archiveEnabled &&
    status.reviewMode === 'consent' &&
    preference !== 'unavailable' && (
      <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-[var(--bg)] p-3 leading-snug text-[var(--fg)]">
        <input
          type="checkbox"
          checked={saving}
          disabled={!!busy}
          className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
          onChange={(event) => toggleConsent(event.currentTarget.checked)}
        />
        {copy.consent}
      </label>
    );
  const firstLayer = status && (
    <div className="space-y-4 leading-relaxed text-[var(--fg-muted)]">
      <p>
        {notice.owner || 'Alberto Brunet Llinas'} {copy.processing} {notice.basis}{' '}
        {status.live
          ? `${status.provider === 'vertex' ? copy.vertexPrivacy : copy.livePrivacy} ${notice.transfers}`
          : copy.privacyNotice}{' '}
        {copy.avoid}
      </p>
      <p>
        {copy.warningNote
          .replace('{count}', String(status.maxStrikes))
          .replace('{hours}', String(status.blockHours))}{' '}
        {copy.usage.replace('{minutes}', String(status.perMinute)).replace('{days}', String(status.perDay))}
      </p>
      {permission}
      {status.reviewMode === 'off' && <p>{copy.off}</p>}
      {interest && preference !== 'unavailable' && (
        <div>
          <p>{saving ? copy.interest : copy.objected}</p>
          <button
            type="button"
            className="chat-link"
            disabled={!!busy}
            onClick={saving ? optOut : () => setPreference(setObjection(false))}
          >
            {saving ? copy.object : copy.resume}
          </button>
        </div>
      )}
    </div>
  );
  const privacyLink = (
    <a className="chat-link" href={`/${locale}/privacy/`}>
      {copy.privacy}
    </a>
  );
  const contact = (
    <a className="chat-link" href={`mailto:${rightsEmail}`}>
      {rightsEmail}
    </a>
  );

  return (
    <div className="flex h-full flex-col overflow-y-auto overscroll-contain sm:h-[min(600px,calc(100dvh-7rem))]">
      <header className="flex max-sm:sticky max-sm:top-0 max-sm:z-10 max-sm:shrink-0 max-sm:bg-[var(--surface)] items-center justify-between gap-1 border-b border-[var(--border)] px-3 py-2">
        <h2 className="pl-1 text-base font-bold leading-tight">
          {management ? copy.manage : status?.live ? copy.aiHeading : copy.heading}
        </h2>
        <div className="flex shrink-0">
          {!management && history.length > 0 && (
            <button
              type="button"
              className="icon-button"
              disabled={!!busy}
              title={copy.clear}
              aria-label={copy.clear}
              onClick={clearTab}
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          )}
          <button
            ref={closeRef}
            type="button"
            className="icon-button"
            onClick={close}
            aria-label={copy.closePanel}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div ref={feedRef} className="chat-scroll space-y-4 p-4 text-sm">
        {failed && (
          <div role="alert">
            {copy.fallbackTitle} {contact}{' '}
            <button type="button" className="chat-link" onClick={() => setRefresh((v) => v + 1)}>
              {copy.retry}
            </button>
          </div>
        )}
        {!failed && !status && <p role="status">{copy.loading}</p>}
        {status && !canChat && !status.blocked && (
          <p>
            {copy.unavailable} {contact}
          </p>
        )}
        {management && (
          <>
            {screen === 'manage' && (
              <>
                {firstLayer}
                <p>{privacyLink}</p>
                {proofs.length > 0 && <p>{copy.separate}</p>}
                {[...proofs].reverse().map((proof) => (
                  <details
                    key={proof.conversationId}
                    open={proofs.length === 1}
                    className="border-b border-[var(--border)] pb-2"
                  >
                    <summary className="cursor-pointer py-2 font-medium">
                      {proof.linkedReport
                        ? copy.linked
                        : proof.isReport
                          ? copy.reportLabel
                          : copy.archiveLabel}
                      {' · '}
                      {new Date(proof.archiveStartedAt).toLocaleString(locale, {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                      {' · '}
                      {proof.conversationId.slice(0, 6)}
                    </summary>
                    <p>
                      {copy.reference} <code className="text-xs">{proof.conversationId}</code>
                    </p>
                    <button
                      type="button"
                      className="chat-link"
                      disabled={!!busy}
                      onClick={() => {
                        setSelected(proof);
                        setScreen('delete');
                      }}
                    >
                      {status?.reviewMode === 'consent' && currentProof === proof ? copy.delete : copy.erase}
                    </button>
                  </details>
                ))}
                {history.length > 0 && (
                  <div className="flex flex-wrap gap-x-4">
                    <button type="button" disabled={!!busy} className="chat-link" onClick={clearTab}>
                      <Trash2 className="mr-1 inline" aria-hidden="true" size={14} />
                      {copy.clear}
                    </button>
                    {status?.archiveEnabled && preference !== 'unavailable' && eligible.length > 0 && (
                      <button
                        type="button"
                        className="chat-link"
                        disabled={!!busy}
                        onClick={() => {
                          setLinkedRef(undefined);
                          setChosen([]);
                          setScreen('report');
                        }}
                      >
                        {copy.report}
                      </button>
                    )}
                  </div>
                )}
                {message && <p role="status">{message}</p>}
                <p>{contact}</p>
              </>
            )}
            {(screen === 'delete' || screen === 'report') && (
              <div className="space-y-3">
                <p>{screen === 'delete' ? copy.deleting : copy.reportConsent}</p>
                {screen === 'report' && (
                  <fieldset disabled={!!busy} className="space-y-2">
                    <legend className="font-medium">{copy.chooseTurns}</legend>
                    {eligible.map((turn, index) => (
                      <div key={turn.id} className="rounded-lg border border-[var(--border)] px-3 py-2">
                        <label className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            className="mt-1 size-4 shrink-0 accent-[var(--accent)]"
                            checked={chosen.includes(turn.id)}
                            onChange={(event) => {
                              const checked = event.currentTarget.checked;
                              setChosen((previous) =>
                                checked ? [...previous, turn.id] : previous.filter((id) => id !== turn.id),
                              );
                            }}
                          />
                          <span>
                            {index + 1}. {turn.question}
                          </span>
                        </label>
                        <details className="ml-6">
                          <summary className="chat-link cursor-pointer py-1">{copy.showAnswer}</summary>
                          <SafeMarkdown
                            content={turn.answer}
                            contactEmail={contactEmail}
                            externalHint={externalHint}
                          />
                        </details>
                      </div>
                    ))}
                  </fieldset>
                )}
                {screen === 'report' && status?.ref && (
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0 accent-[var(--accent)]"
                      checked={linkedRef === status.ref}
                      disabled={!!busy}
                      onChange={(event) => setLinkedRef(event.currentTarget.checked ? status.ref : undefined)}
                    />
                    <span>
                      {copy.appealLink} <code>{status.ref}</code>
                    </span>
                  </label>
                )}
                {screen === 'delete' && (
                  <p>
                    {copy.reference} <code className="text-xs">{selected?.conversationId}</code>
                  </p>
                )}
                <div className="flex flex-wrap gap-3">
                  <button
                    className="btn-accent min-h-11 rounded-lg px-4 font-semibold"
                    type="button"
                    disabled={!!busy || (screen === 'report' && !report.length)}
                    onClick={() => void submit(screen)}
                  >
                    {screen === 'delete' ? copy.deleteConfirm : copy.confirm}
                  </button>
                  <button
                    type="button"
                    className="chat-link"
                    disabled={!!busy}
                    onClick={() => setScreen('manage')}
                  >
                    {copy.cancel}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        {!management && (
          <>
            {!history.length && !pending && canChat && (
              <>
                <p className="font-display text-xl font-bold leading-tight">{copy.welcome}</p>
                <div className="chat-suggestions">
                  {copy.suggestions.map(
                    (suggestion, index) =>
                      (projectsVisible || index !== 2) && (
                        <button
                          key={suggestion}
                          type="button"
                          disabled={chatDisabled}
                          onClick={() => void submit('ask', suggestion)}
                        >
                          {suggestion}
                          <ArrowRight size={16} aria-hidden="true" />
                        </button>
                      ),
                  )}
                </div>
              </>
            )}
            <div role="log" aria-live="polite" aria-relevant="additions" className="space-y-3">
              {history.map((turn) => (
                <div key={turn.id} className="space-y-3">
                  <p className="ml-auto w-fit max-w-[90%] rounded-xl bg-[var(--accent)] px-4 py-2 text-[var(--accent-fg)]">
                    {turn.question}
                  </p>
                  <div className="rounded-xl bg-[var(--bg)] px-4 py-3">
                    <SafeMarkdown
                      content={turn.answer}
                      contactEmail={contactEmail}
                      externalHint={externalHint}
                    />
                  </div>
                </div>
              ))}
              {pending && (
                <>
                  <p className="text-right">{pending}</p>
                  <p>{copy.sending}</p>
                </>
              )}
            </div>
          </>
        )}
      </div>
      <div className="space-y-1 border-t border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[.8125rem]">
        {!!status?.strikes && (
          <div role="status">
            <p>
              <strong>
                {copy.warning} {status.strikes}/{status.maxStrikes}
              </strong>{' '}
              {status.blocked
                ? `${copy.blockReason} ${copy.blocked} ${new Date(status.expiresAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}. ${copy.shared}`
                : copy.warningNote
                    .replace('{count}', String(status.maxStrikes))
                    .replace('{hours}', String(status.blockHours))}
            </p>
            {status.ref ? (
              <p>
                {copy.appealed} <code>{status.ref}</code>
              </p>
            ) : (
              <button
                type="button"
                className="chat-link"
                disabled={!!busy}
                onClick={() => void submit('appeal')}
              >
                {copy.appeal}
              </button>
            )}
            {status.blocked && <p>{contact}</p>}
          </div>
        )}
        {status?.archiveEnabled && preference === 'unavailable' && (
          <p role="status">{copy.storageRequired}</p>
        )}
        {error && (
          <p role="alert">
            {error} {error !== copy.sensitive && error !== copy.archiveFull && contact}
          </p>
        )}
        {management ? (
          <button
            type="button"
            className="chat-link"
            onClick={() => {
              if (!enabled) return close();
              setScreen('chat');
              requestAnimationFrame(() => {
                if (document.activeElement === document.body) {
                  settingsRef.current?.focus({ preventScroll: true });
                }
              });
            }}
          >
            {enabled ? copy.back : copy.closePanel}
          </button>
        ) : (
          <>
            {status?.reviewMode === 'consent' && saving && (
              <button
                type="button"
                className="chat-link"
                disabled={!!busy}
                onClick={() => toggleConsent(false)}
              >
                {copy.withdraw}
              </button>
            )}
            {interest && canChat && preference !== 'unavailable' && (
              <div id="chat-review" className="leading-snug">
                {saving ? (
                  <>
                    <p>{showNotice ? copy.interest : copy.saving}</p>
                    <button type="button" className="chat-link" disabled={!!busy} onClick={optOut}>
                      {copy.object}
                    </button>
                  </>
                ) : (
                  <p role="status">
                    {copy.objected}{' '}
                    {proofs.length > 0 && (
                      <button
                        type="button"
                        className="chat-link"
                        disabled={!!busy}
                        onClick={() => {
                          if (proofs.length === 1) {
                            setSelected(proofs[0]);
                            setScreen('delete');
                          } else setScreen('manage');
                        }}
                      >
                        {copy.erase}
                      </button>
                    )}
                  </p>
                )}
              </div>
            )}
            {showNotice && canChat && status.live && (
              <p id="chat-provider" className="text-xs text-[var(--fg-muted)]">
                {status.provider === 'vertex' ? copy.vertexPrivacy : copy.livePrivacy}
              </p>
            )}
            <button
              type="button"
              className="chat-settings"
              ref={settingsRef}
              onClick={() => setScreen('manage')}
            >
              <ShieldCheck size={16} aria-hidden="true" />
              {copy.settings}
            </button>
            {canChat && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  inputRef.current?.focus({ preventScroll: true });
                  void submit('ask', input);
                }}
              >
                <div className="flex items-center gap-2">
                  <input
                    ref={inputRef}
                    type="text"
                    autoComplete="off"
                    readOnly={chatDisabled}
                    aria-disabled={chatDisabled}
                    maxLength={MAX_MESSAGE_CHARS}
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    aria-label={copy.placeholder}
                    aria-describedby={
                      [
                        'chat-privacy-summary',
                        showNotice && status.live && 'chat-provider',
                        interest && preference !== 'unavailable' && 'chat-review',
                      ]
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    placeholder={copy.placeholder}
                    className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-base placeholder:text-[var(--fg-muted)]"
                  />
                  <button
                    type="submit"
                    className="btn-accent inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-3 font-semibold"
                    disabled={chatDisabled || !input.trim()}
                  >
                    <Send size={16} aria-hidden="true" />
                    <span className="sr-only sm:not-sr-only">{copy.send}</span>
                  </button>
                </div>
                <p className="mt-1 flex justify-between gap-3 text-xs text-[var(--fg-muted)]">
                  <span id="chat-privacy-summary">{saving && !interest ? copy.saving : copy.avoid}</span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">
                    {input.length}/{MAX_MESSAGE_CHARS}
                  </span>
                </p>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
