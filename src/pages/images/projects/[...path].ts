import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { APIRoute } from 'astro';
import { getProjectBySlug } from '@/lib/content/loader';

export const prerender = false;
const types: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};
export const GET: APIRoute = async ({ params }) => {
  const path = params.path || '';
  const match = /^([a-z0-9-]+)\/([\w-]+\.(png|jpe?g|avif|webp|svg))$/.exec(path);
  const absent = () => new Response(null, { status: 404 });
  if (!match || !getProjectBySlug(match[1])) return absent();
  try {
    const bytes = await readFile(join('private-assets/images/projects', path));
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': types[match[3]],
        'Cache-Control': 'private, no-store',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return absent();
  }
};
