import type { AdminProject, AdminData, AdminGetResponse, AdminSettings } from './types';

export const API_ENDPOINT = '/api/admin';
const MADRID_TZ = 'Europe/Madrid';

const intFmt = new Intl.NumberFormat('es-ES');
const decFmt = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const costFmt = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 7,
});
const dateTimeFmt = new Intl.DateTimeFormat('es-ES', {
  timeZone: MADRID_TZ,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const shortDateFmt = new Intl.DateTimeFormat('es-ES', {
  timeZone: MADRID_TZ,
  day: '2-digit',
  month: 'short',
});
const timeOnlyFmt = new Intl.DateTimeFormat('es-ES', {
  timeZone: MADRID_TZ,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const FIELD_LABELS: Record<keyof Omit<AdminSettings, 'version'>, string> = {
  email: 'Correo público',
  personalGithub: 'GitHub personal',
  github: 'GitHub organización',
  linkedin: 'LinkedIn',
  jobs: 'Disponibilidad laboral',
  freelance: 'Disponibilidad proyectos',
  chat: 'Estado del asistente',
  workflow: 'Flujo de ingeniería E2E',
  budget: 'Presupuesto',
  perMinute: 'Límite por minuto',
  perDay: 'Límite diario',
  strikes: 'Avisos previos',
  banHours: 'Horas de bloqueo',
  order: 'Orden de proyectos',
  hidden: 'Visibilidad de proyectos',
};

export function formatDateTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Sin registro';
  return dateTimeFmt.format(new Date(ms));
}

export function formatTimeOnly(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  return timeOnlyFmt.format(new Date(ms));
}

export function formatDayShort(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return shortDateFmt.format(date);
}

export function formatMadridDateKey(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MADRID_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const y = parts.find((p) => p.type === 'year')?.value ?? '';
  const m = parts.find((p) => p.type === 'month')?.value ?? '';
  const d = parts.find((p) => p.type === 'day')?.value ?? '';
  return y && m && d ? `${y}-${m}-${d}` : '';
}

export function formatRelativeExpiry(expiresAt: number, nowMs: number): string {
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) return 'Sin vencimiento';
  const diff = expiresAt - nowMs;
  if (diff <= 0) return 'Expirado';
  if (diff < 60000) return 'Vence en menos de 1 min';
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `Vence en ${mins} min`;
  const hours = Math.round(diff / 3600000);
  if (hours < 48) return `Vence en ${hours} h`;
  const days = Math.round(hours / 24);
  return `Vence en ${days} d`;
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return '$0,00';
  if (amount > 0 && amount < 0.0000001) return '< $0,0000001';
  if (amount > 0 && amount < 1) return `$${costFmt.format(amount)}`;
  return `$${decFmt.format(amount)}`;
}

export function incidentTitle(code: string): string {
  const causes: Record<string, string> = {
    http_400: 'HTTP 400 · Solicitud rechazada',
    http_401: 'HTTP 401 · Autenticación rechazada',
    http_403: 'HTTP 403 · Acceso denegado',
    http_404: 'HTTP 404 · Revisar el modelo, la región y la ruta',
    http_429: 'HTTP 429 · Cuota o límite de peticiones',
    credentials: 'No se pudo obtener la credencial del servicio',
    configuration: 'Configuración o tamaño de la solicitud',
    timeout: 'Tiempo de espera agotado',
    cancelled: 'Solicitud cancelada',
    network: 'Fallo de conexión',
    invalid_response: 'Respuesta o tema no válido',
    missing_usage: 'Faltan datos de consumo o tarifa',
    accounting: 'Fallo al actualizar el presupuesto',
    processing: 'Error al procesar la pregunta',
  };
  if (/^http_[1-5]\d\d$/.test(code)) return causes[code] ?? 'Proveedor · HTTP ' + code.slice(5);
  return Object.hasOwn(causes, code) ? causes[code] : 'Incidencia sin clasificar';
}

export function metricLabel(key: 'links' | 'routes', value: string, projects: AdminProject[]) {
  const links: Record<string, string> = {
    github: 'GitHub',
    linkedin: 'LinkedIn',
    email: 'Abrir correo',
    copy: 'Copiar correo',
    talk: 'Hablemos',
    projects: 'Ver proyectos',
    personal: 'GitHub personal',
    case: 'Abrir ficha',
    code: 'Código del proyecto',
    demo: 'Demo del proyecto',
    packagist: 'Packagist',
  };
  if (key === 'links') return Object.hasOwn(links, value) ? links[value] : 'Otros enlaces';
  const [language, page] = value.split('/');
  const pages: Record<string, string> = {
    home: 'Inicio',
    workflow: 'Flujo E2E',
    projects: 'Proyectos',
    legal: 'Aviso legal',
    privacy: 'Privacidad',
  };
  const name = Object.hasOwn(pages, page)
    ? pages[page]
    : (projects.find((p) => p.slug === page)?.title ?? 'Otra página');
  return language === 'es' || language === 'en' ? name + ' · ' + language.toUpperCase() : name;
}

export function formatInt(value: number): string {
  return Number.isFinite(value) ? intFmt.format(Math.round(value)) : '0';
}

export function isValidHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseErrorMessage(payload: unknown, fallback: string): string {
  if (isRecord(payload) && typeof payload.error === 'string' && payload.error.trim()) {
    return payload.error.trim();
  }
  return fallback;
}

export function isAdminGetResponse(value: unknown): value is AdminGetResponse {
  if (!isRecord(value) || typeof value.authenticated !== 'boolean') return false;
  if (!value.authenticated) return true;
  return (
    isRecord(value.settings) &&
    Array.isArray(value.projects) &&
    isRecord(value.metrics) &&
    Array.isArray(value.metrics.days) &&
    Array.isArray(value.health) &&
    Array.isArray(value.blocks) &&
    Array.isArray(value.conversations) &&
    Array.isArray(value.audit) &&
    Array.isArray(value.alerts)
  );
}

export function normalizeAdminData(raw: AdminData): AdminData {
  return {
    ...raw,
    settings: {
      ...raw.settings,
      order: Array.isArray(raw.settings.order) ? [...raw.settings.order] : [],
      hidden: Array.isArray(raw.settings.hidden) ? [...raw.settings.hidden] : [],
    },
    metrics: {
      ...raw.metrics,
      days: Array.isArray(raw.metrics.days) ? raw.metrics.days : [],
      topics: isRecord(raw.metrics.topics) ? raw.metrics.topics : {},
      routes: isRecord(raw.metrics.routes) ? raw.metrics.routes : {},
      links: isRecord(raw.metrics.links) ? raw.metrics.links : {},
      spent:
        typeof raw.metrics.spent === 'number' && Number.isFinite(raw.metrics.spent)
          ? raw.metrics.spent
          : 0,
      model: typeof raw.metrics.model === 'string' ? raw.metrics.model : '',
    },
  };
}

export function cloneSettings(settings: AdminSettings): AdminSettings {
  return {
    ...settings,
    order: [...settings.order],
    hidden: [...settings.hidden],
  };
}

function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameStringSet(a: string[], b: string[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

export function getDirtyFields(
  draft: AdminSettings,
  saved: AdminSettings,
): Array<keyof Omit<AdminSettings, 'version'>> {
  const dirty: Array<keyof Omit<AdminSettings, 'version'>> = [];
  if (draft.email.trim() !== saved.email) dirty.push('email');
  if (draft.personalGithub.trim() !== saved.personalGithub) dirty.push('personalGithub');
  if (draft.github.trim() !== saved.github) dirty.push('github');
  if (draft.linkedin.trim() !== saved.linkedin) dirty.push('linkedin');
  if (draft.jobs !== saved.jobs) dirty.push('jobs');
  if (draft.freelance !== saved.freelance) dirty.push('freelance');
  if (draft.chat !== saved.chat) dirty.push('chat');
  if (draft.workflow !== saved.workflow) dirty.push('workflow');
  if (draft.budget !== saved.budget) dirty.push('budget');
  if (draft.perMinute !== saved.perMinute) dirty.push('perMinute');
  if (draft.perDay !== saved.perDay) dirty.push('perDay');
  if (draft.strikes !== saved.strikes) dirty.push('strikes');
  if (draft.banHours !== saved.banHours) dirty.push('banHours');
  if (!sameStringArray(draft.order, saved.order)) dirty.push('order');
  if (!sameStringSet(draft.hidden, saved.hidden)) dirty.push('hidden');
  return dirty;
}

export function validateSettings(
  draft: AdminSettings,
): Partial<Record<keyof Omit<AdminSettings, 'version'>, string>> {
  const errors: Partial<Record<keyof Omit<AdminSettings, 'version'>, string>> = {};
  if (!EMAIL_RE.test(draft.email.trim())) {
    errors.email = 'Introduce una dirección de correo válida.';
  }
  if (!/^https:\/\/github\.com\/[a-z\d][a-z\d-]{0,38}\/?$/i.test(draft.personalGithub.trim())) {
    errors.personalGithub = 'Utiliza la URL de un perfil de GitHub.';
  }
  if (!/^https:\/\/github\.com\/[a-z\d][a-z\d-]{0,38}\/?$/i.test(draft.github.trim())) {
    errors.github = 'Utiliza la URL de un perfil de GitHub.';
  }
  if (!/^https:\/\/(?:www\.)?linkedin\.com\/in\/[\w-]+\/?$/i.test(draft.linkedin.trim())) {
    errors.linkedin = 'Utiliza la URL de un perfil de LinkedIn.';
  }
  if (!Number.isFinite(draft.budget) || draft.budget < 0 || draft.budget > 100) {
    errors.budget = 'El presupuesto debe estar entre 0 y 100 USD.';
  }
  if (!Number.isInteger(draft.perMinute) || draft.perMinute < 1 || draft.perMinute > 60) {
    errors.perMinute = 'Introduce un entero entre 1 y 60';
  }
  if (!Number.isInteger(draft.perDay) || draft.perDay < 1 || draft.perDay > 1000) {
    errors.perDay = 'Introduce un entero entre 1 y 1000';
  } else if (Number.isInteger(draft.perMinute) && draft.perDay < draft.perMinute) {
    errors.perDay = 'El límite diario debe cubrir al menos el límite por minuto.';
  }
  if (!Number.isInteger(draft.strikes) || draft.strikes < 1 || draft.strikes > 10) {
    errors.strikes = 'Introduce un entero entre 1 y 10';
  }
  if (!Number.isInteger(draft.banHours) || draft.banHours < 1 || draft.banHours > 720) {
    errors.banHours = 'Introduce un entero entre 1 y 720';
  }
  return errors;
}

interface HealthVisual {
  label: string;
  tone: 'ok' | 'warn' | 'danger' | 'neutral';
  degraded: boolean;
}

export function classifyHealth(rawStatus: string): HealthVisual {
  const normalized = rawStatus.trim().toLowerCase();
  if (
    normalized === 'ok' ||
    normalized === 'healthy' ||
    normalized === 'operational' ||
    normalized === 'operativo' ||
    normalized === 'up' ||
    normalized === 'active'
  ) {
    return { label: 'Operativo', tone: 'ok', degraded: false };
  }
  if (
    normalized === 'degraded' ||
    normalized === 'degradado' ||
    normalized === 'warn' ||
    normalized === 'warning' ||
    normalized === 'partial'
  ) {
    return { label: 'Degradado', tone: 'warn', degraded: true };
  }
  if (
    normalized === 'disabled' ||
    normalized === 'desactivado' ||
    normalized === 'off' ||
    normalized === 'paused'
  ) {
    return { label: 'Desactivado', tone: 'neutral', degraded: false };
  }
  if (
    normalized === 'no_data' ||
    normalized === 'no-data' ||
    normalized === 'nodata' ||
    normalized === 'empty' ||
    normalized === 'unknown' ||
    normalized === 'sin datos' ||
    normalized === 'sin_datos'
  ) {
    return { label: 'Sin datos', tone: 'neutral', degraded: false };
  }
  if (
    normalized === 'error' ||
    normalized === 'down' ||
    normalized === 'failed' ||
    normalized === 'unhealthy' ||
    normalized === 'critical'
  ) {
    return { label: 'Con error', tone: 'danger', degraded: true };
  }
  return { label: rawStatus || 'Sin datos', tone: 'neutral', degraded: false };
}

export function buildOrderedProjects(projects: AdminProject[], order: string[]): AdminProject[] {
  const bySlug = new Map<string, AdminProject>();
  for (const project of projects) {
    bySlug.set(project.slug, project);
  }
  const result: AdminProject[] = [];
  const seen = new Set<string>();
  for (const slug of order) {
    const project = bySlug.get(slug);
    if (project && !seen.has(slug)) {
      result.push(project);
      seen.add(slug);
    }
  }
  for (const project of projects) {
    if (!seen.has(project.slug)) {
      result.push(project);
      seen.add(project.slug);
    }
  }
  return result;
}
