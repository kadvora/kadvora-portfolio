import type { APIContext } from 'astro';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { previewPath, previewSources, shotVariants } from '@/components/projects/previews';
import { settingsScope } from '@/lib/admin/scope';
import { defaultSettings, getSettings } from '@/lib/admin/settings';
import { getKV } from '@/lib/admin/kv';
import { catalog, getProjects, getProfile, getProjectBySlug } from '@/lib/content/loader';
import { GET as getImage } from '@/pages/images/projects/[...path]';
import { GET as getSitemap } from '@/pages/sitemap.xml';

const site = new URL('https://kadvora.com/');
const imagesRoot = '/images/projects/';

function readImage(path: string) {
  const request: Pick<APIContext, 'params'> = { params: { path } };
  return getImage(request as APIContext);
}

describe('Public visibility per request', () => {
  it('appends the portfolio to existing catalogs without undoing an explicit hide', async () => {
    const kv = getKV();
    const order = ['locksonar', 'kadvora-project-manager'];
    const settings = { ...defaultSettings(), order, hidden: ['locksonar'] };
    try {
      await kv.set('settings', [{ settings }]);
      const merged = await getSettings();
      expect(merged.order).toEqual([...order, 'kadvora-portfolio']);
      expect(merged.hidden).toEqual(['locksonar']);
      await kv.set('settings', [{ settings: { ...settings, hidden: order } }]);
      expect((await getSettings()).hidden).toEqual(merged.order);
      await kv.set('settings', [{ settings: { ...merged, hidden: ['kadvora-portfolio'] } }]);
      expect((await getSettings()).hidden).toEqual(['kadvora-portfolio']);
    } finally {
      await kv.delete('settings');
    }
  });

  it('keeps the catalog, sitemap, contacts and original images in sync across concurrent requests', async () => {
    const settings = defaultSettings();
    const order = [...settings.order].reverse();
    const variants = [[], order, ...order.map((slug) => [slug])];
    await Promise.all(
      variants.map(async (hidden, index) => {
        const email = `contact-${index}@example.test`;
        const expected = order.filter((slug) => !hidden.includes(slug));
        await settingsScope.run({ ...settings, email, order, hidden }, async () => {
          const response = await getSitemap({ site } as APIContext);
          const xml = await response.text();
          expect(response.headers.get('Cache-Control')).toContain('no-store');
          expect(getProfile().links.email).toBe(email);
          expect(getProjects().map((item) => item.slug)).toEqual(expected);
          for (const locale of ['es', 'en']) {
            expect(xml.includes(`/${locale}/projects/`)).toBe(expected.length > 0);
            for (const slug of order) {
              const visible = expected.includes(slug);
              expect(xml.includes(`/${locale}/projects/${slug}/`)).toBe(visible);
              expect(Boolean(getProjectBySlug(slug))).toBe(visible);
            }
          }
          // Originals are checked in. Derivatives are deliberately absent on a clean checkout.
          for (const { slug, gallery } of catalog) {
            const visible = expected.includes(slug);
            const originals = gallery?.flatMap(({ src, lightSrc }) => lightSrc ? [src, lightSrc] : [src]);
            for (const src of originals ?? []) {
              const path = src.slice(imagesRoot.length);
              const image = await readImage(path);
              expect(image.status).toBe(visible ? 200 : 404);
              if (visible) expect(image.headers.get('Cache-Control')).toContain('no-store');
              else {
                for (const format of ['webp', 'avif'] as const) {
                  const derivative = previewPath(path, 720, format);
                  const result = await readImage(derivative);
                  expect(result.status).toBe(404);
                }
              }
            }
          }
        });
      }),
    );
  });

  it('pairs matching screenshot sizes only for projects with two themes', async () => {
    for (const { slug, gallery } of catalog) {
      for (const shot of gallery ?? []) {
        const variants = shotVariants(shot.src, shot.lightSrc);
        if (slug === 'locksonar') expect(variants).toHaveLength(1);
        if (slug === 'kadvora-portfolio' || slug === 'kadvora-project-manager') {
          expect(variants.map((item) => item.theme)).toEqual(['dark', 'light']);
          expect(shot.src).not.toBe(shot.lightSrc);
        }
        for (const { src } of variants) {
          expect(src.startsWith(imagesRoot + slug + '/')).toBe(true);
          const image = await readImage(src.slice(imagesRoot.length));
          const { width, height } = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
          expect([width, height]).toEqual([shot.width, shot.height]);
        }
      }
    }
  });

  it('respects the source width, URL prefix and original filename when preparing previews', () => {
    const src = '/images/projects/checkout/report.png';
    expect(previewSources(src, 560)).toEqual({
      avif: '/images/projects/checkout/report-preview-240.avif 240w, /images/projects/checkout/report-preview-480.avif 480w',
      webp: '/images/projects/checkout/report-preview-240.webp 240w, /images/projects/checkout/report-preview-480.webp 480w',
    });
    expect(previewSources(src, 160)).toBeUndefined();
    expect(previewSources('/images/profile/portrait.jpg', 760)).toBeUndefined();
    expect(previewSources('/images/projects/checkout/icon.svg', 1024)).toBeUndefined();
  });
});
