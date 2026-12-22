import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type SubmitEvent,
  type ReactNode,
} from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FolderKanban,
  Globe,
  History,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  BlockItem,
  ConversationItem,
  ConversationMessage,
  AdminData,
  AdminActionPayload,
  AdminPostSuccess,
  AdminSection,
  SecuritySubtab,
  ToastItem,
  ConfirmModalState,
  BlockModalState,
  ReaderModalState,
  AdminSettings,
} from './types';
import {
  API_ENDPOINT,
  EMAIL_RE,
  FIELD_LABELS,
  formatDateTime,
  formatTimeOnly,
  formatMadridDateKey,
  formatRelativeExpiry,
  formatUsd,
  metricLabel,
  formatInt,
  isValidHttpsUrl,
  isRecord,
  parseErrorMessage,
  isAdminGetResponse,
  normalizeAdminData,
  cloneSettings,
  getDirtyFields,
  validateSettings,
  classifyHealth,
  buildOrderedProjects,
} from './presentation';
import { KadvoraMark, AccessibleDialog } from './Dialog';
import { ActivityChart, AssistantChart, BreakdownCard, HealthList } from './Charts';
import { AssistantUsage, IncidentDetails } from './AssistantUsage';
import { ContactInterest, ProjectInterest, interest, WeeklyComparison } from './Interest';
import './admin.css';

const needsAttention = (item: ConversationItem) =>
  !item.reviewed && (item.reported || item.unknown);
const normalizeSearch = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
type ReviewFilter = 'all' | 'attention' | 'pending' | 'reported' | 'unknown' | 'reviewed';

