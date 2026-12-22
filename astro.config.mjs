import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';

const site = process.env.PUBLIC_SITE_URL || 'https://kadvora.com';
const publicUrl = new URL(site);

export default defineConfig({
  site,
  // Preserve the request origin in the standalone adapter so the chat can
  // compare it with the browser's Origin header, including the local port.
  security: {
    allowedDomains: [
      { hostname: publicUrl.hostname, protocol: publicUrl.protocol.slice(0, -1), port: publicUrl.port },
      { hostname: '127.0.0.1', protocol: 'http' },
      { hostname: 'localhost', protocol: 'http' },
    ],
  },
  output: 'static',
  build: {
    inlineStylesheets: 'always',
  },
  devToolbar: { enabled: false },
  adapter: node({
    mode: 'middleware',
  }),
  integrations: [
    react(),
    {
      name: 'isolate-dev-dependencies',
      hooks: {
        'astro:config:setup'({ command, updateConfig }) {
          // Astro check and build can replace prebundled React while dev still serves it.
          if (command === 'dev') {
            updateConfig({ vite: { cacheDir: process.env.ADMIN_LOCAL_PORT ? 'node_modules/.vite-portfolio-qa' : 'node_modules/.vite-portfolio-dev' } });
          }
        },
      },
    },
  ],
  i18n: {
    defaultLocale: 'es',
    locales: ['es', 'en'],
    routing: 'manual',
  },
  vite: {
    build: {
      assetsInlineLimit: 0,
    },
    plugins: [tailwindcss()],
    optimizeDeps: { include: ['zod','lucide-react'] },
    server: {
      fs: {
        deny: ['**/private-assets/**','**/.pm-worktrees/**','**/.env*','.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.chat-data/**', '**/*.sqlite*'],
      },
    },
  },
});
