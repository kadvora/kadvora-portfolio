import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import type { Dictionary } from '@/i18n';
import type { ActiveLocale } from '@/lib/schemas/content';
import type { publicNotice } from '@/lib/legal';
import type AssistantPanel from './AssistantPanel';
import { purgeExpiredKeys } from './device';
import './assistant.css';

const GREETING_KEY = 'kadvora-greeting-seen';

export interface PortfolioAssistantProps {
  locale: ActiveLocale;
  copy: Dictionary['assistant'];
  contactEmail: string;
  externalHint: string;
  enabled: boolean;
  projectsVisible: boolean;
  notice: ReturnType<typeof publicNotice>['summary'];
}

export interface Opening {
  manage: boolean;
  prompt?: string;
}

export default function PortfolioAssistant(props: PortfolioAssistantProps) {
  const { copy, enabled } = props;
  const [interactive, setInteractive] = useState(false);
  useEffect(() => { setInteractive(true); }, []);
  const [opening, setOpening] = useState<Opening | null>(null);
  const [Panel, setPanel] = useState<typeof AssistantPanel>();
  const [failed, setFailed] = useState(false);
  const [greeting, setGreeting] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const panelId = useId();

  const open = useCallback(
    (request: Opening, source?: HTMLElement | null) => {
      if (!request.manage && !enabled) return;
      opener.current = source || triggerRef.current;
      setGreeting(false);
      setOpening(request);
      try {
        sessionStorage.setItem(GREETING_KEY, '1');
      } catch {
        /* Optional. */
      }
      if (!Panel) {
        setFailed(false);
        void import('./AssistantPanel').then(
          ({ default: Component }) => setPanel(() => Component),
          () => setFailed(true),
        );
      }
    },
    [enabled, Panel],
  );

  const close = useCallback(() => {
    setOpening(null);
    const target = opener.current?.isConnected ? opener.current : triggerRef.current;
    target?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!enabled || opening || Panel) return;
    try {
      if (sessionStorage.getItem(GREETING_KEY)) return;
    } catch {
      /* Optional. */
    }
    const timer = window.setTimeout(() => {
      if (window.scrollY > 80 || document.querySelector('dialog[open]')) return;
      if (matchMedia('(max-width: 1279px)').matches) return;
      setGreeting(true);
      try {
        sessionStorage.setItem(GREETING_KEY, '1');
      } catch {
        /* Optional. */
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [enabled, opening, Panel]);

  useEffect(() => {
    if (!greeting) return;
    const dismiss = () => setGreeting(false);
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    const timer = window.setTimeout(() => {
      if (!containerRef.current?.matches(':hover, :focus-within')) dismiss();
    }, 10000);
    window.addEventListener('scroll', dismiss, { once: true });
    window.addEventListener('keydown', onEscape);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('scroll', dismiss);
      window.removeEventListener('keydown', onEscape);
    };
  }, [greeting]);

  useEffect(() => {
    purgeExpiredKeys();
    const timer = window.setInterval(purgeExpiredKeys, 60_000);
    window.addEventListener('pageshow', purgeExpiredKeys);
    document.addEventListener('visibilitychange', purgeExpiredKeys);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pageshow', purgeExpiredKeys);
      document.removeEventListener('visibilitychange', purgeExpiredKeys);
    };
  }, []);

  useEffect(() => {
    // Drop old formats that did not have an expiry or a review permission.
    try {
      for (const key of ['kadvora-chat-v1', 'kadvora-chat-v2', 'kadvora-chat-v3']) {
        sessionStorage.removeItem(key);
      }
    } catch {
      /* Restricted browser. */
    }
    const showRights = () => {
      document.querySelectorAll<HTMLButtonElement>('[data-chat-rights]').forEach((el) => {
        el.hidden = false;
      });
    };
    const manage = (event: MouseEvent) => {
      const button =
        event.target instanceof Element && event.target.closest<HTMLElement>('[data-chat-rights]');
      if (button) open({ manage: true }, button);
    };
    const handleOpen = (event: Event) => {
      const prompt = (event as CustomEvent<Opening>).detail?.prompt;
      // Even if an older caller requested autoSend, show the current notice first.
      open(
        { manage: false, prompt: typeof prompt === 'string' ? prompt : undefined },
        document.activeElement instanceof HTMLElement ? document.activeElement : null,
      );
    };
    showRights();
    document.addEventListener('astro:page-load', showRights);
    document.addEventListener('click', manage);
    window.addEventListener('kadvora-chat:open', handleOpen);
    return () => {
      document.removeEventListener('astro:page-load', showRights);
      document.removeEventListener('click', manage);
      window.removeEventListener('kadvora-chat:open', handleOpen);
    };
  }, [open]);

  useEffect(() => {
    if (!opening) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) close();
    };
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setOpening(null);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    window.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      window.removeEventListener('keydown', escape);
    };
  }, [opening, close]);

  return (
    <div
      ref={containerRef}
      className="assistant-float"
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.defaultPrevented)
          return;
        const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]');
        if (link && !link.target && link.origin === window.location.origin) setOpening(null);
      }}
    >
      {enabled && greeting && !opening && (
        <div className="assistant-greeting">
          <button
            type="button"
            onClick={() => open({ manage: false })}
            className="min-h-11 pl-3 text-left text-sm leading-snug sm:pl-4"
          >
            {copy.greeting}
          </button>
          <button
            type="button"
            onClick={() => {
              setGreeting(false);
              triggerRef.current?.focus({ preventScroll: true });
            }}
            aria-label={copy.dismissGreeting}
            className="grid size-11 shrink-0 place-items-center text-[var(--fg-muted)] hover:text-[var(--fg)]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      {enabled && (
        <button
          ref={triggerRef}
          disabled={!interactive}
          type="button"
          onClick={opening ? close : () => open({ manage: false })}
          aria-expanded={!!opening}
          aria-controls={panelId}
          aria-label={opening ? copy.closePanel : copy.openFloating}
          title={opening ? copy.closePanel : copy.openFloating}
          className="assistant-launcher btn-accent"
        >
          {opening ? <X size={22} aria-hidden="true" /> : <MessageSquare size={22} aria-hidden="true" />}
        </button>
      )}
      <section
        id={panelId}
        aria-label={copy.heading}
        hidden={!opening}
        className="assistant-panel overflow-hidden bg-[var(--surface)] sm:w-[min(460px,calc(100vw-2rem))] sm:rounded-2xl"
        style={{ boxShadow: 'var(--shadow-floating)' }}
      >
        {Panel ? (
          <Panel {...props} opening={opening} close={close} />
        ) : (
          opening && (
            <div className="flex items-center justify-between gap-3 p-4 text-sm">
              {failed ? (
                <>
                  <a href={`mailto:${props.contactEmail}`}>{props.contactEmail}</a>
                  <button type="button" className="underline" onClick={() => open(opening, opener.current)}>
                    {copy.retry}
                  </button>
                </>
              ) : (
                <p role="status">{copy.loading}</p>
              )}
              <button type="button" className="icon-button" onClick={close} aria-label={copy.closePanel}>
                <X size={20} />
              </button>
            </div>
          )
        )}
      </section>
    </div>
  );
}
