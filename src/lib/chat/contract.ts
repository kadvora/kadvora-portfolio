import { z } from 'zod';
import { ActiveLocaleSchema } from '@/lib/schemas/content';

export const MAX_MESSAGE_CHARS = 400;
export const MAX_HISTORY_MESSAGES = 5; // Up to 4 previous turns + 1 current user turn
export const MAX_TOTAL_CHARS = 1200;

// Shared with the composer. The API repeats these checks even for old clients.
export function isSensitive(text: string): boolean {
  const clean = text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '');
  return (
    /(?:\b(?:password|passwd|contrase[ñn]a|api[ _-]?key|token|secret|clave (?:privada|de acceso)|cvv|pin)\s*[:=]|\bbearer\s+\S+|-----BEGIN [^\n]*PRIVATE KEY-----|\b(?:sk-[\w-]{12,}|gh[pousr]_[\w-]{12,}|github_pat_\w+)|\beyJ[\w-]+\.[\w-]+\.[\w-]+|\b(?:\d[ -]?){13,19}\b|\b[A-Z]{2}\d{2}(?: ?[A-Z\d]){11,30}\b|\b(?:\d{8}|[XYZ]\d{7})[A-Z]\b)/i.test(
      clean,
    ) ||
    /\b(?:my (?:password|diagnosis|medical history)|mi (?:contrase[ñn]a|diagn[oó]stico|historial m[eé]dico)|me han diagnosticado|i was diagnosed)\b/i.test(
      clean,
    )
  );
}

export function redactPersonalData(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/https?:\/\/[^\s<>()]+[?#][^\s<>()]+/gi, '[URL]')
    .replace(/[^\s<>()[\]@]+@[^\s<>()[\]@]+/gu, '[email]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]')
    .replace(/(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}/gi, '[IP]')
    .replace(/\+?\d(?:[ ().-]{0,3}\d){6,14}\b/g, '[tel]')
    .trim();
}

export const ArchiveProofSchema = z.object({
  conversationId: z.uuid().toLowerCase(),
  deleteToken: z.uuid().toLowerCase(),
  archiveStartedAt: z.number().int().positive(),
  consentVersion: z.string().min(1).max(64),
});
export type ArchiveProof = z.infer<typeof ArchiveProofSchema>;

export const ChatRoleSchema = z.enum(['user', 'assistant']);
export type ChatRole = z.infer<typeof ChatRoleSchema>;

export const ChatMessageSchema = z
  .object({
    role: ChatRoleSchema,
    content: z.string().trim().min(1).max(MAX_MESSAGE_CHARS),
  })
  .strict();
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ChatRequestSchema = z
  .object({
    locale: ActiveLocaleSchema,
    requestId: z.uuid().optional(),
    newChat: z.boolean().optional(),
    archive: z.boolean().optional(),
    ...ArchiveProofSchema.partial().shape,
    project: z
      .string()
      .max(100)
      .regex(/^[a-z0-9-]+$/)
      .optional(),
    messages: z.array(ChatMessageSchema).min(1).max(MAX_HISTORY_MESSAGES),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.archive && !ArchiveProofSchema.safeParse(data).success) {
      ctx.addIssue({ code: 'custom', message: 'Missing consent or conversation credential.' });
    }
    const last = data.messages[data.messages.length - 1];
    if (!last || last.role !== 'user') {
      ctx.addIssue({
        code: 'custom',
        path: ['messages'],
        message: 'The last message must have role "user".',
      });
    }

    const totalChars = data.messages.reduce((sum, msg) => sum + msg.content.length, 0);
    if (totalChars > MAX_TOTAL_CHARS) {
      ctx.addIssue({
        code: 'custom',
        path: ['messages'],
        message: `Total conversation payload cannot exceed ${MAX_TOTAL_CHARS} characters.`,
      });
    }
  });
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const ChatErrorCodeSchema = z.enum([
  'BAD_REQUEST',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'UPSTREAM_UNAVAILABLE',
]);
export type ChatErrorCode = z.infer<typeof ChatErrorCodeSchema>;

export const ChatStatusSchema = z.object({
  strikes: z.number().int().nonnegative(),
  maxStrikes: z.number().int().positive(),
  blockHours: z.number().positive(),
  perMinute: z.number().int().positive(),
  perDay: z.number().int().positive(),
  enabled: z.boolean(),
  blocked: z.boolean(),
  reviewMode: z.enum(['interest', 'consent', 'off']),
  archiveEnabled: z.boolean(),
  consentVersion: z.string(),
  ref: z.string().optional(),
  expiresAt: z.number().nonnegative(),
  live: z.boolean(),
  provider: z.enum(['vertex', 'openrouter']).optional(),
});
export type ChatStatus = z.infer<typeof ChatStatusSchema>;

export const ReviewTurnSchema = z
  .object({
    question: z.string().min(1).max(MAX_MESSAGE_CHARS),
    answer: z.string().min(1).max(1800),
    receipt: z.string().regex(/^\d{13}\.[ml]\.[0-9a-f]{64}$/),
  })
  .strict();

export const ChatSuccessResponseSchema = z.object({
  ok: z.literal(true),
  mode: z.enum(['mock', 'live']),
  reply: z.string().min(1).max(1800),
  sources: z.array(z.string()),
  outOfScope: z.boolean().optional(),
  state: ChatStatusSchema.optional(),
  receipt: z.string().optional(),
  topic: z.string().optional(),
  unknown: z.boolean().optional(),
  archived: z.boolean().optional(),
  archiveFull: z.boolean().optional(),
  project: z.string().optional(),
});

export const ChatErrorResponseSchema = z.object({
  ok: z.literal(false),
  status: z.union([z.literal(400), z.literal(429), z.literal(402), z.literal(503)]),
  code: ChatErrorCodeSchema,
  message: z.string().min(1),
  retryAfterSec: z.number().int().positive().optional(),
});

export const ChatResponseSchema = z.discriminatedUnion('ok', [
  ChatSuccessResponseSchema,
  ChatErrorResponseSchema,
]);
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

export interface ChatProvider {
  readonly mode: 'mock' | 'live';
  reply(request: ChatRequest, signal?: AbortSignal): Promise<ChatResponse>;
}

export const ALLOWED_LINK_HOSTS: readonly string[] = [
  'kadvora.com',
  'www.kadvora.com',
  'github.com',
  'kadvora.github.io',
  'packagist.org',
  'linkedin.com',
  'www.linkedin.com',
];

export function isAllowedHref(rawHref: string, contactEmail = 'abrunetl@kadvora.com'): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;

  // Internal localized routes and fragment anchors
  if (/^\/(es|en)(\/[a-z0-9\-/#]*)?$/i.test(trimmed)) {
    return true;
  }
  if (/^#[a-z0-9-]+$/i.test(trimmed)) {
    return true;
  }

  // Exact official contact email only
  if (trimmed === `mailto:${contactEmail}` && /^[a-z\d._%+-]+@[a-z\d.-]+$/i.test(contactEmail))
    return true;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_LINK_HOSTS.includes(host) || host.endsWith('.kadvora.com');
  } catch {
    return false;
  }
}