export default function Admin() {
  // Core auth & server state
  const [bootState, setBootState] = useState<'loading' | 'unauthenticated' | 'ready' | 'fatal'>(
    'loading',
  );
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [data, setData] = useState<AdminData | null>(null);
  const [draft, setDraft] = useState<AdminSettings | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number>(0);

  // Navigation & UI state
  const [section, setSection] = useState<AdminSection>('resumen');
  const [securityTab, setSecurityTab] = useState<SecuritySubtab>('bloqueos');
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);
  const [previewLocale, setPreviewLocale] = useState<'es' | 'en'>('es');

  // Login form state
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Action & feedback state
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Filters: Conversations
  const [convSearch, setConvSearch] = useState('');
  const [convWindow, setConvWindow] = useState<'all' | '24h' | '7d' | '30d'>('all');
  const [convExactDate, setConvExactDate] = useState('');
  const [convLocale, setConvLocale] = useState('all');
  const [convTopic, setConvTopic] = useState('all');
  const [convFilter, setConvFilter] = useState<ReviewFilter>('all');

  // Filters: Security (Blocks & Audit)
  const [blockFilter, setBlockFilter] = useState<'all' | 'active' | 'appealed' | 'inactive'>('all');
  const [blockSearch, setBlockSearch] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditOnlyRestorable, setAuditOnlyRestorable] = useState(false);

  // Modals (all using native accessible <dialog>)
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null);
  const [blockModal, setBlockModal] = useState<BlockModalState | null>(null);
  const [blockModalError, setBlockModalError] = useState<string | null>(null);
  const [readerModal, setReaderModal] = useState<ReaderModalState | null>(null);

  const toastSeqRef = useRef(0);
  const toastTimersRef = useRef<Set<number>>(new Set());
  const getAbortRef = useRef<AbortController | null>(null);
  const readAbortRef = useRef<AbortController | null>(null);
  const loginInputId = useId();
  const loginErrorId = useId();

  const pushToast = useCallback((kind: 'ok' | 'error', text: string) => {
    toastSeqRef.current += 1;
    const id = toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    const timerId = window.setTimeout(() => {
      toastTimersRef.current.delete(timerId);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
    toastTimersRef.current.add(timerId);
  }, []);

  const clearSessionState = useCallback(() => {
    setData(null);
    setDraft(null);
    setReaderModal(null);
    setBlockModal(null);
    setConfirmModal(null);
    setActionError(null);
    setLastSyncedAt(0);
  }, []);

  const fetchAdminState = useCallback(
    async (options?: {
      preserveDraft?: boolean;
      silent?: boolean;
      isBoot?: boolean;
    }): Promise<AdminData | null> => {
      getAbortRef.current?.abort();
      const controller = new AbortController();
      getAbortRef.current = controller;

      if (!options?.silent) {
        setRefreshing(true);
      }

      try {
        const response = await fetch(API_ENDPOINT, {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });

        let parsed: unknown = null;
        try {
          parsed = await response.json();
        } catch {
          parsed = null;
        }

        if (response.status === 401 || response.status === 403) {
          clearSessionState();
          setBootState('unauthenticated');
          return null;
        }

        if (!response.ok) {
          const message = parseErrorMessage(
            parsed,
            `Error del servidor (${response.status}) al cargar el panel.`,
          );
          if (options?.isBoot) {
            setFatalError(message);
            setBootState('fatal');
          } else {
            setActionError(message);
            pushToast('error', message);
          }
          return null;
        }

        if (!isAdminGetResponse(parsed)) {
          const message = 'La respuesta de /api/admin no coincide con el contrato esperado.';
          if (options?.isBoot) {
            setFatalError(message);
            setBootState('fatal');
          } else {
            setActionError(message);
          }
          return null;
        }

        if (!parsed.authenticated) {
          clearSessionState();
          setBootState('unauthenticated');
          return null;
        }

        const normalized = normalizeAdminData(parsed);
        setData(normalized);
        setLastSyncedAt(Date.now());
        setFatalError(null);
        setActionError(null);
        setBootState('ready');
        if (!options?.preserveDraft) {
          setDraft(cloneSettings(normalized.settings));
        }

        // Keep open conversation metadata synced if modal is open
        setReaderModal((prev) => {
          if (!prev) return null;
          const updated = normalized.conversations.find((c) => c.id === prev.conversation.id);
          return updated ? { ...prev, conversation: updated } : null;
        });

        return normalized;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
        const message = 'No se pudo conectar con /api/admin. Comprueba la red o el servidor.';
        if (options?.isBoot) {
          setFatalError(message);
          setBootState('fatal');
        } else {
          setActionError(message);
          pushToast('error', message);
        }
        return null;
      } finally {
        if (getAbortRef.current === controller) {
          getAbortRef.current = null;
        }
        setRefreshing(false);
      }
    },
    [clearSessionState, pushToast],
  );

  // Initial load & timer cleanup
  useEffect(() => {
    const timers = toastTimersRef.current;
    void fetchAdminState({ silent: true, isBoot: true });
    return () => {
      getAbortRef.current?.abort();
      readAbortRef.current?.abort();
      for (const timerId of timers) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, [fetchAdminState]);

  useEffect(() => {
    if (bootState !== 'ready' || !lastSyncedAt) return;
    const expiry = lastSyncedAt + 20 * 60_000;
    const lock = () => {
      if (Date.now() >= expiry) {
        getAbortRef.current?.abort();
        readAbortRef.current?.abort();
        clearSessionState();
        setBootState('unauthenticated');
      }
    };
    const timer = setTimeout(lock, Math.max(1, expiry - Date.now()));
    document.addEventListener('visibilitychange', lock);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', lock);
    };
  }, [bootState, lastSyncedAt, clearSessionState]);

  const postAdminAction = useCallback(
    async (
      payload: AdminActionPayload,
      signal?: AbortSignal,
    ): Promise<{ ok: true; data: AdminPostSuccess } | { ok: false; error: string }> => {
      try {
        const response = await fetch(API_ENDPOINT, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
          signal,
        });

        let parsed: unknown = null;
        try {
          parsed = await response.json();
        } catch {
          parsed = null;
        }

        if ([401, 403].includes(response.status) && payload.action !== 'login') {
          clearSessionState();
          setBootState('unauthenticated');
          return {
            ok: false,
            error: parseErrorMessage(parsed, 'La sesión ha caducado. Vuelve a iniciar sesión.'),
          };
        }

        if (!response.ok || !isRecord(parsed) || parsed.ok !== true) {
          return {
            ok: false,
            error: parseErrorMessage(parsed, `Operación rechazada (${response.status}).`),
          };
        }

        const messages = Array.isArray(parsed.messages)
          ? (parsed.messages.filter(
              (item): item is ConversationMessage =>
                isRecord(item) &&
                typeof item.question === 'string' &&
                typeof item.answer === 'string' &&
                typeof item.at === 'number',
            ) as ConversationMessage[])
          : undefined;

        setLastSyncedAt(Date.now());
        return { ok: true, data: { ok: true, messages } };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return { ok: false, error: 'Petición cancelada.' };
        }
        return {
          ok: false,
          error: 'No se pudo completar la petición con /api/admin.',
        };
      }
    },
    [clearSessionState],
  );

  /* --------------------------------------------------------------------------
     Derived Operational Metrics & Validation
     -------------------------------------------------------------------------- */

  const dirtyFields = useMemo(() => {
    if (!data || !draft) return [];
    return getDirtyFields(draft, data.settings);
  }, [data, draft]);

  const isDirty = dirtyFields.length > 0;
  useEffect(() => {
    const target = readerModal?.conversation;
    if (!target) return;
    const expire = () => {
      if (Date.now() >= target.expiresAt) {
        readAbortRef.current?.abort();
        setReaderModal(null);
      }
    };
    const timer = setInterval(expire, 1000);
    document.addEventListener('visibilitychange', expire);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [readerModal?.conversation]);

  const validationErrors = useMemo(() => {
    if (!draft) return {};
    return validateSettings(draft);
  }, [draft]);

  const hasValidationErrors = Object.keys(validationErrors).length > 0;

  const orderedProjects = useMemo(() => {
    if (!data || !draft) return [];
    return buildOrderedProjects(data.projects, draft.order);
  }, [data, draft]);

  const visibleProjectCount = useMemo(() => {
    if (!draft) return 0;
    const hiddenSet = new Set(draft.hidden);
    return orderedProjects.filter((p) => !hiddenSet.has(p.slug)).length;
  }, [draft, orderedProjects]);

  const sortedDays = useMemo(() => {
    if (!data) return [];
    return [...data.metrics.days].sort((a, b) => a.date.localeCompare(b.date));
  }, [data]);

  const windowDays = useMemo(() => sortedDays.slice(-rangeDays), [sortedDays, rangeDays]);

  const stats = useMemo(() => interest(windowDays), [windowDays]);
  const topicTitle = useCallback(
    (key: string) => {
      const labels: Record<string, string> = {
        identity: 'Sobre Alberto',
        experience: 'Experiencia',
        languages: 'Idiomas',
        education: 'Formación',
        stack: 'Tecnologías',
        automation: 'Automatización',
        projects: 'Proyectos',
        contact: 'Contacto y disponibilidad',
        rates: 'Condiciones de contratación',
        workflow: 'Proceso de desarrollo',
        incidents: 'Incidencias',
        liveMedia: 'Eventos en directo',
        unknown: 'Sin resolver',
        general: 'Consulta general',
        scope: 'Fuera de tema',
        policy: 'Normas del asistente',
        unrelated: 'Fuera de tema',
        greeting: 'Saludos',
        site: 'Navegación',
        portfolio: 'Portfolio',
        error: 'Error',
        other: 'Otros',
        review: 'Informe voluntario',
        'bio.career': 'Trayectoria',
        'bio.cloud': 'Cloud',
        'bio.lab': 'Infraestructura personal',
        'bio.containers': 'Contenedores',
        'bio.automationDesign': 'Diseño de automatizaciones',
        'bio.aiApps': 'Aplicaciones de IA',
        'bio.agents': 'Agentes de IA',
        'bio.magento': 'Magento',
        'bio.data': 'Bases de datos',
        'bio.delivery': 'Pruebas y despliegues',
        'bio.diagnostics': 'Diagnóstico',
        'bio.integrations': 'Integraciones',
        'bio.coding': 'Desarrollo',
      };
      return (
        labels[key] ??
        data?.metrics.exampleLabels?.[key] ??
        data?.projects.find((p) => p.slug === key.split('.')[0])?.title ??
        'Otros'
      );
    },
    [data],
  );
  function breakdown(key: 'topics' | 'links' | 'routes') {
    const counts: Record<string, number> = {};
    for (const day of windowDays)
      for (const [k, v] of Object.entries(day[key] ?? {})) {
        if (key === 'topics' && k === 'error') continue;
        const label = key === 'topics' ? topicTitle(k) : metricLabel(key, k, data?.projects ?? []);
        counts[label] = (counts[label] ?? 0) + v;
      }
    return counts;
  }
  const [clock, setClock] = useState(0);
  const nowMs = Math.max(lastSyncedAt, clock);
  // Expiry is local presentation only. Never poll, renew the session or replace an unsaved draft.
  useEffect(() => {
    if (!data) return;
    const tick = () => setClock(Date.now());
    const now = Date.now();
    const next = [...data.blocks, ...data.conversations].reduce(
      (at, item) => (item.expiresAt > nowMs ? Math.min(at, item.expiresAt) : at),
      now + 30_000,
    );
    const timer = window.setTimeout(tick, Math.max(1, next - now));
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [data, nowMs]);

  const conversations = useMemo(
    () => (data?.conversations ?? []).filter((c) => c.expiresAt > nowMs),
    [data, nowMs],
  );
  const blocks = useMemo(
    () => (data?.blocks ?? []).filter((b) => b.expiresAt > nowMs),
    [data, nowMs],
  );
  const pendingReviewsCount = conversations.filter(needsAttention).length;
  const activeBlocksCount = blocks.filter((b) => b.active).length;
  function showAttention() {
    setConvSearch('');
    setConvLocale('all');
    setConvTopic('all');
    setConvWindow('all');
    setConvExactDate('');
    setConvFilter('attention');
    setSection('conversaciones');
  }

  const degradedHealthCount = useMemo(() => {
    if (!data) return 0;
    return data.health.filter((h) => classifyHealth(h.status).degraded).length;
  }, [data]);

  const availableLocales = useMemo(() => {
    return Array.from(new Set(conversations.map((c) => c.locale).filter(Boolean))).sort();
  }, [conversations]);

  const availableTopics = useMemo(() => {
    return Array.from(
      new Set(conversations.flatMap((c) => c.topics ?? [c.topic]).filter(Boolean)),
    ).sort();
  }, [conversations]);

  const filteredConversations = useMemo(() => {
    const referenceNow = nowMs;
    const query = normalizeSearch(convSearch.trim());
    return [...conversations]
      .sort((a, b) => b.at - a.at)
      .filter((item) => {
        if (convLocale !== 'all' && item.locale !== convLocale) return false;
        if (convTopic !== 'all' && !(item.topics ?? [item.topic]).includes(convTopic)) return false;
        if (convFilter === 'attention' && !needsAttention(item)) return false;
        if (convFilter === 'pending' && item.reviewed) return false;
        if (convFilter === 'reported' && !item.reported) return false;
        if (convFilter === 'unknown' && !item.unknown) return false;
        if (convFilter === 'reviewed' && !item.reviewed) return false;
        if (convWindow !== 'all' && referenceNow > 0) {
          const spanMs =
            convWindow === '24h' ? 86400000 : convWindow === '7d' ? 7 * 86400000 : 30 * 86400000;
          if (referenceNow - item.at > spanMs) return false;
        }
        if (convExactDate && formatMadridDateKey(item.at) !== convExactDate) return false;
        if (query) {
          const topics = (item.topics ?? [item.topic])
            .map((key) => key + ' ' + topicTitle(key))
            .join(' ');
          const hay = normalizeSearch([item.id, topics, item.ref, item.locale].join(' '));
          if (!hay.includes(query)) return false;
        }
        return true;
      });
  }, [
    topicTitle,
    nowMs,
    conversations,
    convSearch,
    convWindow,
    convExactDate,
    convLocale,
    convTopic,
    convFilter,
  ]);

  const filteredBlocks = useMemo(() => {
    const query = blockSearch.trim().toLowerCase();
    return [...blocks]
      .sort((a, b) => Number(b.active) - Number(a.active) || b.expiresAt - a.expiresAt)
      .filter((item) => {
        if (blockFilter === 'active' && !item.active) return false;
        if (blockFilter === 'inactive' && item.active) return false;
        if (blockFilter === 'appealed' && !item.ref) return false;
        if (query) {
          const hay = `${item.id} ${item.reason} ${item.ref ?? ''}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      });
  }, [blocks, blockFilter, blockSearch]);

  const filteredAudit = useMemo(() => {
    if (!data) return [];
    const query = auditSearch.trim().toLowerCase();
    return [...data.audit]
      .sort((a, b) => b.at - a.at)
      .filter((item) => {
        if (auditOnlyRestorable && typeof item.version !== 'number') return false;
        if (query) {
          const hay =
            `${item.actor} ${item.action} ${item.detail} v${item.version ?? ''}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      });
  }, [data, auditSearch, auditOnlyRestorable]);

  /* --------------------------------------------------------------------------
     Handlers (Login, Logout, Save, Restore, Projects, Conversations, Blocks)
     -------------------------------------------------------------------------- */

  const handleLogin = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loginBusy) return;
    const candidate = password;
    if (!candidate.trim()) {
      setLoginError('Introduce la contraseña de aplicación.');
      return;
    }

    setLoginBusy(true);
    setLoginError(null);
    const result = await postAdminAction({ action: 'login', password: candidate });
    setPassword('');
    setShowPassword(false);

    if (!result.ok) {
      setLoginError(result.error);
      setLoginBusy(false);
      return;
    }

    const refreshed = await fetchAdminState({ silent: true });
    setLoginBusy(false);
    if (!refreshed) {
      setLoginError('Acceso aceptado, pero no se pudo cargar el estado del panel.');
    }
  };

  const executeLogout = async () => {
    setBusyAction('logout');
    setActionError(null);
    const result = await postAdminAction({ action: 'logout' });
    setBusyAction(null);
    if (!result.ok) {
      setActionError(result.error);
      pushToast('error', result.error);
      return;
    }
    clearSessionState();
    await fetchAdminState({ silent: true });
  };

  const requestLogout = () => {
    if (isDirty) {
      setConfirmModal({
        title: 'Cerrar sesión con cambios sin guardar',
        description:
          'Tienes cambios pendientes en la configuración. Si cierras sesión ahora se descartarán.',
        confirmLabel: 'Descartar y cerrar sesión',
        danger: true,
        onConfirm: async () => {
          setConfirmModal(null);
          await executeLogout();
        },
      });
      return;
    }
    void executeLogout();
  };

  const handleSaveSettings = async () => {
    if (!data || !draft || busyAction) return;
    const errors = validateSettings(draft);
    if (Object.keys(errors).length > 0) {
      const firstKey = Object.keys(errors)[0] as keyof Omit<AdminSettings, 'version'>;
      const msg = errors[firstKey] ?? 'Revisa los campos marcados antes de guardar.';
      setActionError(`No se puede guardar (${FIELD_LABELS[firstKey]}): ${msg}`);
      if (
        firstKey === 'email' ||
        firstKey === 'personalGithub' ||
        firstKey === 'github' ||
        firstKey === 'linkedin'
      ) {
        setSection('portfolio');
      } else if (
        firstKey === 'budget' ||
        firstKey === 'perMinute' ||
        firstKey === 'perDay' ||
        firstKey === 'strikes' ||
        firstKey === 'banHours'
      ) {
        setSection('asistente');
      }
      return;
    }

    const normalizedOrder = buildOrderedProjects(data.projects, draft.order).map((p) => p.slug);
    const validSlugs = new Set(data.projects.map((p) => p.slug));
    const normalizedHidden = Array.from(new Set(draft.hidden.filter((s) => validSlugs.has(s))));

    const payloadSettings: AdminSettings = {
      version: draft.version,
      email: draft.email.trim(),
      personalGithub: draft.personalGithub.trim(),
      github: draft.github.trim(),
      linkedin: draft.linkedin.trim(),
      jobs: draft.jobs,
      freelance: draft.freelance,
      chat: draft.chat,
      budget: Number(draft.budget),
      perMinute: Math.round(draft.perMinute),
      perDay: Math.round(draft.perDay),
      strikes: Math.round(draft.strikes),
      banHours: Math.round(draft.banHours),
      order: normalizedOrder,
      hidden: normalizedHidden,
    };

    setBusyAction('save');
    setActionError(null);
    const result = await postAdminAction({ action: 'save', settings: payloadSettings });
    setBusyAction(null);

    if (!result.ok) {
      setActionError(result.error);
      pushToast('error', result.error);
      return;
    }

    const refreshed = await fetchAdminState();
    if (refreshed) {
      pushToast('ok', `Configuración guardada · v${refreshed.settings.version}`);
    }
  };

  const handleDiscardDraft = () => {
    if (!data) return;
    setDraft(cloneSettings(data.settings));
    setActionError(null);
  };

  const handleMoveProject = (slug: string, direction: -1 | 1) => {
    if (!data || !draft) return;
    const currentSlugs = buildOrderedProjects(data.projects, draft.order).map((p) => p.slug);
    const idx = currentSlugs.indexOf(slug);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= currentSlugs.length) return;
    const nextOrder = [...currentSlugs];
    [nextOrder[idx], nextOrder[targetIdx]] = [nextOrder[targetIdx], nextOrder[idx]];
    setDraft({ ...draft, order: nextOrder });
  };

  const handleToggleProjectVisible = (slug: string) => {
    if (!draft) return;
    const hiddenSet = new Set(draft.hidden);
    if (hiddenSet.has(slug)) {
      hiddenSet.delete(slug);
    } else {
      hiddenSet.add(slug);
    }
    setDraft({ ...draft, hidden: Array.from(hiddenSet) });
  };

  async function loadMore(section: 'blocks' | 'conversations') {
    if (!data || busyAction) return;
    const before = data.cursors[section];
    setBusyAction('next');
    try {
      const response = await fetch(
        API_ENDPOINT + '?' + new URLSearchParams({ more: section, before }),
        { cache: 'no-store' },
      );
      const result = await response.json();
      if (result.authenticated === false) {
        clearSessionState();
        setBootState('unauthenticated');
        return;
      }
      if (!response.ok || !Array.isArray(result.items)) throw new Error();
      setData((prev) => {
        if (!prev || prev.cursors[section] !== before) return prev;
        const seen = new Set(prev[section].map((item) => item.id));
        const extra = result.items.filter((item: { id: string }) => !seen.has(item.id));
        return {
          ...prev,
          [section]: [...prev[section], ...extra],
          cursors: { ...prev.cursors, [section]: result.cursor },
        };
      });
      setLastSyncedAt(Date.now());
    } catch {
      pushToast('error', 'No se pudo cargar la siguiente página.');
    } finally {
      setBusyAction(null);
    }
  }

  const handleReadConversation = async (conversation: ConversationItem) => {
    readAbortRef.current?.abort();
    const controller = new AbortController();
    readAbortRef.current = controller;

    setReaderModal({
      conversation,
      loading: true,
      error: null,
      messages: [],
    });

    const result = await postAdminAction(
      { action: 'read', id: conversation.id },
      controller.signal,
    );
    if (controller.signal.aborted) return;

    if (!result.ok) {
      setReaderModal((prev) =>
        prev && prev.conversation.id === conversation.id
          ? { ...prev, loading: false, error: result.error }
          : prev,
      );
      return;
    }

    setReaderModal((prev) =>
      prev && prev.conversation.id === conversation.id
        ? { ...prev, loading: false, error: null, messages: result.data.messages ?? [] }
        : prev,
    );
  };

  const handleReviewConversation = async (id: string) => {
    if (busyAction) return;
    setBusyAction(`review:${id}`);
    setActionError(null);
    const result = await postAdminAction({ action: 'review', id });
    setBusyAction(null);
    if (!result.ok) {
      setActionError(result.error);
      pushToast('error', result.error);
      return;
    }
    await fetchAdminState({ preserveDraft: isDirty });
    pushToast('ok', 'Conversación marcada como revisada.');
  };

  const requestDeleteConversation = (conversation: ConversationItem) => {
    setConfirmModal({
      title: 'Eliminar conversación',
      description: `Se eliminará definitivamente la transcripción ${conversation.id} (${conversation.count} turnos). Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar definitivamente',
      danger: true,
      onConfirm: async () => {
        setBusyAction(`delete:${conversation.id}`);
        const result = await postAdminAction({ action: 'delete', id: conversation.id });
        setBusyAction(null);
        if (!result.ok) {
          setActionError(result.error);
          pushToast('error', result.error);
          setConfirmModal(null);
          return;
        }
        setConfirmModal(null);
        setReaderModal((prev) => (prev?.conversation.id === conversation.id ? null : prev));
        await fetchAdminState({ preserveDraft: isDirty });
        pushToast('ok', 'Conversación eliminada.');
      },
    });
  };

  const openCreateBlockModal = () => {
    setBlockModalError(null);
    setBlockModal({
      mode: 'create',
      id: '',
      hours: String(data?.settings.banHours ?? 24),
      reason: '',
    });
  };

  const openExtendBlockModal = (item: BlockItem) => {
    setBlockModalError(null);
    setBlockModal({
      mode: 'extend',
      id: item.id,
      hours: String(data?.settings.banHours ?? 24),
      reason: item.reason,
      existingExpiresAt: item.expiresAt,
    });
  };

  const handleSubmitBlockModal = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!blockModal || busyAction) return;
    const cleanId = blockModal.id.trim();
    const hoursNum = Number(blockModal.hours);
    const cleanReason = blockModal.reason.trim();

    if (!cleanId) {
      setBlockModalError('Indica el identificador seudónimo a bloquear.');
      return;
    }
    if (!Number.isFinite(hoursNum) || hoursNum <= 0 || hoursNum > 720) {
      setBlockModalError('Indica una duración válida en horas (entre 1 y 720).');
      return;
    }
    if (!cleanReason) {
      setBlockModalError('Describe el motivo sin incluir datos personales.');
      return;
    }

    setBusyAction(`block:${cleanId}`);
    setBlockModalError(null);
    const result = await postAdminAction({
      action: 'block',
      id: cleanId,
      hours: Math.round(hoursNum),
      reason: cleanReason,
    });
    setBusyAction(null);

    if (!result.ok) {
      setBlockModalError(result.error);
      return;
    }

    setBlockModal(null);
    await fetchAdminState({ preserveDraft: isDirty });
    pushToast(
      'ok',
      blockModal.mode === 'extend'
        ? `Bloqueo actualizado (${Math.round(hoursNum)} h).`
        : `Bloqueo temporal aplicado (${Math.round(hoursNum)} h).`,
    );
  };

  const requestUnblock = (item: BlockItem) => {
    setConfirmModal({
      title: 'Quitar bloqueo y limpiar estado',
      description: `Se retirará el bloqueo activo del identificador seudónimo ${item.id}. El visitante podrá volver a consultar el asistente de inmediato.`,
      confirmLabel: 'Quitar bloqueo',
      onConfirm: async () => {
        setBusyAction(`unblock:${item.id}`);
        const result = await postAdminAction({ action: 'unblock', id: item.id });
        setBusyAction(null);
        setConfirmModal(null);
        if (!result.ok) {
          setActionError(result.error);
          pushToast('error', result.error);
          return;
        }
        await fetchAdminState({ preserveDraft: isDirty });
        pushToast('ok', `Bloqueo retirado para ${item.id}.`);
      },
    });
  };

  const requestRestoreVersion = (version: number) => {
    setConfirmModal({
      title: `Restaurar configuración v${version}`,
      description: `Se creará una nueva versión de ajustes con los valores de v${version}. Los datos caducados y las transcripciones borradas no se restauran.`,
      confirmLabel: `Restaurar v${version}`,
      onConfirm: async () => {
        setBusyAction(`restore:${version}`);
        if (!data) return;
        const result = await postAdminAction({
          action: 'restore',
          version,
          current: data.settings.version,
        });
        setBusyAction(null);
        setConfirmModal(null);
        if (!result.ok) {
          setActionError(result.error);
          pushToast('error', result.error);
          return;
        }
        const refreshed = await fetchAdminState();
        if (refreshed) {
          pushToast(
            'ok',
            `Restaurada v${version} como nueva versión v${refreshed.settings.version}.`,
          );
        }
      },
    });
  };

  /* --------------------------------------------------------------------------
     Gate Screens: Boot Loading / Fatal Error / Login
     -------------------------------------------------------------------------- */

  if (bootState === 'loading') {
    return (
      <div className="adm-root">
        <div className="adm-gate">
          <div className="adm-login-card" role="status" aria-live="polite">
            <div className="adm-brand-lockup">
              <KadvoraMark />
              <div>
                <span className="adm-brand-name">Kadvora</span>
                <span className="adm-brand-sub">Panel privado</span>
              </div>
            </div>
            <div className="adm-stack--sm adm-stack">
              <div className="adm-skeleton" style={{ width: '65%', height: '1.35rem' }} />
              <div className="adm-skeleton" style={{ width: '100%' }} />
              <div className="adm-skeleton" style={{ width: '82%' }} />
            </div>
            <p className="adm-muted adm-text-sm" style={{ margin: 0 }}>
              Verificando sesión activa…
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (bootState === 'fatal') {
    return (
      <div className="adm-root">
        <div className="adm-gate">
          <div className="adm-login-card" role="alert">
            <div className="adm-brand-lockup">
              <KadvoraMark />
              <div>
                <span className="adm-brand-name">Kadvora</span>
                <span className="adm-brand-sub">Panel privado</span>
              </div>
            </div>
            <div>
              <h1 className="adm-login-title">No se pudo iniciar el panel</h1>
              <p className="adm-login-desc">
                {fatalError ?? 'Error inesperado al consultar /api/admin.'}
              </p>
            </div>
            <button
              type="button"
              className="adm-btn adm-btn--primary adm-btn--full"
              onClick={() => {
                setBootState('loading');
                void fetchAdminState({ silent: true, isBoot: true });
              }}
            >
              <RefreshCw size={16} />
              Reintentar conexión
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (bootState === 'unauthenticated' || !data || !draft) {
    return (
      <div className="adm-root">
        <div className="adm-gate">
          <main className="adm-login-card">
            <div className="adm-brand-lockup">
              <KadvoraMark />
              <div>
                <span className="adm-brand-name">Kadvora</span>
                <span className="adm-brand-sub">Consola de gestión · kadvora.com</span>
              </div>
            </div>

            <div>
              <h1 className="adm-login-title">Verificación adicional</h1>
              <p className="adm-login-desc">Introduce la contraseña del panel para continuar.</p>
            </div>

            <form className="adm-login-form" onSubmit={handleLogin} noValidate>
              <div className="adm-field">
                <label className="adm-field-label" htmlFor={loginInputId}>
                  <span>Contraseña de aplicación</span>
                </label>
                <div className="adm-input-wrap">
                  <input
                    id={loginInputId}
                    type={showPassword ? 'text' : 'password'}
                    className="adm-input"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (loginError) setLoginError(null);
                    }}
                    autoComplete="current-password"
                    autoFocus
                    disabled={loginBusy}
                    aria-invalid={Boolean(loginError)}
                    aria-describedby={loginError ? loginErrorId : undefined}
                    placeholder="••••••••••••••••"
                  />
                  <button
                    type="button"
                    className="adm-input-suffix"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {loginError ? (
                  <p
                    id={loginErrorId}
                    className="adm-field-error"
                    role="alert"
                    style={{ margin: 0 }}
                  >
                    {loginError}
                  </p>
                ) : null}
              </div>

              <button
                type="submit"
                className="adm-btn adm-btn--primary adm-btn--full"
                disabled={loginBusy}
              >
                {loginBusy ? <Loader2 size={16} className="adm-spin" /> : <KeyRound size={16} />}
                {loginBusy ? 'Verificando acceso…' : 'Desbloquear panel'}
              </button>
            </form>

            <div className="adm-login-foot">
              <Lock size={14} aria-hidden="true" />
              <span>La sesión se cierra tras 20 minutos de inactividad.</span>
            </div>
          </main>
        </div>
      </div>
    );
  }

  /* --------------------------------------------------------------------------
     Authenticated Navigation Metadata
     -------------------------------------------------------------------------- */

  const navItems: Array<{
    id: AdminSection;
    label: string;
    shortLabel: string;
    icon: ReactNode;
    badge?: string | number;
    badgeTone?: 'warn' | 'danger';
  }> = [
    {
      id: 'resumen',
      label: 'Resumen',
      shortLabel: 'Resumen',
      icon: <LayoutDashboard size={17} aria-hidden="true" />,
      badge: data.alerts.length + degradedHealthCount || undefined,
      badgeTone: degradedHealthCount > 0 ? 'danger' : 'warn',
    },
    {
      id: 'proyectos',
      label: 'Proyectos',
      shortLabel: 'Proyectos',
      icon: <FolderKanban size={17} aria-hidden="true" />,
      badge: data.projects.length,
    },
    {
      id: 'portfolio',
      label: 'Portfolio y contactos',
      shortLabel: 'Portfolio',
      icon: <Globe size={17} aria-hidden="true" />,
    },
    {
      id: 'asistente',
      label: 'Asistente IA',
      shortLabel: 'Asistente',
      icon: <Bot size={17} aria-hidden="true" />,
    },
    {
      id: 'conversaciones',
      label: 'Conversaciones',
      shortLabel: 'Chats',
      icon: <MessageSquare size={17} aria-hidden="true" />,
      badge: data.cursors.conversations
        ? pendingReviewsCount + '+'
        : String(pendingReviewsCount || ''),
      badgeTone: 'warn',
    },
    {
      id: 'seguridad',
      label: 'Seguridad e historial',
      shortLabel: 'Seguridad',
      icon: <ShieldAlert size={17} aria-hidden="true" />,
      badge: data.cursors.blocks ? activeBlocksCount + '+' : String(activeBlocksCount || ''),
      badgeTone: 'danger',
    },
  ];

  const sectionHeaderMeta: Record<AdminSection, { title: string; subtitle: string }> = {
    resumen: {
      title: 'Resumen operativo',
      subtitle: 'Actividad del portfolio y asuntos que requieren atención.',
    },
    proyectos: {
      title: 'Proyectos del portfolio',
      subtitle: 'Orden público y visibilidad independiente del estado editorial en Git.',
    },
    portfolio: {
      title: 'Portfolio y contactos',
      subtitle: 'Enlaces validados y disponibilidad separada con vista previa ES / EN.',
    },
    asistente: {
      title: 'Asistente IA y presupuesto',
      subtitle: 'Estado del asistente, límites por IP y presupuesto en ciclos de 30 días.',
    },
    conversaciones: {
      title: 'Conversaciones y revisión',
      subtitle: 'Lectura segura en texto plano, revisión editorial y supresión.',
    },
    seguridad: {
      title: 'Seguridad, historial y servicios',
      subtitle: 'Bloqueos temporales, auditoría versionada, restauración y salud.',
    },
  };

  const analytics = section !== 'seguridad' && section !== 'conversaciones';
  const cycle = data.metrics.budget;
  const partial = !!data.cursors.conversations;
  const safeEmailHref = EMAIL_RE.test(draft.email.trim()) ? `mailto:${draft.email.trim()}` : null;

  /* --------------------------------------------------------------------------
     Render Authenticated App Shell
     -------------------------------------------------------------------------- */

  return (
    <div className="adm-root">
      {/* Live Toast Feedback */}
      <div className="adm-toast-region" aria-live="polite" aria-atomic="true">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`adm-toast ${toast.kind === 'ok' ? 'adm-toast--ok' : 'adm-toast--error'}`}
          >
            {toast.kind === 'ok' ? (
              <CheckCircle2 size={17} style={{ color: 'var(--adm-ok)', flexShrink: 0 }} />
            ) : (
              <AlertTriangle size={17} style={{ color: 'var(--adm-danger)', flexShrink: 0 }} />
            )}
            <span>{toast.text}</span>
          </div>
        ))}
      </div>

      {/* Mobile Sticky Navigation Bar */}
      <header className="adm-mobile-bar">
        <div className="adm-mobile-top">
          <div className="adm-brand-lockup">
            <KadvoraMark />
            <div>
              <span className="adm-brand-name">Kadvora</span>
              <span className="adm-brand-sub adm-mono">v{data.settings.version}</span>
            </div>
          </div>
          <div className="adm-row">
            <button
              type="button"
              className="adm-btn adm-btn--sm adm-btn--icon"
              onClick={() => void fetchAdminState({ preserveDraft: isDirty })}
              disabled={refreshing}
              aria-label="Actualizar datos"
            >
              <RefreshCw size={15} className={refreshing ? 'adm-spin' : undefined} />
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--sm"
              onClick={requestLogout}
              disabled={busyAction === 'logout'}
            >
              <LogOut size={15} />
              <span>Salir</span>
            </button>
          </div>
        </div>
        <nav className="adm-mobile-tabs" aria-label="Secciones del panel">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="adm-mobile-tab"
              aria-current={section === item.id ? 'page' : undefined}
              onClick={() => setSection(item.id)}
            >
              {item.icon}
              <span>{item.shortLabel}</span>
              {item.badge ? (
                <span
                  className={`adm-nav-count${
                    item.badgeTone === 'danger'
                      ? ' adm-nav-count--danger'
                      : item.badgeTone === 'warn'
                        ? ' adm-nav-count--warn'
                        : ''
                  }`}
                >
                  {item.badge}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
      </header>

      <div className="adm-shell">
        {/* Desktop Sidebar */}
        <aside className="adm-sidebar" aria-label="Navegación principal">
          <div className="adm-sidebar-head">
            <div className="adm-brand-lockup">
              <KadvoraMark />
              <div>
                <span className="adm-brand-name">Kadvora</span>
                <span className="adm-brand-sub">Panel privado</span>
              </div>
            </div>
            <span className="adm-version-chip" title="Versión vigente en servidor">
              v{data.settings.version}
            </span>
          </div>

          <nav className="adm-nav">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="adm-nav-btn"
                aria-current={section === item.id ? 'page' : undefined}
                onClick={() => setSection(item.id)}
              >
                {item.icon}
                <span className="adm-nav-label">{item.label}</span>
                {item.badge ? (
                  <span
                    className={`adm-nav-count${
                      item.badgeTone === 'danger'
                        ? ' adm-nav-count--danger'
                        : item.badgeTone === 'warn'
                          ? ' adm-nav-count--warn'
                          : ''
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>

          <div className="adm-sidebar-foot">
            <div className="adm-status-box">
              <div className="adm-status-row">
                <span className="adm-muted">Asistente</span>
                <span
                  className={`adm-pill ${data.settings.chat ? 'adm-pill--ok' : 'adm-pill--danger'}`}
                >
                  <span className="adm-dot" aria-hidden="true" />
                  {data.settings.chat ? 'Activo' : 'Apagado'}
                </span>
              </div>
              <div className="adm-status-row">
                <span className="adm-muted">Proyectos visibles</span>
                <span className="adm-mono">
                  {data.projects.filter((p) => !data.settings.hidden.includes(p.slug)).length} /{' '}
                  {data.projects.length}
                </span>
              </div>
              <div className="adm-status-row">
                <span className="adm-muted">Sincronizado</span>
                <span className="adm-mono">{formatTimeOnly(data.snapshotAt)}</span>
              </div>
            </div>

            <div className="adm-sidebar-actions">
              <button
                type="button"
                className="adm-btn adm-btn--sm"
                onClick={() => void fetchAdminState({ preserveDraft: isDirty })}
                disabled={refreshing}
              >
                <RefreshCw size={14} className={refreshing ? 'adm-spin' : undefined} />
                <span>Actualizar</span>
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--sm"
                onClick={requestLogout}
                disabled={busyAction === 'logout'}
              >
                <LogOut size={14} />
                <span>Salir</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Main Workspace */}
        <div className="adm-main-wrap">
          <div className="adm-topbar">
            <div>
              <h1 className="adm-page-heading">{sectionHeaderMeta[section].title}</h1>
              <p className="adm-page-sub">{sectionHeaderMeta[section].subtitle}</p>
              {analytics && (
                <p className="adm-page-sub">
                  Incluye hoy · Madrid · Actualizado el {formatDateTime(data.snapshotAt)}
                </p>
              )}
            </div>
            <div className="adm-topbar-actions">
              {analytics ? (
                <div className="adm-segmented" role="group" aria-label="Ventana temporal">
                  <button
                    type="button"
                    className="adm-segmented-btn"
                    aria-pressed={rangeDays === 7}
                    onClick={() => setRangeDays(7)}
                  >
                    7 días
                  </button>
                  <button
                    type="button"
                    className="adm-segmented-btn"
                    aria-pressed={rangeDays === 30}
                    onClick={() => setRangeDays(30)}
                  >
                    30 días
                  </button>
                </div>
              ) : null}

              {section === 'seguridad' && securityTab === 'bloqueos' && blocks.length > 0 ? (
                <button
                  type="button"
                  className="adm-btn adm-btn--primary adm-btn--sm"
                  onClick={openCreateBlockModal}
                >
                  <Plus size={15} />
                  <span>Nuevo bloqueo manual</span>
                </button>
              ) : null}
            </div>
          </div>

          <main className="adm-content">
            {analytics &&
              !!data.metrics.lossAt &&
              formatMadridDateKey(data.metrics.lossAt) >= windowDays[0]?.date && (
                <div className="adm-banner" role="status">
                  Datos parciales. Esta instancia no pudo registrar toda la actividad. Última
                  pérdida conocida el {formatDateTime(data.metrics.lossAt)}.
                </div>
              )}
            {analytics &&
              !!data.metrics.throttledAt &&
              formatMadridDateKey(data.metrics.throttledAt) >= windowDays[0]?.date && (
                <p className="adm-panel-desc">
                  Esta instancia omitió eventos por exceso de actividad. Último descarte el{' '}
                  {formatDateTime(data.metrics.throttledAt)}.
                </p>
              )}
            {analytics && (stats.missing > 0 || stats.missingQuestions > 0) && (
              <p className="adm-panel-desc">
                Desglose parcial de acciones y tiempos.{' '}
                {stats.missing > 0 && <>{stats.missing} clics sin atribución. </>}
                {stats.missingQuestions > 0 && (
                  <>{stats.missingQuestions} preguntas sin desglose. </>
                )}
                Los registros anteriores conservan sus totales.
              </p>
            )}
            {(section === 'seguridad'
              ? data.cursors.blocks
              : section === 'conversaciones' && data.cursors.conversations) && (
              <p className="adm-muted">
                Los recuentos de moderación corresponden a los registros cargados. Puedes ampliar
                cada lista desde su sección.
              </p>
            )}
            {/* Global Action Error Banner */}
            {actionError ? (
              <div className="adm-banner adm-banner--danger" role="alert">
                <AlertTriangle size={18} className="adm-banner-icon" />
                <div className="adm-banner-body">
                  <p className="adm-banner-title">{actionError}</p>
                </div>
                <div className="adm-row">
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm"
                    onClick={() => void fetchAdminState()}
                  >
                    <RefreshCw size={14} />
                    <span>Recargar servidor</span>
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--icon"
                    onClick={() => setActionError(null)}
                    aria-label="Cerrar aviso"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            ) : null}

            {/* ================================================================
                VIEW 1: RESUMEN (Dashboard 7/30d, KPIs, Alerts, Health)
                ================================================================ */}
            {section === 'resumen' ? (
              <>
                {data.alerts.length > 0 ? (
                  <section className="adm-banner" aria-label="Alertas activas">
                    <AlertTriangle size={18} className="adm-banner-icon" />
                    <div className="adm-banner-body">
                      <p className="adm-banner-title">
                        {data.alerts.length === 1
                          ? '1 alerta activa requiere atención'
                          : `${data.alerts.length} alertas activas requieren atención`}
                      </p>
                      <ul className="adm-banner-list">
                        {data.alerts.map((alertText, idx) => (
                          <li key={idx}>{alertText}</li>
                        ))}
                      </ul>
                    </div>
                  </section>
                ) : null}

                {/* KPI Strip */}
                <section className="adm-kpi-strip" aria-label="Indicadores clave">
                  <button type="button" className="adm-kpi" onClick={() => setSection('portfolio')}>
                    <span className="adm-kpi-head">
                      Acciones de contacto <Globe size={15} />
                    </span>
                    <span className="adm-kpi-value">
                      {stats.since ? formatInt(stats.contact) : '—'}
                    </span>
                    <span className="adm-kpi-meta">Correo y LinkedIn</span>
                  </button>
                  <button type="button" className="adm-kpi" onClick={() => setSection('proyectos')}>
                    <span className="adm-kpi-head">
                      Clics en proyectos <FolderKanban size={15} />
                    </span>
                    <span className="adm-kpi-value">
                      {stats.since ? formatInt(stats.projects) : '—'}
                    </span>
                    <span className="adm-kpi-meta">
                      {data.projects.filter((p) => !data.settings.hidden.includes(p.slug)).length}{' '}
                      de {data.projects.length} visibles ahora
                    </span>
                  </button>
                  <button type="button" className="adm-kpi" onClick={() => setSection('asistente')}>
                    <span className="adm-kpi-head">
                      Sin resolver <Bot size={15} />
                    </span>
                    <span className="adm-kpi-value">
                      {stats.unknown} de {stats.questions}
                    </span>
                    <span className="adm-kpi-meta">
                      {stats.errors} {stats.errors === 1 ? 'incidencia' : 'incidencias'} ·{' '}
                      {formatUsd(stats.cost)} estimados
                    </span>
                  </button>
                  <button type="button" className="adm-kpi" onClick={showAttention}>
                    <span className="adm-kpi-head">
                      Requieren atención <ShieldAlert size={15} />
                    </span>
                    <span className="adm-kpi-value">
                      {formatInt(pendingReviewsCount)}
                      {partial && '+'}
                    </span>
                    <span className="adm-kpi-meta">
                      {partial ? 'Archivo parcial' : 'Reportadas o sin resolver'}
                    </span>
                  </button>
                </section>
                <div className="adm-row adm-operations">
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm"
                    onClick={() => {
                      setSection('asistente');
                      requestAnimationFrame(() => document.getElementById('adm-cycle')?.focus());
                    }}
                  >
                    Comprometido · {formatUsd(data.metrics.spent)} de{' '}
                    {formatUsd(data.settings.budget)}
                    {!!cycle?.pending && (
                      <span className="adm-pill adm-pill--amber">
                        {cycle.pending}{' '}
                        {cycle.pending === 1 ? 'reserva pendiente' : 'reservas pendientes'}
                      </span>
                    )}
                    {data.metrics.provider &&
                      data.settings.chat &&
                      data.metrics.canReserve === false && (
                        <span className="adm-pill adm-pill--danger">
                          Sin margen para otra llamada
                        </span>
                      )}
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm"
                    onClick={() => {
                      setBlockSearch('');
                      setBlockFilter('active');
                      setSection('seguridad');
                      setSecurityTab('bloqueos');
                    }}
                  >
                    {activeBlocksCount}
                    {data.cursors.blocks && '+'}{' '}
                    {activeBlocksCount === 1 && !data.cursors.blocks
                      ? 'bloqueo activo'
                      : 'bloqueos activos'}
                  </button>
                </div>

                {/* Charts Grid */}
                <div className="adm-grid-2">
                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <div>
                        <h2 className="adm-panel-title">
                          <Activity size={16} />
                          Actividad del portfolio ({rangeDays} días)
                        </h2>
                        <p className="adm-panel-desc">
                          {formatInt(stats.views)} vistas · {formatInt(stats.clicks)} acciones ·{' '}
                          {formatInt(stats.chats)} inicios de chat. De las vistas, {stats.visits}{' '}
                          corresponden a contenido y {stats.legal} a páginas legales. Se cuentan
                          eventos, no personas.
                        </p>
                      </div>
                    </div>
                    <div className="adm-panel-body">
                      <ActivityChart key={`act-${rangeDays}`} days={windowDays} />
                    </div>
                  </section>

                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <div>
                        <h2 className="adm-panel-title">
                          <Bot size={16} />
                          Preguntas al asistente ({rangeDays} días)
                        </h2>
                        <p className="adm-panel-desc">
                          {formatInt(stats.questions)} preguntas · {formatInt(stats.ai)} intentos de
                          IA · {formatInt(stats.tokens)} tokens ·{' '}
                          {stats.questions > 0
                            ? `${formatInt(stats.avgLatencyMs)} ms media`
                            : 'sin latencia'}
                        </p>
                      </div>
                      <span className="adm-pill adm-pill--amber">
                        {formatInt(stats.unknown)} sin resolver
                      </span>
                    </div>
                    <div className="adm-panel-body">
                      <AssistantChart key={`ast-${rangeDays}`} days={windowDays} />
                      <IncidentDetails days={windowDays} />
                    </div>
                  </section>
                </div>

                <div className="adm-usage">
                  <WeeklyComparison days={sortedDays} />
                </div>
                {/* Breakdowns */}
                <div className="adm-grid-3">
                  <BreakdownCard
                    title="Temas consultados"
                    emptyText="Todavía no hay consultas agrupadas por tema."
                    record={breakdown('topics')}
                  />
                  <BreakdownCard
                    title="Rutas más vistas"
                    emptyText="Todavía no hay vistas agregadas por ruta."
                    record={breakdown('routes')}
                  />
                  <BreakdownCard
                    title="Acciones por tipo"
                    emptyText="Todavía no hay clics registrados."
                    record={breakdown('links')}
                  />
                </div>

                {/* Service Health */}
                <section className="adm-panel">
                  <div className="adm-panel-head">
                    <div>
                      <h2 className="adm-panel-title">
                        <Server size={16} />
                        Estado de servicios
                      </h2>
                      <p className="adm-panel-desc">
                        Comprobaciones pasivas con fecha y hora de la última verificación (hora de
                        Madrid).
                      </p>
                    </div>
                    <button
                      type="button"
                      className="adm-btn adm-btn--sm"
                      onClick={() => void fetchAdminState({ preserveDraft: isDirty })}
                      disabled={refreshing}
                    >
                      <RefreshCw size={14} className={refreshing ? 'adm-spin' : undefined} />
                      <span>Refrescar</span>
                    </button>
                  </div>
                  <div className="adm-panel-body adm-panel-body--flush">
                    <HealthList items={data.health} />
                  </div>
                </section>
              </>
            ) : null}

            {/* ================================================================
                VIEW 2: PROYECTOS (Orden y visibilidad)
                ================================================================ */}
            {section === 'proyectos' ? (
              <>
                {visibleProjectCount === 0 && orderedProjects.length > 0 ? (
                  <div className="adm-banner" role="status">
                    <AlertTriangle size={18} className="adm-banner-icon" />
                    <div className="adm-banner-body">
                      <p className="adm-banner-title">Ningún proyecto visible</p>
                      <p className="adm-text-sm adm-muted" style={{ margin: '0.2rem 0 0' }}>
                        Con 0 proyectos visibles, el sitio público ocultará la sección, la
                        navegación y los enlaces de proyectos. Todas las fichas y capturas privadas
                        responderán 404.
                      </p>
                    </div>
                  </div>
                ) : null}

                <section className="adm-panel">
                  <div className="adm-panel-head">
                    <div>
                      <h2 className="adm-panel-title">
                        <FolderKanban size={16} />
                        Catálogo y orden de publicación
                      </h2>
                      <p className="adm-panel-desc">
                        {visibleProjectCount} de {orderedProjects.length} visibles en portada,
                        catálogo, sitemap y asistente. Las fichas y capturas se mantienen en Git.
                      </p>
                    </div>
                  </div>

                  {orderedProjects.length === 0 ? (
                    <div className="adm-empty">
                      <FolderKanban size={22} />
                      <p className="adm-empty-title">No hay proyectos en el catálogo</p>
                      <p className="adm-empty-desc">
                        Añade fichas Markdown en el repositorio para que aparezcan aquí listas para
                        su activación.
                      </p>
                    </div>
                  ) : (
                    <div className="adm-list">
                      {orderedProjects.map((project, index) => {
                        const isVisible = !draft.hidden.includes(project.slug);
                        return (
                          <div
                            key={project.slug}
                            className={`adm-list-row${isVisible ? '' : ' adm-list-row--dim'}`}
                          >
                            <div className="adm-project-main">
                              <span
                                className="adm-project-order"
                                aria-label={`Posición ${index + 1}`}
                              >
                                {index + 1}
                              </span>
                              <div style={{ minWidth: 0 }}>
                                <div className="adm-row">
                                  <h3 className="adm-project-title">{project.title}</h3>
                                  <span
                                    className={`adm-pill ${
                                      project.stage === 'published' ? 'adm-pill--amber' : 'adm-pill'
                                    }`}
                                  >
                                    {project.stage === 'published' ? 'Publicado' : 'En desarrollo'}
                                  </span>
                                  <span
                                    className={`adm-pill ${
                                      isVisible ? 'adm-pill--ok' : 'adm-pill--danger'
                                    }`}
                                  >
                                    <span className="adm-dot" aria-hidden="true" />
                                    {isVisible ? 'Visible' : 'Oculto'}
                                  </span>
                                </div>
                                <ProjectInterest stats={stats} slug={project.slug} />
                                <details className="adm-project-preview">
                                  <summary>Vista previa</summary>
                                  {(['es', 'en'] as const).map((lang) => (
                                    <div key={lang} lang={lang}>
                                      <p>{project.summary[lang]}</p>
                                      {!data.settings.hidden.includes(project.slug) && (
                                        <a
                                          href={
                                            project.url +
                                            '/' +
                                            lang +
                                            '/projects/' +
                                            project.slug +
                                            '/'
                                          }
                                          target="_blank"
                                          rel="noopener noreferrer"
                                        >
                                          {lang === 'es'
                                            ? 'Ver ficha en español ↗'
                                            : 'View English case study ↗'}
                                        </a>
                                      )}
                                    </div>
                                  ))}
                                </details>
                              </div>
                            </div>

                            <div className="adm-project-controls">
                              <div
                                className="adm-order-btns"
                                role="group"
                                aria-label={`Orden de ${project.title}`}
                              >
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--sm adm-btn--icon"
                                  onClick={() => handleMoveProject(project.slug, -1)}
                                  disabled={index === 0}
                                  aria-label={`Subir ${project.title}`}
                                >
                                  <ArrowUp size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--sm adm-btn--icon"
                                  onClick={() => handleMoveProject(project.slug, 1)}
                                  disabled={index === orderedProjects.length - 1}
                                  aria-label={`Bajar ${project.title}`}
                                >
                                  <ArrowDown size={15} />
                                </button>
                              </div>

                              <label
                                className="adm-row"
                                style={{ cursor: 'pointer', gap: '0.5rem' }}
                              >
                                <span className="adm-text-sm adm-muted">
                                  {isVisible ? 'Visible' : 'Oculto'}
                                </span>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={isVisible}
                                  aria-label={`Mostrar ${project.title} en el sitio público`}
                                  className="adm-switch"
                                  onClick={() => handleToggleProjectVisible(project.slug)}
                                >
                                  <span className="adm-switch-thumb" />
                                </button>
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            ) : null}

            {/* ================================================================
                VIEW 3: PORTFOLIO Y CONTACTOS
                ================================================================ */}
            {section === 'portfolio' ? (
              <div className="adm-grid-asymmetric">
                <div className="adm-stack">
                  <ContactInterest stats={stats} />
                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <div>
                        <h2 className="adm-panel-title">
                          <Globe size={16} />
                          Canales públicos validados
                        </h2>
                        <p className="adm-panel-desc">
                          Se unifican en portada, página de contacto, JSON-LD y respuestas seguras
                          del asistente.
                        </p>
                      </div>
                    </div>
                    <div className="adm-panel-body adm-stack">
                      <div className="adm-field">
                        <label className="adm-field-label" htmlFor="adm-email">
                          <span>Correo público</span>
                          <span className="adm-field-hint">Contacto profesional</span>
                        </label>
                        <input
                          id="adm-email"
                          type="email"
                          className="adm-input adm-input--mono"
                          value={draft.email}
                          onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                          aria-invalid={Boolean(validationErrors.email)}
                          placeholder="contacto@kadvora.com"
                        />
                        {validationErrors.email ? (
                          <span className="adm-field-error">{validationErrors.email}</span>
                        ) : null}
                      </div>

                      <div className="adm-field">
                        <label className="adm-field-label" htmlFor="adm-personal-gh">
                          <span>GitHub personal</span>
                          <span className="adm-field-hint">HTTPS obligatorio</span>
                        </label>
                        <input
                          id="adm-personal-gh"
                          type="url"
                          className="adm-input adm-input--mono"
                          value={draft.personalGithub}
                          onChange={(e) => setDraft({ ...draft, personalGithub: e.target.value })}
                          aria-invalid={Boolean(validationErrors.personalGithub)}
                          placeholder="https://github.com/usuario"
                        />
                        {validationErrors.personalGithub ? (
                          <span className="adm-field-error">{validationErrors.personalGithub}</span>
                        ) : null}
                      </div>

                      <div className="adm-field">
                        <label className="adm-field-label" htmlFor="adm-org-gh">
                          <span>Organización de GitHub</span>
                          <span className="adm-field-hint">HTTPS obligatorio</span>
                        </label>
                        <input
                          id="adm-org-gh"
                          type="url"
                          className="adm-input adm-input--mono"
                          value={draft.github}
                          onChange={(e) => setDraft({ ...draft, github: e.target.value })}
                          aria-invalid={Boolean(validationErrors.github)}
                          placeholder="https://github.com/kadvora"
                        />
                        {validationErrors.github ? (
                          <span className="adm-field-error">{validationErrors.github}</span>
                        ) : null}
                      </div>

                      <div className="adm-field">
                        <label className="adm-field-label" htmlFor="adm-linkedin">
                          <span>LinkedIn</span>
                          <span className="adm-field-hint">HTTPS obligatorio</span>
                        </label>
                        <input
                          id="adm-linkedin"
                          type="url"
                          className="adm-input adm-input--mono"
                          value={draft.linkedin}
                          onChange={(e) => setDraft({ ...draft, linkedin: e.target.value })}
                          aria-invalid={Boolean(validationErrors.linkedin)}
                          placeholder="https://www.linkedin.com/in/..."
                        />
                        {validationErrors.linkedin ? (
                          <span className="adm-field-error">{validationErrors.linkedin}</span>
                        ) : null}
                      </div>
                    </div>
                  </section>

                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <div>
                        <h2 className="adm-panel-title">Disponibilidad por separado</h2>
                        <p className="adm-panel-desc">
                          Controla de forma independiente la disponibilidad para empleo y para
                          proyectos freelance.
                        </p>
                      </div>
                    </div>
                    <div className="adm-panel-body adm-stack--sm adm-stack">
                      <div className="adm-toggle-row">
                        <div>
                          <p className="adm-toggle-row-title">Disponibilidad laboral (empleo)</p>
                          <p className="adm-toggle-row-desc">
                            Indica si aceptas oportunidades en plantilla o roles de ingeniería.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draft.jobs}
                          aria-label="Activar disponibilidad laboral"
                          className="adm-switch"
                          onClick={() => setDraft({ ...draft, jobs: !draft.jobs })}
                        >
                          <span className="adm-switch-thumb" />
                        </button>
                      </div>

                      <div className="adm-toggle-row">
                        <div>
                          <p className="adm-toggle-row-title">
                            Disponibilidad para proyectos (freelance)
                          </p>
                          <p className="adm-toggle-row-desc">
                            Indica si aceptas encargos técnicos, consultoría o colaboraciones.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draft.freelance}
                          aria-label="Activar disponibilidad para proyectos freelance"
                          className="adm-switch"
                          onClick={() => setDraft({ ...draft, freelance: !draft.freelance })}
                        >
                          <span className="adm-switch-thumb" />
                        </button>
                      </div>
                    </div>
                  </section>
                </div>

                {/* Live ES / EN Preview */}
                <section className="adm-panel" style={{ alignSelf: 'start' }}>
                  <div className="adm-panel-head">
                    <div>
                      <h2 className="adm-panel-title">Vista previa bilingüe</h2>
                      <p className="adm-panel-desc">
                        Comprobación directa del borrador actual antes de guardar.
                      </p>
                    </div>
                    <div className="adm-segmented" role="group" aria-label="Idioma de vista previa">
                      <button
                        type="button"
                        className="adm-segmented-btn"
                        aria-pressed={previewLocale === 'es'}
                        onClick={() => setPreviewLocale('es')}
                      >
                        ES
                      </button>
                      <button
                        type="button"
                        className="adm-segmented-btn"
                        aria-pressed={previewLocale === 'en'}
                        onClick={() => setPreviewLocale('en')}
                      >
                        EN
                      </button>
                    </div>
                  </div>
                  <div className="adm-panel-body">
                    <div className="adm-preview-card">
                      <div className="adm-row">
                        <span className={`adm-pill ${draft.jobs ? 'adm-pill--ok' : 'adm-pill'}`}>
                          <span className="adm-dot" aria-hidden="true" />
                          {previewLocale === 'es'
                            ? draft.jobs
                              ? 'Abierto a oportunidades laborales'
                              : 'No disponible para empleo'
                            : draft.jobs
                              ? 'Open to engineering roles'
                              : 'Not looking for employment'}
                        </span>
                        <span
                          className={`adm-pill ${draft.freelance ? 'adm-pill--amber' : 'adm-pill'}`}
                        >
                          <span className="adm-dot" aria-hidden="true" />
                          {previewLocale === 'es'
                            ? draft.freelance
                              ? 'Disponible para proyectos'
                              : 'Agenda freelance cerrada'
                            : draft.freelance
                              ? 'Available for projects'
                              : 'Not taking freelance work'}
                        </span>
                      </div>

                      <div className="adm-preview-links">
                        <div className="adm-preview-link">
                          <span>{previewLocale === 'es' ? 'Correo' : 'Email'}</span>
                          <span>{safeEmailHref ? draft.email.trim() : 'Correo no válido'}</span>
                        </div>
                        <div className="adm-preview-link">
                          <span>
                            {previewLocale === 'es' ? 'GitHub personal' : 'Personal GitHub'}
                          </span>
                          <span>
                            {isValidHttpsUrl(draft.personalGithub)
                              ? draft.personalGithub.trim()
                              : 'URL no válida'}
                          </span>
                        </div>
                        <div className="adm-preview-link">
                          <span>
                            {previewLocale === 'es' ? 'GitHub Kadvora' : 'Kadvora GitHub'}
                          </span>
                          <span>
                            {isValidHttpsUrl(draft.github) ? draft.github.trim() : 'URL no válida'}
                          </span>
                        </div>
                        <div className="adm-preview-link">
                          <span>LinkedIn</span>
                          <span>
                            {isValidHttpsUrl(draft.linkedin)
                              ? draft.linkedin.trim()
                              : 'URL no válida'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            ) : null}

            {/* ================================================================
                VIEW 4: ASISTENTE IA (Apagado global, límites y presupuesto)
                ================================================================ */}
            {section === 'asistente' ? (
              <div className="adm-stack">
                <section className="adm-panel">
                  <div className="adm-panel-head">
                    <div>
                      <h2 className="adm-panel-title">
                        <Bot size={16} />
                        Estado global del asistente
                      </h2>
                      <p className="adm-panel-desc">
                        Apagar el asistente detiene nuevas preguntas y llamadas externas de forma
                        inmediata, incluso desde pestañas que ya estuvieran abiertas.
                      </p>
                    </div>
                  </div>
                  <div className="adm-panel-body adm-stack">
                    <div className="adm-toggle-row">
                      <div>
                        <p className="adm-toggle-row-title">
                          {draft.chat ? 'Asistente público habilitado' : 'Asistente apagado'}
                        </p>
                        <p className="adm-toggle-row-desc">
                          {draft.chat
                            ? 'Responde dentro de los límites de presupuesto y tasa configurados.'
                            : 'No se procesarán consultas nuevas ni se realizarán llamadas al clasificador de IA.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draft.chat}
                        aria-label="Habilitar o apagar asistente global"
                        className="adm-switch"
                        onClick={() => setDraft({ ...draft, chat: !draft.chat })}
                      >
                        <span className="adm-switch-thumb" />
                      </button>
                    </div>

                    {!draft.chat ? (
                      <div className="adm-banner adm-banner--danger" role="status">
                        <ShieldOff size={18} className="adm-banner-icon" />
                        <div className="adm-banner-body">
                          <p className="adm-banner-title">Apagado global seleccionado</p>
                          <p className="adm-text-sm adm-muted" style={{ margin: '0.2rem 0 0' }}>
                            El widget público quedará bloqueado para nuevas consultas al guardar. El
                            canal de privacidad y revisión permanece accesible.
                          </p>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </section>

                <div className="adm-grid-asymmetric">
                  {/* Limits & Budget Form */}
                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <div>
                        <h2 className="adm-panel-title">Presupuesto y guardarraíles</h2>
                        <p className="adm-panel-desc">
                          Si no queda margen para reservar otra llamada, el asistente usa respuestas
                          locales.
                        </p>
                      </div>
                    </div>
                    <div className="adm-panel-body adm-stack">
                      <div className="adm-field">
                        <label className="adm-field-label" htmlFor="adm-budget">
                          <span>Límite por ciclo de 30 días (USD)</span>
                          <span className="adm-field-hint adm-mono">
                            Comprometido: {formatUsd(data.metrics.spent)}
                          </span>
                        </label>
                        <input
                          id="adm-budget"
                          type="number"
                          min={0}
                          step={0.05}
                          className="adm-input adm-input--mono"
                          value={Number.isFinite(draft.budget) ? draft.budget : ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              budget: e.target.value === '' ? Number.NaN : Number(e.target.value),
                            })
                          }
                          aria-invalid={Boolean(validationErrors.budget)}
                        />
                        {validationErrors.budget ? (
                          <span className="adm-field-error">{validationErrors.budget}</span>
                        ) : null}
                      </div>

                      <div className="adm-grid-2">
                        <div className="adm-field">
                          <label className="adm-field-label" htmlFor="adm-per-min">
                            <span>Preguntas / minuto (por IP)</span>
                          </label>
                          <input
                            id="adm-per-min"
                            type="number"
                            min={1}
                            step={1}
                            className="adm-input adm-input--mono"
                            value={Number.isFinite(draft.perMinute) ? draft.perMinute : ''}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                perMinute:
                                  e.target.value === '' ? Number.NaN : Number(e.target.value),
                              })
                            }
                            aria-invalid={Boolean(validationErrors.perMinute)}
                          />
                          {validationErrors.perMinute ? (
                            <span className="adm-field-error">{validationErrors.perMinute}</span>
                          ) : null}
                        </div>

                        <div className="adm-field">
                          <label className="adm-field-label" htmlFor="adm-per-day">
                            <span>Preguntas / día (por IP)</span>
                          </label>
                          <input
                            id="adm-per-day"
                            type="number"
                            min={1}
                            step={1}
                            className="adm-input adm-input--mono"
                            value={Number.isFinite(draft.perDay) ? draft.perDay : ''}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                perDay: e.target.value === '' ? Number.NaN : Number(e.target.value),
                              })
                            }
                            aria-invalid={Boolean(validationErrors.perDay)}
                          />
                          {validationErrors.perDay ? (
                            <span className="adm-field-error">{validationErrors.perDay}</span>
                          ) : null}
                        </div>
                      </div>

                      <div className="adm-grid-2">
                        <div className="adm-field">
                          <label className="adm-field-label" htmlFor="adm-strikes">
                            <span>Avisos antes de bloqueo</span>
                          </label>
                          <input
                            id="adm-strikes"
                            type="number"
                            min={1}
                            step={1}
                            className="adm-input adm-input--mono"
                            value={Number.isFinite(draft.strikes) ? draft.strikes : ''}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                strikes:
                                  e.target.value === '' ? Number.NaN : Number(e.target.value),
                              })
                            }
                            aria-invalid={Boolean(validationErrors.strikes)}
                          />
                          {validationErrors.strikes ? (
                            <span className="adm-field-error">{validationErrors.strikes}</span>
                          ) : null}
                        </div>

                        <div className="adm-field">
                          <label className="adm-field-label" htmlFor="adm-ban-hours">
                            <span>Duración del bloqueo automático (horas)</span>
                          </label>
                          <input
                            id="adm-ban-hours"
                            type="number"
                            min={1}
                            step={1}
                            className="adm-input adm-input--mono"
                            value={Number.isFinite(draft.banHours) ? draft.banHours : ''}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                banHours:
                                  e.target.value === '' ? Number.NaN : Number(e.target.value),
                              })
                            }
                            aria-invalid={Boolean(validationErrors.banHours)}
                          />
                          {validationErrors.banHours ? (
                            <span className="adm-field-error">{validationErrors.banHours}</span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </section>

                  <AssistantUsage
                    metrics={{ ...data.metrics, days: windowDays }}
                    budget={data.settings.budget}
                  />
                </div>
              </div>
            ) : null}

            {/* ================================================================
                VIEW 5: CONVERSACIONES (Filtros, lectura segura, revisión, borrado)
                ================================================================ */}
            {section === 'conversaciones' ? (
              <section className="adm-panel">
                <div className="adm-panel-head">
                  <div>
                    <h2 className="adm-panel-title">
                      <MessageSquare size={16} />
                      Archivo de conversaciones ({filteredConversations.length} /{' '}
                      {conversations.length})
                    </h2>
                    <p className="adm-panel-desc">
                      Solo se incluyen conversaciones conservadas para revisión. Requieren atención
                      las reportadas o sin resolver que siguen sin revisar.
                      {data.cursors.conversations &&
                        ' Recuento parcial. Carga más registros para ampliar la búsqueda.'}
                    </p>
                  </div>
                </div>

                {/* Filters */}
                <div className="adm-filter-bar" role="search" aria-label="Filtrar conversaciones">
                  <div className="adm-field adm-field--search">
                    <label className="adm-field-label" htmlFor="adm-conv-search">
                      <span>Buscar por ID, tema o referencia</span>
                    </label>
                    <div className="adm-input-wrap">
                      <input
                        id="adm-conv-search"
                        type="search"
                        className="adm-input"
                        value={convSearch}
                        onChange={(e) => setConvSearch(e.target.value)}
                        placeholder="ID, ref de apelación o tema…"
                      />
                      <span
                        className="adm-input-suffix"
                        aria-hidden="true"
                        style={{ pointerEvents: 'none' }}
                      >
                        <Search size={15} />
                      </span>
                    </div>
                  </div>

                  <div className="adm-field">
                    <label className="adm-field-label" htmlFor="adm-conv-status">
                      <span>Estado</span>
                    </label>
                    <select
                      id="adm-conv-status"
                      className="adm-select"
                      value={convFilter}
                      onChange={(e) => setConvFilter(e.target.value as ReviewFilter)}
                    >
                      <option value="all">Todas</option>
                      <option value="attention">Requieren atención</option>
                      <option value="pending">Sin revisar</option>
                      <option value="reported">Reportadas</option>
                      <option value="unknown">Sin respuesta</option>
                      <option value="reviewed">Revisadas</option>
                    </select>
                  </div>

                  <div className="adm-field">
                    <label className="adm-field-label" htmlFor="adm-conv-locale">
                      <span>Idioma</span>
                    </label>
                    <select
                      id="adm-conv-locale"
                      className="adm-select"
                      value={convLocale}
                      onChange={(e) => setConvLocale(e.target.value)}
                    >
                      <option value="all">Todos</option>
                      {availableLocales.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="adm-field">
                    <label className="adm-field-label" htmlFor="adm-conv-topic">
                      <span>Tema consultado</span>
                    </label>
                    <select
                      id="adm-conv-topic"
                      className="adm-select"
                      value={convTopic}
                      onChange={(e) => setConvTopic(e.target.value)}
                    >
                      <option value="all">Todos</option>
                      {availableTopics.map((topic) => (
                        <option key={topic} value={topic}>
                          {topicTitle(topic)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="adm-field">
                    <label className="adm-field-label" htmlFor="adm-conv-window">
                      <span>Periodo</span>
                    </label>
                    <select
                      id="adm-conv-window"
                      className="adm-select"
                      value={convWindow}
                      onChange={(e) =>
                        setConvWindow(e.target.value as 'all' | '24h' | '7d' | '30d')
                      }
                    >
                      <option value="all">Cualquier fecha</option>
                      <option value="24h">Últimas 24 h</option>
                      <option value="7d">Últimos 7 días</option>
                      <option value="30d">Últimos 30 días</option>
                    </select>
                  </div>

                  <div className="adm-field">
                    <label className="adm-field-label" htmlFor="adm-conv-date">
                      <span>Día concreto</span>
                    </label>
                    <input
                      id="adm-conv-date"
                      type="date"
                      className="adm-input adm-input--mono"
                      value={convExactDate}
                      onChange={(e) => setConvExactDate(e.target.value)}
                    />
                  </div>
                </div>

                {filteredConversations.length === 0 ? (
                  <div className="adm-empty">
                    <MessageSquare size={22} />
                    <p className="adm-empty-title">
                      {conversations.length === 0
                        ? 'No hay conversaciones almacenadas'
                        : 'Ninguna conversación coincide con los filtros'}
                    </p>
                    <p className="adm-empty-desc">
                      {conversations.length === 0
                        ? 'Cuando existan sesiones reportadas o conservadas para revisión aparecerán aquí.'
                        : 'Ajusta el periodo, idioma, estado o término de búsqueda.'}
                    </p>
                  </div>
                ) : (
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>Fecha / Caducidad</th>
                          <th>Identificador y ref</th>
                          <th>Idioma</th>
                          <th>Último tema</th>
                          <th>Turnos</th>
                          <th>Señales</th>
                          <th style={{ textAlign: 'right' }}>Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredConversations.map((conv) => (
                          <tr key={conv.id}>
                            <td>
                              <div className="adm-mono" style={{ color: 'var(--adm-fg)' }}>
                                {formatDateTime(conv.at)}
                              </div>
                              <div className="adm-text-sm adm-muted">
                                {formatRelativeExpiry(conv.expiresAt, nowMs)}
                              </div>
                            </td>
                            <td>
                              <div className="adm-mono" style={{ color: 'var(--adm-fg)' }}>
                                {conv.id}
                              </div>
                              {conv.ref ? (
                                <div
                                  className="adm-text-sm adm-mono"
                                  style={{ color: 'var(--adm-amber-text)' }}
                                >
                                  ref: {conv.ref}
                                </div>
                              ) : null}
                            </td>
                            <td>
                              <span className="adm-pill adm-mono">
                                {conv.locale ? conv.locale.toUpperCase() : '—'}
                              </span>
                            </td>
                            <td style={{ maxWidth: '14rem', wordBreak: 'break-word' }}>
                              {topicTitle(conv.topic) || 'Sin clasificar'}
                              <div className="adm-muted adm-text-sm">
                                {conv.reported
                                  ? 'Informe voluntario'
                                  : conv.reviewMode === 'interest'
                                    ? 'Revisión editorial'
                                    : 'Con permiso'}
                              </div>
                            </td>
                            <td className="adm-mono">{formatInt(conv.count)}</td>
                            <td>
                              <div className="adm-row" style={{ gap: '0.35rem' }}>
                                {conv.reported ? (
                                  <span className="adm-pill adm-pill--danger">Reportada</span>
                                ) : null}
                                {conv.unknown ? (
                                  <span className="adm-pill adm-pill--warn">Sin respuesta</span>
                                ) : null}
                                {conv.reviewed ? (
                                  <span className="adm-pill adm-pill--ok">Revisada</span>
                                ) : (
                                  <span className="adm-pill">Sin revisar</span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div className="adm-table-actions">
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--sm"
                                  onClick={() => void handleReadConversation(conv)}
                                >
                                  <Eye size={14} />
                                  <span>Leer</span>
                                </button>
                                {!conv.reviewed ? (
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn--sm"
                                    onClick={() => void handleReviewConversation(conv.id)}
                                    disabled={busyAction === `review:${conv.id}`}
                                    title="Marcar como revisada"
                                  >
                                    {busyAction === `review:${conv.id}` ? (
                                      <Loader2 size={14} className="adm-spin" />
                                    ) : (
                                      <Check size={14} />
                                    )}
                                    <span>Revisar</span>
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--sm adm-btn--danger adm-btn--icon"
                                  onClick={() => requestDeleteConversation(conv)}
                                  disabled={busyAction === `delete:${conv.id}`}
                                  aria-label={`Eliminar conversación ${conv.id}`}
                                  title="Eliminar conversación"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {data.cursors.conversations && (
                  <button
                    className="adm-btn"
                    type="button"
                    disabled={!!busyAction}
                    onClick={() => void loadMore('conversations')}
                  >
                    Cargar más · Filtros sobre registros cargados
                  </button>
                )}
              </section>
            ) : null}

            {/* ================================================================
                VIEW 6: SEGURIDAD, BLOQUEOS, HISTORIAL Y SERVICIOS
                ================================================================ */}
            {section === 'seguridad' ? (
              <div className="adm-stack">
                <div className="adm-row adm-row--between">
                  <div
                    className="adm-segmented"
                    role="tablist"
                    aria-label="Subsecciones de seguridad"
                  >
                    <button
                      type="button"
                      role="tab"
                      className="adm-segmented-btn"
                      aria-selected={securityTab === 'bloqueos'}
                      onClick={() => setSecurityTab('bloqueos')}
                    >
                      Bloqueos y avisos ({blocks.length}
                      {data.cursors.blocks && '+'})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className="adm-segmented-btn"
                      aria-selected={securityTab === 'historial'}
                      onClick={() => setSecurityTab('historial')}
                    >
                      Historial y auditoría ({data.audit.length}
                      {data.auditPartial && '+'})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className="adm-segmented-btn"
                      aria-selected={securityTab === 'servicios'}
                      onClick={() => setSecurityTab('servicios')}
                    >
                      Estado de servicios ({data.health.length})
                    </button>
                  </div>
                </div>

                {/* Subtab A: Bloqueos y avisos */}
                {securityTab === 'bloqueos' ? (
                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <div>
                        <h2 className="adm-panel-title">
                          <ShieldAlert size={16} />
                          Bloqueos y avisos por identificador seudónimo
                        </h2>
                        <p className="adm-panel-desc">
                          Desbloquea apelaciones verificadas, amplía bloqueos con motivo o registra
                          un bloqueo manual temporal.
                        </p>
                      </div>
                    </div>

                    <div className="adm-filter-bar" role="search" aria-label="Filtrar bloqueos">
                      <div className="adm-field adm-field--search">
                        <label className="adm-field-label" htmlFor="adm-block-search">
                          <span>Buscar por ID seudónimo, motivo o referencia</span>
                        </label>
                        <input
                          id="adm-block-search"
                          type="search"
                          className="adm-input"
                          value={blockSearch}
                          onChange={(e) => setBlockSearch(e.target.value)}
                          placeholder="ID seudónimo, ref o motivo…"
                        />
                      </div>
                      <div className="adm-field">
                        <label className="adm-field-label" htmlFor="adm-block-filter">
                          <span>Estado</span>
                        </label>
                        <select
                          id="adm-block-filter"
                          className="adm-select"
                          value={blockFilter}
                          onChange={(e) =>
                            setBlockFilter(
                              e.target.value as 'all' | 'active' | 'appealed' | 'inactive',
                            )
                          }
                        >
                          <option value="all">Todos</option>
                          <option value="active">Activos</option>
                          <option value="appealed">Con referencia de apelación</option>
                          <option value="inactive">Inactivos / expirados</option>
                        </select>
                      </div>
                    </div>

                    {filteredBlocks.length === 0 ? (
                      <div className="adm-empty">
                        <ShieldCheck size={22} />
                        <p className="adm-empty-title">
                          {blocks.length === 0
                            ? 'Sin bloqueos ni avisos registrados'
                            : 'Ningún registro coincide con el filtro actual'}
                        </p>
                        <p className="adm-empty-desc">
                          Los avisos aparecerán aquí con su vencimiento y las opciones de revisión.
                        </p>
                      </div>
                    ) : (
                      <div className="adm-table-wrap">
                        <table className="adm-table">
                          <thead>
                            <tr>
                              <th>ID seudónimo</th>
                              <th>Estado</th>
                              <th>Avisos</th>
                              <th>Vencimiento</th>
                              <th>Motivo y apelación</th>
                              <th style={{ textAlign: 'right' }}>Acciones</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredBlocks.map((item) => (
                              <tr key={item.id}>
                                <td className="adm-mono" style={{ color: 'var(--adm-fg)' }}>
                                  {item.id}
                                </td>
                                <td>
                                  <span
                                    className={`adm-pill ${
                                      item.active ? 'adm-pill--danger' : 'adm-pill'
                                    }`}
                                  >
                                    <span className="adm-dot" aria-hidden="true" />
                                    {item.active ? 'Bloqueado' : 'Inactivo'}
                                  </span>
                                </td>
                                <td className="adm-mono">
                                  {formatInt(item.strikes)} / {formatInt(data.settings.strikes)}
                                </td>
                                <td>
                                  <div className="adm-mono" style={{ color: 'var(--adm-fg)' }}>
                                    {formatDateTime(item.expiresAt)}
                                  </div>
                                  <div className="adm-text-sm adm-muted">
                                    {formatRelativeExpiry(item.expiresAt, nowMs)}
                                  </div>
                                </td>
                                <td style={{ maxWidth: '20rem', wordBreak: 'break-word' }}>
                                  <div>
                                    {item.reason === 'scope'
                                      ? 'Consultas fuera de tema'
                                      : item.reason || 'Sin motivo registrado'}
                                  </div>
                                  {item.ref ? (
                                    <div
                                      className="adm-text-sm adm-mono"
                                      style={{
                                        color: 'var(--adm-amber-text)',
                                        marginTop: '0.2rem',
                                      }}
                                    >
                                      Apelación: {item.ref}
                                    </div>
                                  ) : null}
                                </td>
                                <td>
                                  <div className="adm-table-actions">
                                    <button
                                      type="button"
                                      className="adm-btn adm-btn--sm"
                                      onClick={() => openExtendBlockModal(item)}
                                    >
                                      <Clock size={14} />
                                      <span>{item.active ? 'Ampliar' : 'Bloquear'}</span>
                                    </button>
                                    {item.active || item.strikes > 0 ? (
                                      <button
                                        type="button"
                                        className="adm-btn adm-btn--sm"
                                        onClick={() => requestUnblock(item)}
                                        disabled={busyAction === `unblock:${item.id}`}
                                      >
                                        <Unlock size={14} />
                                        <span>Quitar</span>
                                      </button>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {data.cursors.blocks && (
                      <button
                        className="adm-btn"
                        type="button"
                        disabled={!!busyAction}
                        onClick={() => void loadMore('blocks')}
                      >
                        Cargar más · Filtros sobre registros cargados
                      </button>
                    )}
                  </section>
                ) : null}

                {/* Subtab B: Historial y auditoría */}
                {securityTab === 'historial' ? (
                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <div>
                        <h2 className="adm-panel-title">
                          <History size={16} />
                          Auditoría y versiones restaurables
                        </h2>
                        <p className="adm-panel-desc">
                          Cada operación administrativa registra autor, fecha y detalle permitido
                          sin credenciales ni transcripciones. Restaurar crea una nueva versión.
                          {data.auditPartial &&
                            ' Historial parcial. Se muestran hasta 100 eventos y 40 versiones recientes.'}
                        </p>
                      </div>
                    </div>

                    <div className="adm-filter-bar" role="search" aria-label="Filtrar historial">
                      <div className="adm-field adm-field--search">
                        <label className="adm-field-label" htmlFor="adm-audit-search">
                          <span>Buscar en auditoría</span>
                        </label>
                        <input
                          id="adm-audit-search"
                          type="search"
                          className="adm-input"
                          value={auditSearch}
                          onChange={(e) => setAuditSearch(e.target.value)}
                          placeholder="Actor, acción, detalle o versión…"
                        />
                      </div>
                      <label
                        className="adm-row"
                        style={{ minHeight: '2.5rem', cursor: 'pointer', paddingInline: '0.25rem' }}
                      >
                        <input
                          type="checkbox"
                          checked={auditOnlyRestorable}
                          onChange={(e) => setAuditOnlyRestorable(e.target.checked)}
                        />
                        <span className="adm-text-sm">Solo versiones restaurables</span>
                      </label>
                    </div>

                    {filteredAudit.length === 0 ? (
                      <div className="adm-empty">
                        <History size={22} />
                        <p className="adm-empty-title">Sin registros de auditoría</p>
                        <p className="adm-empty-desc">
                          Los cambios de configuración, restauraciones y moderación quedarán
                          registrados aquí.
                        </p>
                      </div>
                    ) : (
                      <div className="adm-table-wrap">
                        <table className="adm-table">
                          <thead>
                            <tr>
                              <th>Fecha</th>
                              <th>Actor</th>
                              <th>Operación</th>
                              <th>Detalle</th>
                              <th>Versión</th>
                              <th style={{ textAlign: 'right' }}>Restaurar</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredAudit.map((entry, idx) => {
                              const hasVersion = typeof entry.version === 'number';
                              const isCurrent =
                                hasVersion && entry.version === data.settings.version;
                              return (
                                <tr key={`${entry.at}-${entry.action}-${idx}`}>
                                  <td className="adm-mono" style={{ whiteSpace: 'nowrap' }}>
                                    {entry.at ? formatDateTime(entry.at) : 'Inicial'}
                                  </td>
                                  <td>{entry.actor || '—'}</td>
                                  <td>
                                    <span className="adm-pill adm-mono">{entry.action}</span>
                                  </td>
                                  <td style={{ maxWidth: '24rem', wordBreak: 'break-word' }}>
                                    {entry.detail || '—'}
                                  </td>
                                  <td>
                                    {hasVersion ? (
                                      <span
                                        className={`adm-pill adm-mono ${
                                          isCurrent ? 'adm-pill--amber' : ''
                                        }`}
                                      >
                                        v{entry.version}
                                        {isCurrent ? ' · actual' : ''}
                                      </span>
                                    ) : (
                                      <span className="adm-muted">—</span>
                                    )}
                                  </td>
                                  <td>
                                    <div className="adm-table-actions">
                                      {hasVersion && entry.version !== undefined ? (
                                        <button
                                          type="button"
                                          className="adm-btn adm-btn--sm"
                                          disabled={
                                            isCurrent || busyAction === `restore:${entry.version}`
                                          }
                                          onClick={() => {
                                            if (entry.version !== undefined) {
                                              requestRestoreVersion(entry.version);
                                            }
                                          }}
                                        >
                                          {busyAction === `restore:${entry.version}` ? (
                                            <Loader2 size={14} className="adm-spin" />
                                          ) : (
                                            <RotateCcw size={14} />
                                          )}
                                          <span>{isCurrent ? 'Vigente' : 'Restaurar'}</span>
                                        </button>
                                      ) : (
                                        <span className="adm-muted adm-text-sm">—</span>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                ) : null}

                {/* Subtab C: Estado de servicios */}
                {securityTab === 'servicios' ? (
                  <section className="adm-panel">
                    <div className="adm-panel-head">
                      <div>
                        <h2 className="adm-panel-title">
                          <Server size={16} />
                          Salud de servicios e infraestructura
                        </h2>
                        <p className="adm-panel-desc">
                          Estado operativo, degradado, desactivado o sin datos con marca temporal de
                          última comprobación.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="adm-btn adm-btn--sm"
                        onClick={() => void fetchAdminState({ preserveDraft: isDirty })}
                        disabled={refreshing}
                      >
                        <RefreshCw size={14} className={refreshing ? 'adm-spin' : undefined} />
                        <span>Actualizar ahora</span>
                      </button>
                    </div>
                    <div className="adm-panel-body adm-panel-body--flush">
                      <HealthList items={data.health} />
                    </div>
                  </section>
                ) : null}
              </div>
            ) : null}
          </main>
        </div>
      </div>

      {/* ======================================================================
          Sticky Unsaved Changes Bar (covers Proyectos, Portfolio & Asistente)
          ====================================================================== */}
      {isDirty ? (
        <div className="adm-savebar" role="region" aria-label="Cambios pendientes">
          <div className="adm-savebar-info">
            <AlertTriangle size={18} style={{ color: 'var(--adm-amber-text)', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <strong className="adm-savebar-text">
                {dirtyFields.length === 1
                  ? '1 cambio sin guardar'
                  : `${dirtyFields.length} cambios sin guardar`}{' '}
                <span className="adm-mono adm-muted">· base v{data.settings.version}</span>
              </strong>
              <span className="adm-savebar-fields">
                {dirtyFields.map((key) => FIELD_LABELS[key]).join(', ')}
              </span>
            </div>
          </div>

          <div className="adm-savebar-actions">
            <button
              type="button"
              className="adm-btn adm-btn--sm"
              onClick={handleDiscardDraft}
              disabled={busyAction === 'save'}
            >
              Descartar
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary adm-btn--sm"
              onClick={() => void handleSaveSettings()}
              disabled={busyAction === 'save' || hasValidationErrors}
              title={
                hasValidationErrors
                  ? 'Corrige los errores de validación antes de guardar'
                  : undefined
              }
            >
              {busyAction === 'save' ? (
                <Loader2 size={15} className="adm-spin" />
              ) : (
                <Save size={15} />
              )}
              <span>{busyAction === 'save' ? 'Guardando…' : 'Guardar cambios'}</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* ======================================================================
          Modal 1: Accessible Confirmation Dialog
          ====================================================================== */}
      <AccessibleDialog
        open={Boolean(confirmModal)}
        title={confirmModal?.title ?? ''}
        onClose={() => setConfirmModal(null)}
        preventClose={Boolean(busyAction)}
        footer={
          <>
            <button
              type="button"
              className="adm-btn"
              onClick={() => setConfirmModal(null)}
              disabled={Boolean(busyAction)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className={`adm-btn ${
                confirmModal?.danger ? 'adm-btn--danger-solid' : 'adm-btn--primary'
              }`}
              disabled={Boolean(busyAction)}
              onClick={() => {
                if (confirmModal) {
                  void confirmModal.onConfirm();
                }
              }}
            >
              {busyAction ? <Loader2 size={15} className="adm-spin" /> : null}
              <span>{confirmModal?.confirmLabel ?? 'Confirmar'}</span>
            </button>
          </>
        }
      >
        <p style={{ margin: 0, color: 'var(--adm-fg-secondary)' }}>{confirmModal?.description}</p>
      </AccessibleDialog>

      {/* ======================================================================
          Modal 2: Create / Extend Block Dialog
          ====================================================================== */}
      <AccessibleDialog
        open={Boolean(blockModal)}
        title={
          blockModal?.mode === 'extend'
            ? 'Ampliar o aplicar bloqueo'
            : 'Nuevo bloqueo manual temporal'
        }
        subtitle={
          blockModal?.mode === 'extend'
            ? `Identificador seudónimo ${blockModal.id}`
            : 'Restringe temporalmente el acceso al asistente para un identificador seudónimo.'
        }
        onClose={() => {
          setBlockModal(null);
          setBlockModalError(null);
        }}
        preventClose={Boolean(busyAction?.startsWith('block:'))}
        footer={
          <>
            <button
              type="button"
              className="adm-btn"
              onClick={() => {
                setBlockModal(null);
                setBlockModalError(null);
              }}
              disabled={Boolean(busyAction?.startsWith('block:'))}
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="adm-block-form"
              className="adm-btn adm-btn--primary"
              disabled={Boolean(busyAction?.startsWith('block:'))}
            >
              {busyAction?.startsWith('block:') ? (
                <Loader2 size={15} className="adm-spin" />
              ) : (
                <ShieldAlert size={15} />
              )}
              <span>{blockModal?.mode === 'extend' ? 'Guardar bloqueo' : 'Aplicar bloqueo'}</span>
            </button>
          </>
        }
      >
        {blockModal ? (
          <form id="adm-block-form" className="adm-stack" onSubmit={handleSubmitBlockModal}>
            <div className="adm-field">
              <label className="adm-field-label" htmlFor="adm-block-id">
                <span>Identificador de red</span>
              </label>
              <select
                id="adm-block-id"
                className="adm-input adm-input--mono"
                value={blockModal.id}
                disabled={blockModal.mode === 'extend'}
                onChange={(e) => setBlockModal({ ...blockModal, id: e.target.value })}
                required
              >
                <option value="">Selecciona un aviso o bloqueo</option>
                {blocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id.slice(0, 12)}… · {b.strikes} avisos
                  </option>
                ))}
              </select>
            </div>

            <div className="adm-field">
              <label className="adm-field-label" htmlFor="adm-block-hours">
                <span>Duración (horas desde ahora)</span>
                {blockModal.existingExpiresAt ? (
                  <span className="adm-field-hint adm-mono">
                    Actual: {formatDateTime(blockModal.existingExpiresAt)}
                  </span>
                ) : null}
              </label>
              <input
                id="adm-block-hours"
                type="number"
                min={1}
                max={720}
                step={1}
                className="adm-input adm-input--mono"
                value={blockModal.hours}
                onChange={(e) => setBlockModal({ ...blockModal, hours: e.target.value })}
                required
              />
              <div className="adm-quick-hours" role="group" aria-label="Duraciones rápidas">
                {[12, 24, 72, 168].map((h) => (
                  <button
                    key={h}
                    type="button"
                    className="adm-btn adm-btn--sm"
                    onClick={() => setBlockModal({ ...blockModal, hours: String(h) })}
                  >
                    {h} h
                  </button>
                ))}
              </div>
            </div>

            <div className="adm-field">
              <label className="adm-field-label" htmlFor="adm-block-reason">
                <span>Motivo del bloqueo</span>
              </label>
              <textarea
                id="adm-block-reason"
                maxLength={180}
                className="adm-textarea"
                value={blockModal.reason}
                onChange={(e) => setBlockModal({ ...blockModal, reason: e.target.value })}
                placeholder="Describe brevemente el motivo del bloqueo o ampliación…"
                required
              />
            </div>

            {blockModalError ? (
              <p className="adm-field-error" role="alert" style={{ margin: 0 }}>
                {blockModalError}
              </p>
            ) : null}
          </form>
        ) : null}
      </AccessibleDialog>

      {/* ======================================================================
          Modal 3: Conversation Transcript Reader (Fixed viewport height, plain text)
          ====================================================================== */}
      <AccessibleDialog
        open={Boolean(readerModal)}
        variant="reader"
        title={
          readerModal ? `Conversación ${readerModal.conversation.id}` : 'Lectura de conversación'
        }
        subtitle={
          readerModal
            ? `${formatDateTime(readerModal.conversation.at)} · ${readerModal.conversation.locale.toUpperCase()} · ${topicTitle(readerModal.conversation.topic || 'general')}${readerModal.conversation.ref ? ` · ref ${readerModal.conversation.ref}` : ''}`
            : undefined
        }
        onClose={() => {
          readAbortRef.current?.abort();
          setReaderModal(null);
        }}
        footer={
          readerModal ? (
            <>
              <div className="adm-row" style={{ marginRight: 'auto' }}>
                {readerModal.conversation.reported ? (
                  <span className="adm-pill adm-pill--danger">Reportada</span>
                ) : null}
                {readerModal.conversation.unknown ? (
                  <span className="adm-pill adm-pill--warn">Sin respuesta</span>
                ) : null}
                {readerModal.conversation.reviewed ? (
                  <span className="adm-pill adm-pill--ok">Revisada</span>
                ) : (
                  <span className="adm-pill">Sin revisar</span>
                )}
              </div>

              {!readerModal.conversation.reviewed ? (
                <button
                  type="button"
                  className="adm-btn adm-btn--primary adm-btn--sm"
                  onClick={() => void handleReviewConversation(readerModal.conversation.id)}
                  disabled={busyAction === `review:${readerModal.conversation.id}`}
                >
                  {busyAction === `review:${readerModal.conversation.id}` ? (
                    <Loader2 size={14} className="adm-spin" />
                  ) : (
                    <Check size={14} />
                  )}
                  <span>Marcar como revisada</span>
                </button>
              ) : null}

              <button
                type="button"
                className="adm-btn adm-btn--danger adm-btn--sm"
                onClick={() => requestDeleteConversation(readerModal.conversation)}
                disabled={busyAction === `delete:${readerModal.conversation.id}`}
              >
                <Trash2 size={14} />
                <span>Eliminar</span>
              </button>

              <button
                type="button"
                className="adm-btn adm-btn--sm"
                onClick={() => {
                  readAbortRef.current?.abort();
                  setReaderModal(null);
                }}
              >
                Cerrar
              </button>
            </>
          ) : null
        }
      >
        <div className="adm-banner adm-banner--neutral" style={{ padding: '0.625rem 0.875rem' }}>
          <Lock size={15} className="adm-banner-icon" style={{ color: 'var(--adm-fg-muted)' }} />
          <div className="adm-banner-body adm-text-sm adm-muted">
            Conversación en texto plano. Los enlaces no son interactivos. Caduca:{' '}
            <strong className="adm-mono">
              {readerModal ? formatDateTime(readerModal.conversation.expiresAt) : '—'}
            </strong>
            .
          </div>
        </div>

        {readerModal?.loading ? (
          <div className="adm-stack">
            <div className="adm-skeleton" style={{ height: '5.5rem' }} />
            <div className="adm-skeleton" style={{ height: '5.5rem' }} />
          </div>
        ) : readerModal?.error ? (
          <div className="adm-banner adm-banner--danger" role="alert">
            <AlertTriangle size={18} className="adm-banner-icon" />
            <div className="adm-banner-body">
              <p className="adm-banner-title">{readerModal.error}</p>
            </div>
            <button
              type="button"
              className="adm-btn adm-btn--sm"
              onClick={() => void handleReadConversation(readerModal.conversation)}
            >
              <RefreshCw size={14} />
              <span>Reintentar</span>
            </button>
          </div>
        ) : readerModal && readerModal.messages.length === 0 ? (
          <div className="adm-empty">
            <MessageSquare size={22} />
            <p className="adm-empty-title">Sin mensajes disponibles</p>
            <p className="adm-empty-desc">
              Esta conversación no contiene turnos depurados o ya ha caducado.
            </p>
          </div>
        ) : readerModal ? (
          <div className="adm-transcript">
            {readerModal.messages.map((msg, idx) => (
              <article key={`${msg.at}-${idx}`} className="adm-turn">
                <div className="adm-turn-head">
                  <span>Turno {idx + 1}</span>
                  <span className="adm-mono">{formatDateTime(msg.at)}</span>
                </div>
                <div className="adm-turn-block">
                  <span className="adm-turn-role">Pregunta del visitante</span>
                  <p className="adm-turn-text">{msg.question}</p>
                </div>
                <div className="adm-turn-block">
                  <span className="adm-turn-role adm-turn-role--assistant">
                    Respuesta del asistente
                  </span>
                  <p className="adm-turn-text">{msg.answer}</p>
                  <p className="adm-text-sm adm-muted">
                    {msg.unknown ? 'Sin respuesta' : topicTitle(msg.topic || 'general')}
                    {msg.usage &&
                      (msg.usage.external
                        ? ' · ' + (msg.usage.model || 'Intento de IA')
                        : ' · Respuesta local')}
                    {msg.usage?.tokens ? ' · ' + formatInt(msg.usage.tokens) + ' tokens' : ''}
                    {msg.usage?.external &&
                      (msg.usage.cost !== undefined
                        ? ' · Estimación ' + formatUsd(msg.usage.cost)
                        : ' · Coste sin confirmar')}
                  </p>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </AccessibleDialog>
    </div>
  );
}
