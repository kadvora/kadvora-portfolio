import { expect, it } from 'vitest';
import { loadNotices, publicNotice } from '@/lib/legal';
import draft from '../infra/public-notices.draft.json';

it('el borrador por sí solo no autoriza la publicación de los avisos', () => {
  expect(draft.PRIVACY_VERIFIED_ON).toBe('');
  expect(() => loadNotices({ PUBLIC_NOTICES_JSON: JSON.stringify(draft) })).toThrow();
});

it('carga los textos de ambos idiomas sin incluir campos internos', () => {
  const example = { ...draft, PRIVACY_VERIFIED_ON: '2026-01-01' };
  const env = { PUBLIC_NOTICES_JSON: JSON.stringify(example) };
  loadNotices(env);
  expect(env.PUBLIC_NOTICES_JSON).toBeUndefined();
  expect(publicNotice('es', env).providers).toBe(example.PRIVACY_PROVIDERS_ES);
  expect(publicNotice('en', env).providers).toBe(example.PRIVACY_PROVIDERS_EN);
  for (const change of [{ ADMIN_EMAIL: 'owner@example.test' }, { LEGAL_DETAILS_ES: '[revisar]' }]) {
    expect(() =>
      loadNotices({ PUBLIC_NOTICES_JSON: JSON.stringify({ ...example, ...change }) }),
    ).toThrow();
  }
});
