import { settingsScope } from '../admin/scope';
import yaml from 'js-yaml';
import profileYaml from '@/content/knowledge/profile.yaml?raw';
import educationYaml from '@/content/knowledge/education.yaml?raw';
import {
  EducationSchema,
  ProfileSchema,
  ProjectFrontmatterSchema,
  type Education,
  type Profile,
  type Project,
} from '@/lib/schemas/content';

// Bundle the same source files into the prerendered pages and the standalone chat server.
export const baseProfile = ProfileSchema.parse(yaml.load(profileYaml));
const education = EducationSchema.parse(yaml.load(educationYaml));
const files = import.meta.glob<string>('/src/content/projects/*.md', {
  import: 'default',
  query: '?raw',
  eager: true,
});

export const catalog = Object.entries(files)
  .map(([file, markdown]) => {
    const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!match) throw new Error(`Missing YAML frontmatter in ${file}`);
    return ProjectFrontmatterSchema.parse(yaml.load(match[1]));
  })
  .sort((a, b) => a.order - b.order);

if (new Set(catalog.map((project) => project.slug)).size !== catalog.length) {
  throw new Error('Each project must have a unique slug.');
}

export function isWorkflowVisible(): boolean {
  return settingsScope.getStore()?.workflow ?? true;
}

export function getProfile(): Profile {
  const current = settingsScope.getStore();
  if (!current) return baseProfile;
  const profile = structuredClone(baseProfile);
  const { email, github, personalGithub, linkedin, jobs, freelance } = current;
  Object.assign(profile.links, { email, github, personalGithub, linkedin });
  if (!jobs || !freelance) {
    profile.availability = jobs
      ? { es: 'Abierto a ofertas de empleo', en: 'Open to engineering roles' }
      : freelance
        ? { es: 'Disponible para proyectos', en: 'Available for projects' }
        : {
            es: 'Sin disponibilidad para nuevas colaboraciones',
            en: 'Currently unavailable for new work',
          };
  }
  const visible = new Set(getProjects().map((p) => p.slug));
  const context = profile.chatbotTechnicalContext;
  if (!visible.has('locksonar')) {
    context.workflow = profile.pillars.find((p) => p.id === 'automation')!.example.detail;
  }
  if (!isWorkflowVisible()) {
    context.expertise.cloud = {
      es: 'Alberto usa Google Cloud en proyectos propios y consulta métricas de servicio y costes antes de valorar cambios.',
      en: 'Alberto uses Google Cloud for his own projects and checks service metrics and costs before evaluating changes.',
    };
  }
  for (const pillar of profile.pillars) {
    if (!pillar.project || visible.has(pillar.project)) continue;
    if (pillar.project === 'locksonar') {
      pillar.example = {
        title: { es: 'Cómo valido una corrección', en: 'How I verify a fix' },
        detail: context.expertise.delivery,
      };
    }
    delete pillar.project;
  }
  return profile;
}

export function getEducation(): Education {
  return education;
}

export function getProjects(): Project[] {
  const current = settingsScope.getStore();
  if (!current) return [...catalog];
  return current.order.flatMap((slug) => {
    const item = catalog.find((p) => p.slug === slug);
    return item && !current.hidden.includes(slug) ? [item] : [];
  });
}

export function getProjectBySlug(slug: string): Project | undefined {
  return getProjects().find((project) => project.slug === slug);
}
