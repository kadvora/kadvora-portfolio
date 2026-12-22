import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Maximize2, Minus, Plus, X } from 'lucide-react';
import type { Dictionary } from '@/i18n';
import { previewSources, shotVariants } from './previews';
import './gallery.css';

export interface ShowcaseShot {
  id: string;
  src: string;
  width: number;
  height: number;
  lightSrc?: string;
  tabLabel: string;
  caption: string;
  alt: string;
}

interface GalleryProps {
  shots: ShowcaseShot[];
  projectName: string;
  compact?: boolean;
  priority?: boolean;
  labels: Pick<
    Dictionary['caseStudy'],
    | 'enlargeShot'
    | 'closeZoom'
    | 'zoomIn'
    | 'zoomOut'
    | 'galleryAria'
    | 'prevShot'
    | 'nextShot'
    | 'fit'
    | 'actual'
    | 'panHint'
  >;
}

function Preview({
  item,
  compact,
  priority = false,
}: {
  item: ShowcaseShot;
  compact: boolean;
  priority?: boolean;
}) {
  // Lazy images use their measured width. Supply an estimate for older browsers and eager LCP images.
  const sizes = compact
    ? priority
      ? '(max-width: 760px) 88vw, min(50vw, 680px)'
      : 'auto, (max-width: 760px) 88vw, min(50vw, 680px)'
    : '(max-width: 1024px) 96vw, 960px';

  return shotVariants(item.src, item.lightSrc).map(({ src, theme }) => {
    const sources = previewSources(src, item.width);
    const lazy = priority ? false : compact || Boolean(theme);
    return (
      <picture key={src} data-shot-theme={theme}>
        {sources && <source type="image/avif" srcSet={sources.avif} sizes={sizes} />}
        {sources && <source type="image/webp" srcSet={sources.webp} sizes={sizes} />}
        <img
          src={src}
          alt={item.alt}
          loading={lazy ? 'lazy' : 'eager'}
          fetchPriority={lazy ? 'auto' : 'high'}
          decoding="async"
          width={item.width}
          height={item.height}
        />
      </picture>
    );
  });
}

