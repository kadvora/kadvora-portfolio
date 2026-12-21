import { z } from 'zod';

export const ActiveLocaleSchema = z.enum(['es', 'en']);
export type ActiveLocale = z.infer<typeof ActiveLocaleSchema>;

export const ExtensibleLocaleSchema = z.enum(['es', 'en', 'fr']);
export type ExtensibleLocale = z.infer<typeof ExtensibleLocaleSchema>;

export const LocalizedTextSchema = z.object({
  es: z.string().trim().min(1),
  en: z.string().trim().min(1),
  fr: z.string().trim().min(1).optional(),
});
export type LocalizedText = z.infer<typeof LocalizedTextSchema>;

export function pickText(text: LocalizedText, locale: ActiveLocale): string {
  return text[locale];
}

const NO_YEAR_REGEX = /\b(19|20)\d{2}\b/;

const ExampleSchema = z.object({
  title: LocalizedTextSchema,
  detail: LocalizedTextSchema,
});

const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const CareerEntrySchema = z
  .object({
    company: z.string().trim().min(1),
    logo: z.string().regex(/^\/images\/experience\/[a-z0-9-]+\.svg$/),
    start: yearMonth,
    end: yearMonth.optional(),
    role: LocalizedTextSchema,
    location: LocalizedTextSchema,
    summary: LocalizedTextSchema,
  })
  .refine((entry) => !entry.end || entry.end >= entry.start, 'Invalid employment period');

export const PillarSchema = z.object({
  id: z.enum(['operations', 'development', 'automation']),
  title: LocalizedTextSchema,
  summary: LocalizedTextSchema,
  example: ExampleSchema,
  project: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
});
export type Pillar = z.infer<typeof PillarSchema>;

export const LanguageEntrySchema = z.object({
  code: z.enum(['es', 'en', 'fr']),
  name: LocalizedTextSchema,
  levelShort: LocalizedTextSchema,
  levelLabel: LocalizedTextSchema,
  context: LocalizedTextSchema,
});
export type LanguageEntry = z.infer<typeof LanguageEntrySchema>;

export const ProfileSchema = z.object({
  fullName: z.literal('Alberto Brunet Llinas'),
  brandName: z.literal('Kadvora'),
  role: LocalizedTextSchema,
  headline: LocalizedTextSchema,
  avatarSrc: z.string().trim().min(1),
  avatarAlt: LocalizedTextSchema,
  bio: LocalizedTextSchema,
  career: z.array(CareerEntrySchema).min(1),
  personal: LocalizedTextSchema,
  location: LocalizedTextSchema,
  availability: LocalizedTextSchema,
  pillars: z.array(PillarSchema).length(3),
  automations: z.array(ExampleSchema).min(1),
  languages: z.array(LanguageEntrySchema).length(3),
  // Used strictly inside the chatbot knowledge base (never dumped as a tag soup in the UI)
  chatbotTechnicalContext: z.object({
    automation: LocalizedTextSchema,
    workflow: LocalizedTextSchema,
    incidents: LocalizedTextSchema,
    liveMedia: LocalizedTextSchema,
    overview: LocalizedTextSchema,
    expertise: z.object({
      magento: LocalizedTextSchema,
      coding: LocalizedTextSchema,
      data: LocalizedTextSchema,
      integrations: LocalizedTextSchema,
      diagnostics: LocalizedTextSchema,
      delivery: LocalizedTextSchema,
      automationDesign: LocalizedTextSchema,
      containers: LocalizedTextSchema,
      cloud: LocalizedTextSchema,
      lab: LocalizedTextSchema,
      agents: LocalizedTextSchema,
      aiApps: LocalizedTextSchema,
    }),
    primaryFocus: z.array(z.string().trim().min(1)).min(3),
    languagesAndTools: z.array(z.string().trim().min(1)).min(4),
    infrastructure: z.array(z.string().trim().min(1)).min(3),
  }),
  links: z
    .object({
      website: z.url(),
      email: z.email(),
      github: z.url(),
      personalGithub: z.url(),
      linkedin: z.url(),
    })
    .strict(),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const EducationItemSchema = z
  .object({
    id: z.enum(['daw', 'smr', 'fpb']),
    levelBadge: LocalizedTextSchema,
    degree: LocalizedTextSchema,
    institution: z.string().trim().min(1),
    location: z.string().trim().min(1),
    focus: LocalizedTextSchema,
  })
  .strict();

export const EducationSchema = z
  .object({
    items: z.array(EducationItemSchema).length(3),
  })
  .superRefine((data, ctx) => {
    const expectedOrder = ['daw', 'smr', 'fpb'] as const;
    const actualOrder = data.items.map((item) => item.id);
    if (expectedOrder.some((id, idx) => actualOrder[idx] !== id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Education items must be in reverse chronological order: ${expectedOrder.join(' -> ')}`,
      });
    }

    const serialized = JSON.stringify(data.items);
    if (NO_YEAR_REGEX.test(serialized)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Education entries must not include graduation or attendance years.',
      });
    }
  });
export type Education = z.infer<typeof EducationSchema>;

export const ArchitectureNodeSchema = z.object({
  id: z.string().trim().min(1),
  label: LocalizedTextSchema,
  detail: LocalizedTextSchema,
  layer: z.enum(['input', 'core', 'security', 'output']),
});

export const GalleryImageSchema = z.object({
  id: z.string().trim().min(1),
  src: z.string().trim().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  zoomStart: z.number().min(0).max(1).optional(),
  tabLabel: LocalizedTextSchema,
  caption: LocalizedTextSchema,
  alt: LocalizedTextSchema,
});

const PublicLink = z.url().startsWith('https://');

const projectFields = {
  slug: z.string().regex(/^[a-z0-9-]+$/),
  order: z.number().int().min(1),
  isDemo: z.literal(false),
  category: z.enum(['security', 'ai-automation', 'web-product', 'infrastructure']),
  categoryLabel: LocalizedTextSchema,
  title: z.string().trim().min(1),
  tagline: LocalizedTextSchema,
  summary: LocalizedTextSchema,
  icon: z.string().trim().min(1).optional(),
  coverImage: z.string().trim().min(1).optional(),
  coverAlt: LocalizedTextSchema.optional(),
  gallery: z.array(GalleryImageSchema).optional(),
};

// A concept needs only public copy. Reject stray repository URLs and internal notes.
const idea = z
  .object({
    ...projectFields,
    stage: z.literal('development'),
  })
  .strict();

const caseStudy = z.object({
  ...projectFields,
  stage: z.enum(['published', 'development']),
  statusLabel: LocalizedTextSchema,
  problem: LocalizedTextSchema,
  solution: LocalizedTextSchema,
  architectureSummary: LocalizedTextSchema,
  architectureNodes: z.array(ArchitectureNodeSchema).min(3).max(5),
  stack: z.array(z.string().trim().min(1)).min(2).max(8),
  highlights: z.array(LocalizedTextSchema).min(2).max(5),
  safetyGuarantees: z.array(LocalizedTextSchema).optional(),
  demoUrl: PublicLink.optional(),
  repoUrl: PublicLink.optional(),
  packagistUrl: PublicLink.optional(),
});

export const ProjectFrontmatterSchema = z.union([caseStudy, idea]).superRefine((project, ctx) => {
  if (project.stage === 'published' && !project.repoUrl && !project.demoUrl) {
    ctx.addIssue({
      code: 'custom',
      message: 'Published projects must be real and have a public repository or demo.',
    });
  }
});

export type Project = z.infer<typeof ProjectFrontmatterSchema>;
