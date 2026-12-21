// Usage: node scripts/project-images.mjs (Node 26).
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { previewPath, previewWidths } from '../src/components/projects/previews.ts';

const directory = fileURLToPath(new URL('../private-assets/images/projects/', import.meta.url));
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

const seal = fileURLToPath(new URL('../src/assets/kadvora-seal.jpg', import.meta.url));
const publicSeal = fileURLToPath(new URL('../public/brand/kadvora-seal.webp', import.meta.url));
if (!(await fresh(publicSeal, (await stat(seal)).mtimeMs))) {
  await sharp(seal).resize({ width: 760 }).webp({ quality: 84 }).toFile(publicSeal);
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
