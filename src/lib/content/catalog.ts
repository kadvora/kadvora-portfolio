import type { Project } from '@/lib/schemas/content';

export const PAGE_SIZE = 6;
export type CatalogFilter = 'all' | 'published' | 'development';

export function catalogPath(page: number, filter: CatalogFilter = 'all') {
  const group = filter === 'all' ? '' : `filter/${filter}/`;
  return `projects/${group}${page === 1 ? '' : `page/${page}/`}`;
}

export function catalogPages(projects: Project[], filter: CatalogFilter = 'all') {
  const items = projects
    .filter((project) => filter === 'all' || project.stage === filter)
    .sort((a, b) => Number(a.stage !== 'published') - Number(b.stage !== 'published'));
  return Array.from({ length: Math.ceil(items.length / PAGE_SIZE) }, (_, index) => ({
    page: index + 1,
    items: items.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE),
  }));
}

export function catalogGroups(projects: Project[]) {
  const group = (filter: CatalogFilter) => {
    const pages = catalogPages(projects, filter);
    return { filter, count: pages.reduce((sum, page) => sum + page.items.length, 0), pages };
  };

  const all = group('all');
  const mixed =
    projects.some((p) => p.stage === 'published') &&
    projects.some((p) => p.stage === 'development');
  return mixed ? [all, group('published'), group('development')] : [all];
}
