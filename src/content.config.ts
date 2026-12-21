import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { ProjectFrontmatterSchema } from './lib/schemas/content';

const projects = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/projects' }),
  schema: ProjectFrontmatterSchema,
});

export const collections = { projects };