export default function ProjectGallery({
  shots,
  projectName,
  labels,
  compact = false,
  priority = false,
}: GalleryProps) {
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const id = useId();
  const enlarge = useRef<HTMLButtonElement>(null);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const shot = shots[active];
  if (!shot) return null;

  return (
    <div className={compact ? 'gallery gallery-compact' : 'gallery'}>
      <div className="gallery-tools">
        <div role="tablist" aria-label={`${labels.galleryAria} · ${projectName}`}>
          {shots.map((item, index) => (
            <button
              type="button"
              key={item.id}
              role="tab"
              id={`${id}-tab-${index}`}
              ref={(el) => {
                tabs.current[index] = el;
              }}
              aria-controls={`${id}-panel-${index}`}
              aria-selected={active === index}
              tabIndex={active === index ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={(event) => {
                const keys: Record<string, number> = {
                  ArrowRight: (index + 1) % shots.length,
                  ArrowLeft: (index + shots.length - 1) % shots.length,
                  Home: 0,
                  End: shots.length - 1,
                };
                const next = keys[event.key];
                if (typeof next !== 'number') return;
                event.preventDefault();
                setActive(next);
                tabs.current[next]?.focus();
              }}
            >
              {item.tabLabel}
            </button>
          ))}
        </div>
        <button
          type="button"
          ref={enlarge}
          className="gallery-enlarge"
          onClick={() => setOpen(true)}
          title={labels.enlargeShot}
          aria-label={`${labels.enlargeShot} · ${projectName} · ${shot.tabLabel}`}
        >
          <Maximize2 size={17} aria-hidden="true" />
          {!compact && <span className="hidden sm:inline">{labels.enlargeShot}</span>}
        </button>
      </div>
      {shots.map((item, index) => (
        <div
          role="tabpanel"
          key={item.id}
          hidden={active !== index}
          id={`${id}-panel-${index}`}
          aria-labelledby={`${id}-tab-${index}`}
        >
          <button
            type="button"
            className="gallery-preview"
            onClick={() => setOpen(true)}
            aria-label={`${labels.enlargeShot} · ${item.alt}`}
          >
            {active === index && <Preview item={item} compact={compact} priority={priority && index === 0} />}
          </button>
          {!compact && <p className="mt-3 text-sm text-[var(--fg-muted)]">{item.caption}</p>}
        </div>
      ))}
      {open && (
        <Viewer
          shots={shots}
          projectName={projectName}
          labels={labels}
          active={active}
          onChange={setActive}
          onClose={() => {
            setOpen(false);
            // The original preview button is hidden if the user changed shots.
            requestAnimationFrame(() => {
              const focused = document.activeElement;
              if (!focused || focused === document.body || !focused.getClientRects().length) {
                enlarge.current?.focus({ preventScroll: true });
              }
            });
          }}
        />
      )}
    </div>
  );
}

interface ViewerProps extends GalleryProps {
  active: number;
  onChange: (index: number) => void;
  onClose: () => void;
}

function Viewer({ shots, projectName, labels, active, onChange, onClose }: ViewerProps) {
  const shot = shots[active];
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const titleId = useId();
  // Null fits the frame. All other values refer to the original image, independent of CSS breakpoints.
  const [scale, setScale] = useState<number | null>(null);
  const [fitScale, setFitScale] = useState(1);
  const ratio = scale ?? fitScale;
  const min = Math.min(fitScale, 1);
  const max = 3;

  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  useLayoutEffect(() => {
    const el = viewport.current!;
    function measure() {
      setFitScale(Math.min(el.clientWidth / shot.width, el.clientHeight / shot.height, 1));
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.scrollTop = 0;
    el.scrollLeft = 0;
    return () => observer.disconnect();
  }, [shot]);

  function zoom(next: number | null) {
    const el = viewport.current!;
    const x =
      el.scrollWidth > el.clientWidth ? (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth : 0.5;
    const y =
      el.scrollHeight > el.clientHeight
        ? (el.scrollTop + el.clientHeight / 2) / el.scrollHeight
        : 0.5;
    setScale(next === null || next < min ? null : Math.min(next, max));
    requestAnimationFrame(() => {
      el.scrollLeft = el.scrollWidth * x - el.clientWidth / 2;
      el.scrollTop = el.scrollHeight * y - el.clientHeight / 2;
    });
  }

  function change(delta: number) {
    setScale(null);
    onChange((active + delta + shots.length) % shots.length);
  }

  return (
    <dialog
      ref={dialog}
      className="image-viewer"
      aria-labelledby={titleId}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        switch (event.key) {
          case 'ArrowLeft':
            change(-1);
            break;
          case 'ArrowRight':
            change(1);
            break;
          case '+':
          case '=':
            zoom(ratio + 0.25);
            break;
          case '-':
            zoom(ratio - 0.25);
            break;
          case '0':
            zoom(null);
            break;
          case '1':
            zoom(1);
            break;
          default:
            return;
        }
        event.preventDefault();
      }}
    >
      <div className="viewer-bar">
        <h2 id={titleId} className="text-base font-bold">
          {projectName}
        </h2>
        <div className="viewer-controls">
          <button
            type="button"
            title={labels.zoomOut}
            aria-label={labels.zoomOut}
            disabled={ratio <= min}
            onClick={() => zoom(ratio - 0.25)}
          >
            <Minus size={18} />
          </button>
          <button
            type="button"
            title={labels.actual}
            aria-label={labels.actual}
            onClick={() => zoom(1)}
          >
            {Math.round(ratio * 100)}%
          </button>
          <button
            type="button"
            title={labels.zoomIn}
            aria-label={labels.zoomIn}
            disabled={ratio >= max}
            onClick={() => zoom(ratio + 0.25)}
          >
            <Plus size={18} />
          </button>
          <button type="button" aria-pressed={scale === null} onClick={() => zoom(null)}>
            {labels.fit}
          </button>
        </div>
        <button
          type="button"
          className="viewer-close"
          autoFocus
          aria-label={labels.closeZoom}
          title={labels.closeZoom}
          onClick={() => dialog.current?.close()}
        >
          <X size={22} />
        </button>
      </div>

      <div
        ref={viewport}
        className="viewer-image"
        role="region"
        tabIndex={0}
        aria-label={shot.alt}
        data-pan={ratio > fitScale}
        onPointerDown={(event) => {
          if (event.pointerType !== 'mouse' || event.button !== 0 || ratio <= fitScale) return;
          const el = event.currentTarget;
          el.setPointerCapture(event.pointerId);
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            left: el.scrollLeft,
            top: el.scrollTop,
          };
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const { x, y, left, top } = drag.current;
          event.currentTarget.scrollTo(left + x - event.clientX, top + y - event.clientY);
        }}
        onDoubleClick={() => zoom(scale === null ? 1 : null)}
      >
        {shotVariants(shot.src, shot.lightSrc).map(({ src, theme }) => (
          <img
            key={src}
            data-shot-theme={theme}
            src={src}
            alt={shot.alt}
            loading="lazy"
            width={shot.width}
            height={shot.height}
            draggable={false}
            style={{ width: shot.width * ratio, height: shot.height * ratio }}
          />
        ))}
      </div>

      <div className="viewer-footer">
        <div className="viewer-controls">
          <button
            type="button"
            aria-label={labels.prevShot}
            title={labels.prevShot}
            disabled={shots.length < 2}
            onClick={() => change(-1)}
          >
            <ArrowLeft size={20} />
          </button>
          <span>
            {active + 1} / {shots.length}
          </span>
          <button
            type="button"
            aria-label={labels.nextShot}
            title={labels.nextShot}
            disabled={shots.length < 2}
            onClick={() => change(1)}
          >
            <ArrowRight size={20} />
          </button>
        </div>
        <p aria-live="polite">
          <strong>{shot.tabLabel}</strong> · {shot.caption}
        </p>
        {ratio > fitScale && <span className="viewer-tip">{labels.panHint}</span>}
      </div>
    </dialog>
  );
}
