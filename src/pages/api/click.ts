import { boundedText, clientOrigin } from '@/lib/admin/request';
import type { APIRoute } from 'astro';
import { recordLink, linkKinds, recordAction, writeLimit } from '@/lib/admin/metrics';
import { getProjectBySlug, getProjects } from '@/lib/content/loader';

export const prerender = false;
const channels = new Set([
  'hero:talk',
  'hero:projects',
  'hero:github',
  'hero:linkedin',
  'contact:github',
  'contact:linkedin',
  'contact:email',
  'contact:copy',
  'chat:email',
  'chat:github',
  'chat:linkedin',
  'other:email',
  'other:linkedin',
  'other:github',
]);
const sources = new Set(['home', 'catalog', 'detail', 'chat']);
const actions = new Set(['demo', 'code', 'packagist', 'case']);

const admit = writeLimit(40);
export const POST: APIRoute = async ({ request, locals }) => {
  const invalid = () => new Response(null, { status: 400 });
  const done = () => new Response(null, { status: 204 });
  if (request.headers.get('origin') !== clientOrigin(request, locals.originHost)) return invalid();
  const body = await boundedText(request, 96);
  if (!body) return invalid();
  const legacy = linkKinds.find((item) => item === body);
  if (legacy) {
    if (admit()) await recordLink(legacy);
    return done();
  }
  const parts = body.split(':');
  const [language, source, kind, slug] = parts;
  if (language !== 'es' && language !== 'en') return invalid();
  if (parts.length === 3 && channels.has(source + ':' + kind)) {
    if (kind === 'projects' && !getProjects().length) return done();
  } else if (
    parts.length === 4 &&
    sources.has(source) &&
    actions.has(kind) &&
    /^[a-z0-9-]+$/.test(slug)
  ) {
    // A project may have become hidden since the page loaded. Avoid a visibility oracle.
    const project = getProjectBySlug(slug);
    if (!project) return done();
    if (
      kind !== 'case' &&
      (source === 'catalog' ||
        project.stage !== 'published' ||
        !(kind === 'code'
          ? project.repoUrl
          : kind === 'demo'
            ? project.demoUrl
            : project.packagistUrl))
    )
      return done();
  } else return invalid();
  if (admit()) await recordAction(language, source, kind, slug);
  return done();
};
