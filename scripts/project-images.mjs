// Usage: node scripts/project-images.mjs (Node 26).
import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { previewPath, previewWidths } from '../src/components/projects/previews.ts';

const directory = fileURLToPath(new URL('../private-assets/images/projects/', import.meta.url));
const generatedDir = fileURLToPath(new URL('../src/assets/generated/', import.meta.url));
await mkdir(generatedDir, { recursive: true });

const scriptTime = Math.max(
  (await stat(new URL(import.meta.url))).mtimeMs,
  (await stat(new URL('../src/components/projects/previews.ts', import.meta.url))).mtimeMs,
);
async function fresh(path, modified) {
  const previous = await stat(path).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  return previous?.size && previous.mtimeMs >= Math.max(scriptTime, modified);
}

async function syncCopy(sourceUrl, targetName) {
  const source = fileURLToPath(new URL(sourceUrl, import.meta.url));
  const target = join(generatedDir, targetName);
  const modified = (await stat(source)).mtimeMs;
  if (!(await fresh(target, modified))) {
    await copyFile(source, target);
  }
}

const seal = fileURLToPath(new URL('../src/assets/kadvora-seal.jpg', import.meta.url));
const sealModified = (await stat(seal)).mtimeMs;
const publicSeal = fileURLToPath(new URL('../public/brand/kadvora-seal.webp', import.meta.url));
if (!(await fresh(publicSeal, sealModified))) {
  await sharp(seal).resize({ width: 760 }).webp({ quality: 84 }).toFile(publicSeal);
}
for (const size of [320, 460]) {
  for (const format of ['avif', 'webp']) {
    const out = join(generatedDir, `seal-${size}.${format}`);
    if (await fresh(out, sealModified)) continue;
    const pipeline = sharp(seal).resize({ width: size, height: size, fit: 'cover' });
    if (format === 'avif') pipeline.avif({ quality: 65, effort: 4 });
    else pipeline.webp({ quality: 82, smartSubsample: true });
    await pipeline.toFile(out);
  }
}

const portrait = fileURLToPath(
  new URL('../public/images/profile/alberto-brunet-llinas.jpg', import.meta.url),
);
const portraitModified = (await stat(portrait)).mtimeMs;
await syncCopy('../public/images/profile/alberto-brunet-llinas.jpg', 'portrait-460.jpg');
for (const size of [192, 320, 460]) {
  for (const format of ['avif', 'webp']) {
    const out = join(generatedDir, `portrait-${size}.${format}`);
    if (await fresh(out, portraitModified)) continue;
    const pipeline = sharp(portrait).resize({ width: size, height: size, fit: 'cover' });
    if (format === 'avif') pipeline.avif({ quality: 68, effort: 4 });
    else pipeline.webp({ quality: 84, smartSubsample: true });
    await pipeline.toFile(out);
  }
}

for (const svg of [
  ['../public/brand/kadvora-logo-horizontal-dark.svg', 'kadvora-logo-horizontal-dark.svg'],
  ['../public/brand/kadvora-logo-horizontal-light.svg', 'kadvora-logo-horizontal-light.svg'],
  ['../public/brand/kadvora-mark-dark.svg', 'kadvora-mark-dark.svg'],
  ['../public/brand/kadvora-mark-light.svg', 'kadvora-mark-light.svg'],
  ['../public/images/experience/ntt-data.svg', 'ntt-data.svg'],
  ['../public/images/experience/hiberus.svg', 'hiberus.svg'],
]) {
  await syncCopy(svg[0], svg[1]);
}

let generated = 0;
for (const project of await readdir(directory, { withFileTypes: true })) {
  if (!project.isDirectory()) continue;
  const folder = join(directory, project.name);
  for (const file of await readdir(folder, { withFileTypes: true })) {
    if (
      !file.isFile() ||
      !/\.(?:png|jpe?g|webp)$/i.test(file.name) ||
      /-preview-\d+\.webp$/i.test(file.name)
    )
      continue;
    const source = join(folder, file.name);
    const original = sharp(source);
    const { width } = await original.metadata();
    const modified = (await stat(source)).mtimeMs;
    for (const size of previewWidths) {
      if (size > width) continue;
      for (const format of ['webp', 'avif']) {
        const output = previewPath(source, size, format);
        if (await fresh(output, modified)) continue;
        const image = original.clone().resize({ width: size });
        if (format === 'avif') image.avif({ quality: 63, effort: 4, chromaSubsampling: '4:4:4' });
        else image.webp({ quality: 84, smartSubsample: true });
        await image.toFile(output);
        generated++;
      }
    }
  }
}
console.log(`Generated ${generated} project previews.`);
