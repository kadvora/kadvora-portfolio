import { getDictionary } from '@/i18n';
import { careerSummary } from '@/lib/content/career';
import { getProfile, isWorkflowVisible } from '@/lib/content/loader';
import type { ActiveLocale, Profile } from '@/lib/schemas/content';

export function asksAboutEngineering(query: string) {
  return /\b(?:(?:kadvora)?forge|e2e|engineering workflow|flujo de ingenieria)\b/i.test(query);
}

export function engineeringLink(locale: ActiveLocale) {
  if (!isWorkflowVisible()) return '';
  const label = locale === 'es' ? 'Flujo de Ingeniería E2E' : 'E2E Engineering Workflow';
  return '[' + label + '](/' + locale + '/workflow/)';
}

export function engineeringReply(locale: ActiveLocale) {
  const link = engineeringLink(locale);
  if (!link) return;
  const explanation =
    locale === 'es'
      ? 'Kadvora Forge no puede desplegar por ti. El panel privado consulta versiones y costes en modo de solo lectura. Solo puede registrar una propuesta inmutable que caduca a las 24 horas. Para publicar, una persona autorizada elige el commit e inicia un flujo independiente que verifica la política de producción.'
      : 'Kadvora Forge cannot release an app for you. The private dashboard has read-only access to versions and costs. It can only record an immutable proposal that expires after 24 hours. An authorized person selects the commit and starts a separate release workflow that checks production policy.';
  return explanation + '\n\n' + link;
}

type Subject = 'career' | keyof Profile['chatbotTechnicalContext']['expertise'];
type Rule = { subject: Subject; hint: string; pattern: RegExp };

// Prefer a specific technology or practice to a broad subject such as Magento.
const rules: Rule[] = [
  {
    subject: 'career',
    hint: 'employers, dates, roles, career progression and mentoring',
    pattern:
      /\b(ntt ?data|hiberus|trayectoria|carrera profesional|empresas?|donde (?:ha )?trabaja\w*|career|employers?|companies|mentoring|where (?:has|does|did) \w+ work\w*)\b/,
  },
  {
    subject: 'cloud',
    hint: 'Google Cloud, GCP',
    pattern:
      /\b(gcp|google cloud|cloud run|cloud sql|bigquery|looker studio|vertex ai|firestore|compute engine)\b/,
  },
  {
    subject: 'lab',
    hint: 'home lab, Linux, Proxmox',
    pattern:
      /\b(proxmox|linux|adguard|wireguard|home ?lab|home server|self.hosting|servidor en casa|laboratorio domestico)\b/,
  },
  {
    subject: 'containers',
    hint: 'Docker, Compose, Kubernetes',
    pattern: /\b(docker|dockerfiles?|kubernetes|k8s|containers?|contenedores?)\b/,
  },
  {
    subject: 'automationDesign',
    hint: 'n8n, custom workflows, retries, queues',
    pattern: /\b(n8n|colas|reintentos?|asincron\w*|async\w*|queues?|retries|custom workflows?)\b/,
  },
  {
    subject: 'aiApps',
    hint: 'AI apps, local models, MCP, chatbot',
    pattern:
      /\b(mcp|modelos? locales?|local (?:ai )?models?|chatbots?|este asistente|this assistant|apis? de ia|ai apis?)\b/,
  },
  {
    subject: 'agents',
    hint: 'working with AI agents, delegation, tools',
    pattern:
      /\b(agentes?|agents?|ia|ai|inteligencia artificial|artificial intelligence|codex|antigravity|claude|opencode)\b/,
  },
  {
    subject: 'diagnostics',
    hint: 'incident investigation, Apigee, New Relic',
    pattern:
      /\b(apigee|new ?relic|diagnos\w*|debug\w*|troubleshoot\w*|monitoriz\w*|observability|trazas|traces)\b|(?:investig|gestiona|handle|resolve|resuelve).*(?:inciden|fallo|error)/,
  },
  {
    subject: 'delivery',
    hint: 'Git, testing, reviews, CI/CD, deployments',
    pattern:
      /\b(git|ci\/?cd|test(?:ing|s)?|pruebas|despliegues?|deployments?|code reviews?|revision de codigo)\b/,
  },
  {
    subject: 'integrations',
    hint: 'API integrations, PUBG',
    pattern: /\b(apis?|rest|graphql|soap|webhooks?|pubg|integraciones|integrations?)\b/,
  },
  {
    subject: 'data',
    hint: 'databases, SQL, migrations',
    pattern: /\b(bases? de datos|databases?|sql|migraciones|migrations)\b/,
  },
  {
    subject: 'coding',
    hint: 'programming languages, frameworks',
    pattern:
      /\b(lenguajes?|programming languages?|frameworks?|php|javascript|typescript|python|knockout|symfony|laravel)\b/,
  },
  {
    subject: 'magento',
    hint: 'Magento modules, checkout, cron',
    pattern: /\b(magento|checkout|observers?|cron|adobe commerce)\b/,
  },
];

export const expertiseChoices = rules.map(({ subject }) => 'bio.' + subject);
export const expertiseHint = rules
  .map(({ subject, hint }) => 'bio.' + subject + '=' + hint)
  .join('; ');

function responseFor(locale: ActiveLocale, rule?: Rule) {
  if (!rule) return;
  const profile = getProfile();
  if (rule.subject === 'career') {
    const positions = careerSummary(profile, locale, getDictionary(locale).focus.present);
    return positions + '\n\n' + profile.chatbotTechnicalContext.overview[locale];
  }
  return profile.chatbotTechnicalContext.expertise[rule.subject][locale];
}

export function matchExpertise(locale: ActiveLocale, normalizedQuestion: string) {
  return responseFor(
    locale,
    rules.find(({ pattern }) => pattern.test(normalizedQuestion)),
  );
}

export function expertiseReply(locale: ActiveLocale, topic: string) {
  if (topic === 'engineering') return engineeringReply(locale);
  return responseFor(
    locale,
    rules.find(({ subject }) => topic === 'bio.' + subject),
  );
}

export function expertiseTopic(q: string) {
  const rule = rules.find(({ pattern }) => pattern.test(q));
  return rule ? 'bio.' + rule.subject : undefined;
}
