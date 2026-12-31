import { catalogGroups, catalogPath } from '@/lib/content/catalog';
import type { APIRoute } from 'astro';
import { ACTIVE_LOCALES } from '@/i18n';
import { getProjects, isWorkflowVisible } from '@/lib/content/loader';

export const prerender = false;

export const GET: APIRoute = ({ site }) => {
  const projects = getProjects();
  const paths = [
    '',
    'legal/',
    'privacy/',
    ...(isWorkflowVisible() ? ['workflow/'] : []),
    ...catalogGroups(projects).flatMap(({ filter, pages }) =>
      pages.map(({ page }) => catalogPath(page, filter)),
    ),
    ...projects.map(({ slug }) => `projects/${slug}/`),
  ];
  const entries = ACTIVE_LOCALES.flatMap((locale) =>
    paths.map((path) => `  <url><loc>${new URL(`/${locale}/${path}`, site).href}</loc></url>`),
  );

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>
`,
    {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'private, no-store',
      },
    },
  );
};
