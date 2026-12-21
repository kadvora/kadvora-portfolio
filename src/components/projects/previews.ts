// Shared by the build step and the public gallery. Keep original URLs for zoom.
export const previewWidths = [240, 480, 720, 960, 1440] as const;

export function previewPath(source: string, width: number, format: 'webp' | 'avif') {
  return source.replace(/\.[^.]+$/, `-preview-${width}.${format}`);
}

export function previewSources(source: string, maxWidth: number) {
  if (!/^\/images\/projects\/[a-z0-9-]+\/[\w.-]+\.(?:png|jpe?g|webp)$/i.test(source)) return;
  const widths = previewWidths.filter((width) => width <= maxWidth);
  if (!widths.length) return;
  const srcset = (format: 'avif' | 'webp') =>
    widths.map((width) => `${previewPath(source, width, format)} ${width}w`).join(', ');
  return { avif: srcset('avif'), webp: srcset('webp') };
}
