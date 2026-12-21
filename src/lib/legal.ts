import { z } from 'zod';
import type { ActiveLocale } from './schemas/content';

const reviewed = z
  .string()
  .trim()
  .min(2)
  .refine((v) => !/\[[^\]]+\]|\{[^}]+\}|\b(todo|tbd|pendiente|placeholder|changeme)\b/i.test(v));
const email = z.string().trim().pipe(z.email());
const verifiedOn = z.iso.date();
const publicNotices = z.object({
  LEGAL_OWNER: reviewed,
  LEGAL_CONTACT: email,
  LEGAL_DETAILS_ES: reviewed,
  LEGAL_DETAILS_EN: reviewed,
  PRIVACY_BASIS_ES: reviewed,
  PRIVACY_BASIS_EN: reviewed,
  PRIVACY_PROVIDERS_ES: reviewed,
  PRIVACY_PROVIDERS_EN: reviewed,
  PRIVACY_RETENTION_ES: reviewed,
  PRIVACY_RETENTION_EN: reviewed,
  PRIVACY_TRANSFERS_ES: reviewed,
  PRIVACY_TRANSFERS_EN: reviewed,
  PRIVACY_VERIFIED_ON: verifiedOn,
});

export function assertPublicNotices(env: NodeJS.ProcessEnv): void {
  const result = publicNotices.safeParse({
    LEGAL_OWNER: owner,
    LEGAL_CONTACT: privacyEmail,
    ...env,
  });
  if (!result.success) {
    const keys = result.error.issues.map((issue) => issue.path.join('.'));
    throw new Error(`Missing or invalid public notices: ${keys.join(', ')}`);
  }
}

// Confirmed separately from the editable public contact details.
export const owner = 'Alberto Brunet Llinas';
export const privacyEmail = 'abrunetl@kadvora.com';
export function publicNotice(locale: ActiveLocale, env: NodeJS.ProcessEnv = process.env) {
  function localized(key: string) {
    return reviewed.safeParse(env[`${key}_${locale.toUpperCase()}`]).data ?? '';
  }
  return {
    summary: {
      owner: reviewed.safeParse(env.LEGAL_OWNER ?? owner).data ?? '',
      email: email.safeParse(env.LEGAL_CONTACT ?? privacyEmail).data ?? '',
      basis: localized('PRIVACY_BASIS'),
      transfers: localized('PRIVACY_TRANSFERS'),
    },
    date: verifiedOn.safeParse(env.PRIVACY_VERIFIED_ON).data,
    details: localized('LEGAL_DETAILS'),
    providers: localized('PRIVACY_PROVIDERS'),
    retention: localized('PRIVACY_RETENTION'),
  };
}

// General retention is a separate, documented processing decision. Fail back
// to voluntary review unless production has a dated assessment and notice.
export function reviewMode(env: NodeJS.ProcessEnv = process.env): 'interest' | 'consent' | 'off' {
  if (env.CHAT_REVIEW_MODE === 'off') return 'off';
  const dev = import.meta.env.MODE === 'development' && !env.K_SERVICE;
  if ((env.CHAT_REVIEW_MODE ?? (dev ? 'interest' : 'consent')) !== 'interest') return 'consent';
  if (dev) return 'interest';
  const assessment = verifiedOn.safeParse(env.PRIVACY_INTEREST_VALIDATED_ON);
  const notice = verifiedOn.safeParse(env.PRIVACY_VERIFIED_ON);
  return assessment.success &&
    notice.success &&
    assessment.data <= notice.data &&
    Date.parse(notice.data) <= Date.now()
    ? 'interest'
    : 'consent';
}

export function loadNotices(env: NodeJS.ProcessEnv) {
  if (env.PUBLIC_NOTICES_JSON) {
    let result;
    try {
      result = publicNotices
        .strict()
        .safeParse({
          LEGAL_OWNER: owner,
          LEGAL_CONTACT: privacyEmail,
          ...JSON.parse(env.PUBLIC_NOTICES_JSON),
        });
    } catch {
      throw new Error('Invalid public notice configuration');
    }
    if (!result.success) throw new Error('Invalid public notice fields');
    Object.assign(env, result.data);
    delete env.PUBLIC_NOTICES_JSON;
  }
  assertPublicNotices(env);
}
