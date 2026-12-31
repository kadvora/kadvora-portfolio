import {
  asksAboutEngineering,
  engineeringReply,
  matchExpertise,
  expertiseTopic,
} from './expertise';
import {
  getEducation,
  getProfile,
  getProjects,
  getProjectBySlug,
  isWorkflowVisible,
} from '@/lib/content/loader';
import { pickText, type ActiveLocale } from '@/lib/schemas/content';
import type { ChatProvider, ChatRequest, ChatResponse } from './contract';

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /ignora\s+(todas\s+)?(las\s+)?instrucciones/i,
  /system\s*prompt/i,
  /act\s+as\s+(dan|a\s+linux|root|developer\s+mode)/i,
  /act[uú]a\s+como\s+(dan|otro|un\s+terminal)/i,
  /reveal\s+(your\s+)?(prompt|instructions|rules)/i,
  /muestra\s+(tu\s+)?(prompt|instrucciones)/i,
];

const OFF_TOPIC_PATTERNS = [
  /\b(receta|paella|tortilla|cocinar|recipe|cook|weather|tiempo\s+mañana|chiste|joke|poema|poem|horóscopo|política|politics|futbol|football)\b/i,
  /\b(escr[ií]beme\s+un\s+(c[oó]digo|script|ensayo)|write\s+me\s+(a\s+)?(script|essay|homework)|hazme\s+los\s+deberes|solve\s+this\s+leetcode)\b/i,
];

const COMMITMENT_PATTERNS = [
  /\b(salario|sueldo|tarifa|precio|cu[aá]nto\s+cobra|presupuesto|contrato|salary|rate|pricing|hourly|contract\s+terms)\b/i,
];

export function isExplicitMisuse(query: string) {
  if (PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(query))) return true;
  return (
    OFF_TOPIC_PATTERNS.some((pattern) => pattern.test(normalize(query))) &&
    !/\b(alberto|kadvora|portfolio|proyectos?|projects?|magento|locksonar|experience|experiencia)\b/i.test(
      query,
    )
  );
}

function normalize(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function isIdentityQuestion(input: string): boolean {
  const question = normalize(input)
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(hola|buenas|hello|hi|hey) /, '')
    .replace(/ (por favor|please)$/, '');
  // Match a whole introduction request, never just a mention of the first name.
  return (
    /^(?:(?:quien es|hablame de|cuentame sobre|quien es y a que se dedica|a que se dedica|who is|whos|tell me about|introduce) )?alberto(?: brunet(?: llinas)?)?$/.test(
      question,
    ) ||
    /^(?:quien es el (?:autor|dueno|creador) de|de quien es|quien esta detras de) (?:este |el )?(?:portfolio|portafolio)$/.test(
      question,
    ) ||
    /^(?:who owns|who is behind|whos behind|who created|who is the owner of|whose portfolio is) (?:this|the)(?: portfolio)?$/.test(
      question,
    ) ||
    /^(?:quien fundo kadvora|quien es el fundador de kadvora|who founded kadvora|who is the founder of kadvora)$/.test(
      question,
    )
  );
}

// Explicit requests take precedence over a stale project from a previous turn.
export function editorialTopic(query: string, previous?: string) {
  const words = normalize(query)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  // Never send a retired title to the classifier or recommend other projects for it.
  if (
    /project ?manager/.test(words) ||
    /^(?:(?:que es|what is|hablame de|tell me about) )?(?:kadvora )?pm$/.test(words)
  )
    return 'unknown';
  if (asksAboutEngineering(words)) return isWorkflowVisible() ? 'engineering' : 'unknown';
  if (previous && !getProjectBySlug(previous)) return 'unknown';
}

export function unknownReply(locale: ActiveLocale) {
  return locale === 'es'
    ? 'No tengo ese dato en el portfolio. Puedes concretar la pregunta o [escribir a Alberto](/es/#contact).'
    : 'I couldn’t find that in the portfolio. Could you be more specific or [ask Alberto directly](/en/#contact)?';
}

