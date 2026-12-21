// Final sections can share the same scroll position when both fit on screen.
// Respect an explicit choice there, and highlight Contact at the end of a free scroll.
export function currentSection(stops: number[], y: number, preferred: number) {
  const end = stops[stops.length - 1];
  if (y <= 1) return 0;
  if (y >= end - 1 && stops[preferred] === end) return preferred;
  let index = 0;
  while (index + 1 < stops.length && y >= (stops[index] + stops[index + 1]) / 2) index++;
  return index;
}

export function trackActiveSection(signal: AbortSignal) {
  const headerLinks = document.querySelectorAll<HTMLAnchorElement>('[data-section-link]');
  const languages = document.querySelectorAll<HTMLAnchorElement>('header a[hreflang]');
  const sections = Array.from(
    document.querySelectorAll<HTMLElement>('#main-content, #main-content section[id]'),
  );
  const hashIndex = () => sections.findIndex((section) => '#' + section.id === location.hash);
  let stops: number[] = [];
  let active = -1;
  let preferred = hashIndex();
  let frame = 0;

  function update() {
    frame = 0;
    const next = currentSection(stops, window.scrollY, preferred);
    if (active === next) return;
    active = next;
    const section = '#' + sections[active].id;
    languages.forEach((link) => {
      link.hash = active === 0 ? '' : section;
    });
    headerLinks.forEach((link) => {
      if (link.hash === (section === '#development' ? '#projects' : section)) {
        link.setAttribute('aria-current', 'location');
      } else link.removeAttribute('aria-current');
    });
  }

  function measure() {
    const bottom = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    stops = sections.map((section) => {
      const margin = parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
      const top = section.getBoundingClientRect().top + window.scrollY - margin;
      return Math.max(0, Math.min(bottom, top));
    });
    update();
  }

  function followHash() {
    preferred = hashIndex();
    update();
  }

  // A second click on an existing fragment does not emit hashchange.
  document.addEventListener(
    'click',
    (event) => {
      const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
      if (link?.pathname === location.pathname && link.hash && link.hash === location.hash) followHash();
    },
    { signal },
  );
  window.addEventListener('hashchange', followHash, { signal });
  window.addEventListener('resize', measure, { signal });
  window.addEventListener(
    'scroll',
    () => {
      if (!frame) frame = requestAnimationFrame(update);
    },
    { passive: true, signal },
  );

  const observer = new ResizeObserver(measure);
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    },
    { once: true },
  );
  sections.forEach((section) => observer.observe(section));
  measure();
}
