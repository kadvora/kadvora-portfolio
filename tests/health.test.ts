import type { APIContext } from 'astro';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { onRequest } from '@/middleware';
import { GET } from '@/pages/api/health';
import * as settings from '@/lib/admin/settings';
import * as storage from '@/lib/admin/kv';
import worker from '../infra/worker/src/index.js';

vi.mock('astro:middleware', () => ({ defineMiddleware: (fn: unknown) => fn }));

const env = {
  PUBLIC_HOST: 'site.example.test',
  ADMIN_HOST: 'panel.example.test',
  ORIGIN_URL: 'https://demo.run.app',
  ORIGIN_VERIFY_SECRET: 's'.repeat(40),
  MAINTENANCE_SECRET: 'm'.repeat(40),
};

beforeEach(() => {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.stubEnv('ADMIN_LOCAL', '0');
  vi.stubEnv('CHAT_MODE', 'vertex');
  vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'demo-portfolio');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function dispatch(request: Request) {
  const ctx = { request, url: new URL(request.url), locals: {} } as APIContext;
  return (await onRequest(ctx, async () => GET(ctx))) as Response;
}

function healthRequest(ip: string, auth = true) {
  return new Request(env.ORIGIN_URL + '/api/health', {
    headers: {
      'x-kadvora-client-ip': ip,
      'x-kadvora-trusted-host': env.PUBLIC_HOST,
      ...(auth && { 'x-kadvora-origin-secret': env.ORIGIN_VERIFY_SECRET }),
    },
  });
}

it.each([5, 10, 20, 55])('el pulso en el minuto %i no abre el almacén', async (minute) => {
  const getStore = vi.spyOn(storage, 'getKV');
  const getSettings = vi.spyOn(settings, 'getSettings');
  const send = vi.fn(async (url: string, init: RequestInit) => dispatch(new Request(url, init)));
  await worker.scheduled(
    { scheduledTime: Date.UTC(2026, 0, 1, 1, minute) },
    { ...env, CLOUD_RUN: { fetch: send } },
  );
  expect(send).toHaveBeenCalledTimes(1);
  expect(getSettings).not.toHaveBeenCalled();
  expect(getStore).not.toHaveBeenCalled();
});
it('mantiene la autenticación para el pulso', async () => {
  const getSettings = vi.spyOn(settings, 'getSettings');
  expect((await dispatch(healthRequest('127.0.0.1', false))).status).toBe(404);
  expect(getSettings).not.toHaveBeenCalled();
});
it('la consulta normal de estado conserva el proveedor y el apagado del panel', async () => {
  const getSettings = vi
    .spyOn(settings, 'getSettings')
    .mockResolvedValue(settings.defaultSettings());
  const request = healthRequest('192.0.2.1');
  expect(await (await dispatch(request)).json()).toMatchObject({
    status: 'ok',
    chatMode: 'vertex',
  });
  getSettings.mockResolvedValue({ ...settings.defaultSettings(), chat: false });
  expect(await (await dispatch(request)).json()).toMatchObject({ status: 'ok', chatMode: 'off' });
});
