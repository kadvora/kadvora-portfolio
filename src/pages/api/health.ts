import { liveProvider } from '@/lib/chat/router';
import type { APIRoute } from 'astro';

export const prerender = false;

export const GET: APIRoute = ({ locals }) => {
  const provider = liveProvider();
  return new Response(
    JSON.stringify({
      status: 'ok',
      service: 'portfolio',
      chatMode: !locals.settings.chat ? 'off' : (provider ?? 'mock'),
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    },
  );
};
