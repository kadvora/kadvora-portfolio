import type { Settings as AdminSettings } from '@/lib/admin/settings';
export type { AdminSettings };
export interface AdminProject {
  slug: string;
  title: string;
  stage: 'published' | 'development';
  summary: { es: string; en: string };
  url: string;
}

export interface MetricDay {
  date: string;
  detail?: import('@/lib/admin/metrics').MetricDetails;
  recorded?: boolean;
  views: number;
  clicks: number;
  chats: number;
  questions: number;
  local: number;
  ai: number;
  unknown: number;
  errors: number;
  incidents?: Record<string, { count: number; lastAt: number }>;
  externalAnswers?: number;
  localFallbacks?: number;
  interrupted?: number;
  interruptedAI?: number;
  cost: number;
  tokens: number;
  latencyMs: number;
  topics: Record<string, number>;
  routes: Record<string, number>;
  links: Record<string, number>;
}

export interface AdminMetrics {
  days: MetricDay[];
  lossAt?: number;
  throttledAt?: number;
  topics: Record<string, number>;
  routes: Record<string, number>;
  links: Record<string, number>;
  spent: number;
  budget?: Awaited<ReturnType<typeof import('@/lib/chat/store').budgetState>>;
  canReserve?: boolean;
  provider?: 'vertex' | 'openrouter';
  configuredModel?: string;
  exampleLabels?: Record<string, string>;
  model: string;
}

export interface HealthItem {
  name: string;
  status: string;
  detail: string;
  at: number;
}

export interface BlockItem {
  id: string;
  strikes: number;
  expiresAt: number;
  reason: string;
  active: boolean;
  ref?: string;
}

export interface ConversationItem {
  id: string;
  at: number;
  expiresAt: number;
  locale: string;
  topic: string;
  topics?: string[];
  reviewMode?: string;
  reported: boolean;
  reviewed: boolean;
  unknown: boolean;
  count: number;
  ref?: string;
}

export interface ConversationMessage {
  topic?: string;
  unknown?: boolean;
  usage?: { external: boolean; model?: string; cost?: number; tokens?: number };
  question: string;
  answer: string;
  at: number;
}

export interface AuditItem {
  at: number;
  actor: string;
  action: string;
  detail: string;
  version?: number;
}

export interface AdminData {
  snapshotAt: number;
  authenticated: true;
  settings: AdminSettings;
  projects: AdminProject[];
  metrics: AdminMetrics;
  health: HealthItem[];
  blocks: BlockItem[];
  conversations: ConversationItem[];
  audit: AuditItem[];
  auditPartial?: boolean;
  alerts: string[];
  cursors: { blocks: string; conversations: string };
}

export type AdminGetResponse = { authenticated: false } | AdminData;

export type AdminActionPayload =
  | { action: 'login'; password: string }
  | { action: 'logout' }
  | { action: 'save'; settings: AdminSettings }
  | { action: 'restore'; version: number; current: number }
  | { action: 'unblock'; id: string }
  | { action: 'block'; id: string; hours: number; reason: string }
  | { action: 'review'; id: string }
  | { action: 'delete'; id: string }
  | { action: 'read'; id: string };

export type AdminPostSuccess = {
  ok: true;
  messages?: ConversationMessage[];
};

export type AdminSection =
  'resumen' | 'proyectos' | 'portfolio' | 'asistente' | 'conversaciones' | 'seguridad';

export type SecuritySubtab = 'bloqueos' | 'historial' | 'servicios';

export interface ToastItem {
  id: number;
  kind: 'ok' | 'error';
  text: string;
}

export interface ConfirmModalState {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

export interface BlockModalState {
  mode: 'create' | 'extend';
  id: string;
  hours: string;
  reason: string;
  existingExpiresAt?: number;
}

export interface ReaderModalState {
  conversation: ConversationItem;
  loading: boolean;
  error: string | null;
  messages: ConversationMessage[];
}
