import { appearance, createMotion, distance, sampleMotion, snap, wrap } from './carousel';

export function attachCarousel(
  root: HTMLElement,
  resumeProject: string | undefined,
  signal: AbortSignal,
) {
  if (root.dataset.layout !== 'carousel') return;
  const track = root.querySelector<HTMLElement>('[data-track]')!;
  const controls = root.querySelector<HTMLElement>('[data-controls]')!;
  const previous = controls.querySelector<HTMLButtonElement>('[data-previous]')!;
  const next = controls.querySelector<HTMLButtonElement>('[data-next]')!;
  const counter = controls.querySelector<HTMLElement>('[data-count]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const slides = Array.from(track.querySelectorAll<HTMLElement>('[data-slide]'));
  let active = -1;
  let position = Math.max(0, slides.findIndex((slide) => slide.dataset.name === resumeProject));
  let target = position;
  let velocity = 0;
  let frame = 0;
  let stride = 1;
  let wheelTimer = 0;
  let wheelStart = 0;
  let wheelTime = 0;
  let dragged = false;
  let pointer: { id: number; x: number; y: number; start: number; time: number; lastX: number } | null =
    null;

  function paint(node: HTMLElement, offset: number) {
    const { scale, opacity, details } = appearance(offset);
    node.style.visibility = opacity ? 'visible' : 'hidden';
    if (!opacity) return;
    node.style.transform = `translate3d(${offset * stride}px,0,0) scale(${scale})`;
    node.style.opacity = String(opacity);
    node.style.setProperty('--details', String(details));
    node.style.zIndex = String(Math.round(opacity * 10));
    node.dataset.offset = String(offset);
  }

  function render() {
    const centered = wrap(Math.round(position), slides.length);
    slides.forEach((slide, i) => {
      const offset = distance(i, position, slides.length);
      paint(slide, offset);
    });
    if (active === centered) return;
    active = centered;
    slides.forEach((slide, i) => {
      const article = slide.querySelector('article')!;
      if (i !== active && article.contains(document.activeElement)) track.focus({ preventScroll: true });
      article.inert = i !== active;
      slide.toggleAttribute('data-current', i === active);
    });
    counter.textContent = `${active + 1} / ${slides.length}`;
    status.textContent = `${slides[active].dataset.name} · ${counter.textContent}`;
  }

  function measure() {
    const width = slides[0].offsetWidth;
    // At rest half a full-size slide meets half an 80% slide, plus a gutter.
    stride = width * 0.9 + (track.clientWidth < 760 ? 10 : 24);
    render();
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(wheelTimer);
    wheelTimer = 0;
  }

  function settle(destination: number, button = false) {
    stop();
    target = destination;
    const motion = createMotion(position, target, velocity, { button, reduced: reduced.matches });
    let elapsed = 0;
    let last = performance.now();

    function tick(now: number) {
      // Keep a delayed frame from skipping the entire transition on a busy page.
      elapsed += Math.min(40, Math.max(0, now - last));
      last = now;
      if (elapsed >= motion.duration || motion.from === motion.to) {
        frame = 0;
        position = target = wrap(target, slides.length);
        velocity = 0;
      } else {
        ({ position, velocity } = sampleMotion(motion, elapsed));
        frame = requestAnimationFrame(tick);
      }
      render();
    }

    frame = requestAnimationFrame(tick);
  }

  function step(delta: number) {
    settle((frame ? target : Math.round(position)) + delta, true);
  }

  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  root.addEventListener('keydown', (event) => {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      (event.target as Element).closest('dialog,[role="tablist"],input')
    )
      return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      step(event.key === 'ArrowRight' ? 1 : -1);
    }
  });

  track.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return;
    dragged = false;
    if (
      event.button !== 0 ||
      (event.target as Element).closest('dialog,a,button:not(.gallery-preview)')
    )
      return;
    pointer = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: position,
      time: event.timeStamp,
      lastX: event.clientX,
    };
  });
  track.addEventListener('pointermove', (event) => {
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!event.buttons) {
      release(event);
      return;
    }
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!dragged) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (Math.abs(dx) < Math.abs(dy)) {
        pointer = null;
        return;
      }
      stop();
      velocity = 0;
      pointer.start = position;
      dragged = true;
      track.setPointerCapture(event.pointerId);
      track.toggleAttribute('data-dragging', true);
    }
    const dt = Math.max(4, event.timeStamp - pointer.time) / 1000;
    const speed = (pointer.lastX - event.clientX) / stride / dt;
    velocity += (speed - velocity) * Math.min(1, dt * 14);
    pointer.lastX = event.clientX;
    pointer.time = event.timeStamp;
    position = pointer.start - dx / stride;
    render();
  });
  function release(event: PointerEvent) {
    if (!pointer || event.pointerId !== pointer.id) return;
    if (dragged) {
      // A stationary pointer should start the return at rest. Decay the last
      // measured speed instead of switching abruptly at a time threshold.
      const pause = Math.max(0, event.timeStamp - pointer.time);
      velocity *= Math.max(0, 1 - pause / 100);
      track.removeAttribute('data-dragging');
      settle(snap(position, pointer.start, velocity));
    }
    pointer = null;
  }
  track.addEventListener('pointerleave', (event) => {
    if (!dragged && event.pointerId === pointer?.id) pointer = null;
  });
  track.addEventListener('pointerup', release);
  track.addEventListener('pointercancel', release);
  track.addEventListener('lostpointercapture', (event) => {
    // On touch, taking capture from the image bubbles its loss up to the track.
    // Only the track losing its own capture ends the drag.
    if (event.target === track) release(event);
  });
  track.addEventListener(
    'click',
    (event) => {
      const origin = event.target as Element;
      if (origin.closest('dialog')) return;
      const card = origin.closest<HTMLElement>('[data-offset]');
      if (dragged && event.detail > 0) {
        event.preventDefault();
        event.stopPropagation();
        dragged = false;
      } else if (card && !card.hasAttribute('data-current')) {
        event.preventDefault();
        event.stopPropagation();
        settle(Math.round(position + Number(card.dataset.offset)), true);
      }
    },
    true,
  );

  track.addEventListener(
    'wheel',
    (event) => {
      if (
        event.ctrlKey ||
        pointer ||
        (event.target as Element).closest('dialog')
      )
        return;
      const dx = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
      if (!dx || (!event.shiftKey && Math.abs(dx) <= Math.abs(event.deltaY))) return;
      event.preventDefault();
      if (!wheelTimer) {
        stop();
        wheelStart = position;
        velocity = 0;
        wheelTime = event.timeStamp - 16;
      }
      clearTimeout(wheelTimer);
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stride : 1;
      const delta = Math.min(0.65, Math.max(-0.65, (dx * unit) / stride));
      const dt = Math.max(0.008, (event.timeStamp - wheelTime) / 1000);
      wheelTime = event.timeStamp;
      velocity += (delta / dt - velocity) * Math.min(1, dt * 12);
      position += delta;
      render();
      wheelTimer = window.setTimeout(() => settle(snap(position, wheelStart, velocity, 0.16)), 110);
    },
    { passive: false },
  );

  root.setAttribute('data-ready', '');
  controls.hidden = false;
  root.setAttribute('aria-roledescription', root.dataset.carouselLabel!);
  track.setAttribute('role', 'group');
  track.setAttribute('aria-label', track.dataset.navigate!);
  track.tabIndex = 0;
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(track);
  signal.addEventListener(
    'abort',
    () => {
      stop();
      observer.disconnect();
    },
    { once: true },
  );
}