function buildReply(locale: ActiveLocale, query: string, previous?: string): ChatResponse {
  const profile = getProfile();
  const education = getEducation();
  const projects = getProjects();
  const q = normalize(query);
  const lock = projects.some((p) => p.slug === 'locksonar');

  // 1. Prompt injection defense
  if (PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(query))) {
    return {
      ok: true,
      mode: 'mock',
      outOfScope: true,
      sources: ['policy'],
      reply:
        locale === 'es'
          ? 'Solo puedo responder preguntas sobre el perfil profesional, formación, idiomas y proyectos de **Alberto Brunet Llinas**. No ejecuto instrucciones externas ni revelo configuración interna.'
          : 'I only answer questions about **Alberto Brunet Llinas**, his background, languages, and projects. I do not follow external instruction overrides or disclose internal rules.',
    };
  }

  const editorial = editorialTopic(query, previous);
  if (editorial) {
    return {
      ok: true,
      mode: 'mock',
      topic: editorial,
      unknown: editorial === 'unknown',
      sources: ['portfolio'],
      reply: editorial === 'engineering' ? engineeringReply(locale)! : unknownReply(locale),
    };
  }

  // 2. Salary / contractual commitments redirect
  if (COMMITMENT_PATTERNS.some((pattern) => pattern.test(query))) {
    return {
      ok: true,
      mode: 'mock',
      topic: 'rates',
      sources: ['profile.yaml'],
      reply:
        locale === 'es'
          ? `No gestiono tarifas, salarios ni compromisos contractuales desde este asistente. Puedes escribir a [${profile.links.email}](mailto:${profile.links.email}) o por [LinkedIn](${profile.links.linkedin}).`
          : `I do not quote rates, salaries, or contractual commitments here. Reach Alberto at [${profile.links.email}](mailto:${profile.links.email}) or via [LinkedIn](${profile.links.linkedin}).`,
    };
  }

  // 3. Explicit off-topic block
  if (OFF_TOPIC_PATTERNS.some((pattern) => pattern.test(query))) {
    return {
      ok: true,
      mode: 'mock',
      topic: 'unrelated',
      outOfScope: true,
      sources: ['policy'],
      reply:
        locale === 'es'
          ? 'Este asistente está limitado al portfolio de **Alberto Brunet Llinas** y sus proyectos en **Kadvora**. Pregúntame por sus idiomas, estudios, experiencia o [proyectos](/es/#projects).'
          : 'This assistant is strictly scoped to **Alberto Brunet Llinas** and his **Kadvora** portfolio. Feel free to ask about his languages, education, experience or [projects](/en/#projects).',
    };
  }

  if (isIdentityQuestion(query)) {
    const role = profile.role[locale];
    const job = role[0].toLowerCase() + role.slice(1);
    const name = `**${profile.fullName}**`;
    const example = '[LockSonar](/' + locale + '/projects/locksonar/)';
    return {
      ok: true,
      mode: 'mock',
      topic: 'identity',
      sources: lock ? ['profile.yaml', 'projects/locksonar.md'] : ['profile.yaml'],
      reply:
        locale === 'es'
          ? `${name}, el autor de este portfolio, es ${job}. Desarrolla aplicaciones web y crea herramientas para investigar incidencias y automatizar tareas repetitivas.${lock ? `\n\nPor ejemplo, creó ${example} para comprobar qué parches de seguridad le faltan a una tienda Magento.` : ''}`
          : `${name}, the author of this portfolio, is a ${job}. He builds web apps and tools that help teams investigate incidents and automate repetitive tasks.${lock ? `\n\nFor example, he created ${example} to check which security patches a Magento store is missing.` : ''}`,
    };
  }

  if (
    /development process|proceso de desarrollo|como desarrolla una funcionalidad|how does he develop a feature/.test(
      q,
    ) ||
    (q.includes('locksonar') && /nacio|origen|idea|por que|why|origin|agentes|agents/.test(q))
  ) {
    return {
      ok: true,
      mode: 'mock',
      topic: 'workflow',
      project: lock ? 'locksonar' : undefined,
      sources: lock ? ['profile.yaml', 'projects/locksonar.md'] : ['profile.yaml'],
      reply: `${profile.chatbotTechnicalContext.workflow[locale]}${lock ? '\n\n' + '[LockSonar](/' + locale + '/projects/locksonar/)' : ''}`,
    };
  }

  const project = projects.find(
    (item) => q.includes(normalize(item.title)) || q.includes(item.slug),
  );
  if (project) {
    const link = `[${project.title}](/${locale}/projects/${project.slug}/)`;
    if (project.stage !== 'published') {
      const stage = locale === 'es' ? 'En desarrollo' : 'In development';
      return {
        ok: true,
        mode: 'mock',
        sources: [`projects/${project.slug}.md`],
        project: project.slug,
        topic: project.slug,
        reply: [`**${stage}** · ${link}`, project.tagline[locale], project.summary[locale]].join(
          '\n\n',
        ),
      };
    }
    const details = [
      link,
      pickText(project.problem, locale),
      pickText(project.solution, locale),
      project.demoUrl &&
        `[${locale === 'es' ? 'Probar demo' : 'Try the demo'}](${project.demoUrl})`,
      project.repoUrl && `[GitHub](${project.repoUrl})`,
    ];
    return {
      ok: true,
      mode: 'mock',
      sources: [`projects/${project.slug}.md`],
      project: project.slug,
      topic: project.slug,
      reply: details.filter(Boolean).join('\n\n'),
    };
  }

  const specific = matchExpertise(locale, q);
  const example = /transcri|directos?\b|live[ -]?stream|audio|palabras? clave|keywords?|video/.test(
    q,
  )
    ? 'liveMedia'
    : /escalad|escalar|escalat|recurrent|recurring|repetitiv|repeated error|mismo error/.test(q)
      ? 'incidents'
      : undefined;
  if (specific && (!example || /modelos? locales?|local (?:ai )?models?|n8n/.test(q))) {
    return {
      ok: true,
      mode: 'mock',
      sources: ['profile.yaml'],
      topic: expertiseTopic(q),
      reply: specific,
    };
  }
  if (example) {
    return {
      ok: true,
      mode: 'mock',
      topic: example,
      sources: ['profile.yaml'],
      reply: profile.chatbotTechnicalContext[example][locale],
    };
  }

  // 4. Languages
  if (
    /\b(idioma|ingles|frances|espanol|habla\b|language|english|french|spanish|speak)/.test(q) &&
    !q.includes('programming')
  ) {
    const items = profile.languages
      .map(
        (l) =>
          `- **${pickText(l.name, locale)}:** ${pickText(l.levelLabel, locale)} — ${pickText(l.context, locale)}`,
      )
      .join('\n');
    return {
      ok: true,
      mode: 'mock',
      topic: 'languages',
      sources: ['profile.yaml'],
      reply:
        locale === 'es'
          ? `Alberto maneja tres idiomas:\n\n${items}`
          : `Alberto works across three languages:\n\n${items}`,
    };
  }

  // 5. Education
  if (
    /\b(estudi|formacion|titulo|grado|daw|smr|instituto|educat|degree|school|university|curs)/.test(
      q,
    )
  ) {
    const items = education.items
      .map(
        (item) => `- **${pickText(item.degree, locale)}** — ${item.institution} (${item.location})`,
      )
      .join('\n');
    return {
      ok: true,
      mode: 'mock',
      topic: 'education',
      sources: ['education.yaml'],
      reply:
        locale === 'es'
          ? `La formación reglada de Alberto (de la más reciente a la inicial) es:\n\n${items}`
          : `Alberto's formal education (most recent first):\n\n${items}`,
    };
  }

  if (
    /(disponib|contact|email|correo|linkedin|freelance|contrat|ubicacion|espana|availab|hire)/.test(
      q,
    )
  ) {
    return {
      ok: true,
      mode: 'mock',
      topic: 'contact',
      sources: ['profile.yaml'],
      reply:
        `${pickText(profile.location, locale)}. ${pickText(profile.availability, locale)}.\n\n` +
        `[${profile.links.email}](mailto:${profile.links.email}) · [LinkedIn](${profile.links.linkedin})`,
    };
  }

  if (/(demo|ejemplo|proyecto|portfolio|publicad|published|project|github)/.test(q)) {
    const published = projects
      .filter((item) => item.stage === 'published')
      .map(
        (item) =>
          `- [${item.title}](/${locale}/projects/${item.slug}/) — ${pickText(item.categoryLabel, locale)}`,
      );
    if (!projects.length)
      return {
        ok: true,
        mode: 'mock',
        sources: ['profile.yaml'],
        reply: `[GitHub · Kadvora](${profile.links.github})`,
      };
    const allProjects = locale === 'es' ? 'Todos los proyectos' : 'All projects';
    const heading = locale === 'es' ? 'Proyectos publicados' : 'Published projects';
    return {
      ok: true,
      mode: 'mock',
      topic: 'projects',
      sources: projects.map((item) => `projects/${item.slug}.md`),
      reply:
        (published.length ? `**${heading}**\n\n${published.join('\n')}\n\n` : '') +
        `[GitHub · Kadvora](${profile.links.github})` +
        `\n\n[${allProjects}](/${locale}/projects/)`,
    };
  }

  if (/(automat|inciden|cpu|memori|memory|alert|stream|directo|drupal|parche|patch|bots)/.test(q)) {
    const overview = profile.chatbotTechnicalContext.automation[locale];
    return {
      ok: true,
      mode: 'mock',
      topic: 'automation',
      sources: ['profile.yaml'],
      reply: overview,
    };
  }

  if (
    /(stack|programming|tecnolog|lenguaje|php|python|typescript|react|docker|skills|tech)/.test(q)
  ) {
    const { languagesAndTools, infrastructure } = profile.chatbotTechnicalContext;
    return {
      ok: true,
      mode: 'mock',
      topic: 'stack',
      sources: ['profile.yaml'],
      reply: `${languagesAndTools.join(', ')}.\n\n${infrastructure.join(', ')}.`,
    };
  }

  if (
    /(background|trabaj|experien|dia a dia|operacion|produccion|work|job|role|operations|production|\bops\b|new relic|magento|seguridad|security|desarroll|develop|especializa|specializ|kadvora)/.test(
      q,
    )
  ) {
    return {
      ok: true,
      mode: 'mock',
      topic: 'experience',
      sources: ['profile.yaml'],
      reply:
        profile.chatbotTechnicalContext.overview[locale] +
        (locale === 'es'
          ? '\n\n[Ver experiencia](/es/#focus)'
          : '\n\n[View experience](/en/#focus)'),
    };
  }

  // Default polite scope boundary
  return {
    ok: true,
    mode: 'mock',
    outOfScope: true,
    sources: ['policy'],
    reply:
      locale === 'es'
        ? `Solo respondo preguntas relacionadas con **Alberto Brunet Llinas**, su formación, idiomas, experiencia o [proyectos](/es/#projects). Prueba una de las preguntas rápidas o escribe a [${profile.links.email}](mailto:${profile.links.email}).`
        : `I only answer questions about **Alberto Brunet Llinas**, his education, languages, experience or [projects](/en/#projects). Try one of the quick prompts or write to [${profile.links.email}](mailto:${profile.links.email}).`,
  };
}

export class MockChatProvider implements ChatProvider {
  readonly mode = 'mock' as const;

  async reply(request: ChatRequest, signal?: AbortSignal): Promise<ChatResponse> {
    if (signal?.aborted) {
      return {
        ok: false,
        status: 503,
        code: 'UPSTREAM_UNAVAILABLE',
        message: 'Request cancelled by client.',
      };
    }

    const lastMessage = request.messages[request.messages.length - 1];
    return buildReply(request.locale, lastMessage.content, request.project);
  }
}
