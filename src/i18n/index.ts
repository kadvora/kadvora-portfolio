import es from './es.json';
import en from './en.json';
import type { ActiveLocale } from '@/lib/schemas/content';

export const ACTIVE_LOCALES: readonly ActiveLocale[] = ['es', 'en'] as const;
export const DEFAULT_LOCALE: ActiveLocale = 'es';

export type Dictionary = typeof es;

const dictionaries: Record<ActiveLocale, Dictionary> = {
  es,
  en,
};

export function isActiveLocale(value: string | undefined): value is ActiveLocale {
  return value === 'es' || value === 'en';
}

export function getDictionary(locale: ActiveLocale): Dictionary {
  return dictionaries[locale];
}

export function getAlternateLocale(locale: ActiveLocale): ActiveLocale {
  return locale === 'es' ? 'en' : 'es';
}

export function switchLocalePath(pathname: string, targetLocale: ActiveLocale): string {
  const clean = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const stripped = clean.replace(/^\/(es|en)(?=\/|$)/, '');
  const suffix = stripped === '' || stripped === '/' ? '/' : stripped;
  return `/${targetLocale}${suffix}`;
}
