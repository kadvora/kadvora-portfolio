import { getDictionary } from '@/i18n';
import { engineeringReply } from './expertise';
import { careerSummary } from '@/lib/content/career';
import { getEducation, getProfile, getProjects } from '@/lib/content/loader';
import { pickText, type ActiveLocale } from '@/lib/schemas/content';

export const MAX_KNOWLEDGE_TOKENS = 4500;

export interface CompiledKnowledge {
  locale: ActiveLocale;
  text: string;
  charCount: number;
  estimatedTokens: number;
}

export function estimateTokenCount(text: string): number {
  return Math.ceil(text.length / 3.5);
}

export function compileKnowledgeBase(locale: ActiveLocale): CompiledKnowledge {
  const profile = getProfile();
  const education = getEducation();
  const projects = getProjects();

  const lines: string[] = [];
  lines.push(`# PROFILE (${locale.toUpperCase()})`);
  lines.push(`Name: ${profile.fullName}`);
  lines.push(`Brand: ${profile.brandName}`);
  lines.push(`Role: ${pickText(profile.role, locale)}`);
  lines.push(`Location: ${pickText(profile.location, locale)}`);
  lines.push(`Availability: ${pickText(profile.availability, locale)}`);
  lines.push(`Bio: ${pickText(profile.bio, locale)}`);
  lines.push(careerSummary(profile, locale, getDictionary(locale).focus.present));
  for (const job of profile.career) lines.push(job.summary[locale]);
  lines.push(profile.personal[locale]);
  lines.push(
    `Links: website=${profile.links.website} | email=${profile.links.email} | github=${profile.links.github} | linkedin=${profile.links.linkedin}`,
  );

  lines.push('');
  lines.push('# FOCUS PILLARS');
  for (const pillar of profile.pillars) {
    lines.push(`- ${pickText(pillar.title, locale)}: ${pickText(pillar.summary, locale)}`);
    lines.push(pillar.example.detail[locale]);
  }

  lines.push('');
  lines.push('# AUTOMATION EXAMPLES');
  for (const example of profile.automations) {
    lines.push(`- ${pickText(example.title, locale)}: ${pickText(example.detail, locale)}`);
  }

  lines.push('# TECHNICAL CONTEXT (FOR SPECIFIC QUESTIONS)');
  lines.push(profile.chatbotTechnicalContext.overview[locale]);
  lines.push(profile.chatbotTechnicalContext.automation[locale]);
  lines.push(profile.chatbotTechnicalContext.workflow[locale]);
  const engineering = engineeringReply(locale);
  if (engineering) lines.push(engineering);
  lines.push(profile.chatbotTechnicalContext.incidents[locale]);
  lines.push(profile.chatbotTechnicalContext.liveMedia[locale]);
  for (const answer of Object.values(profile.chatbotTechnicalContext.expertise)) {
    lines.push(answer[locale]);
  }
  lines.push(`Primary focus: ${profile.chatbotTechnicalContext.primaryFocus.join(', ')}`);
  lines.push(`Languages & tools: ${profile.chatbotTechnicalContext.languagesAndTools.join(', ')}`);
  lines.push(`Infrastructure: ${profile.chatbotTechnicalContext.infrastructure.join(', ')}`);

  lines.push('');
  lines.push('# LANGUAGES');
  for (const lang of profile.languages) {
    lines.push(
      `- ${pickText(lang.name, locale)}: ${pickText(lang.levelLabel, locale)} (${pickText(lang.context, locale)})`,
    );
  }

  lines.push('');
  lines.push('# EDUCATION (REVERSE CHRONOLOGICAL, NO YEARS)');
  for (const item of education.items) {
    lines.push(
      `- ${pickText(item.degree, locale)} — ${item.institution} (${item.location}). ${pickText(item.focus, locale)}`,
    );
  }

  lines.push('');
  lines.push('# PROJECTS');
  for (const project of projects) {
    const tag =
      project.stage === 'published'
        ? '[REAL: PUBLISHED PRODUCTION PROJECT]'
        : '[REAL: IN DEVELOPMENT]';
    lines.push(`## ${project.title} ${tag}`);
    lines.push(`Slug: /${locale}/projects/${project.slug}`);
    lines.push(`Summary: ${pickText(project.summary, locale)}`);
    if (project.stage !== 'published') continue;
    lines.push(`Stack: ${project.stack.join(', ')}`);
    if (project.demoUrl) lines.push(`Live Demo: ${project.demoUrl}`);
    if (project.repoUrl) lines.push(`Repository: ${project.repoUrl}`);
    lines.push(`Highlights: ${project.highlights.map((h) => pickText(h, locale)).join(' | ')}`);
  }

  const text = lines.join('\n');
  const estimatedTokens = estimateTokenCount(text);

  return {
    locale,
    text,
    charCount: text.length,
    estimatedTokens,
  };
}
