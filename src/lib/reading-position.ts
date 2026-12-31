import type { TransitionBeforeSwapEvent } from 'astro:transitions/client';
import { attachCarousel } from '@/components/projects/attachCarousel';
import { trackActiveSection } from './section-index';

const anchors =
  'main, main section, main [data-reading-anchor], main [data-catalog-item], [data-layout="pair"] [data-slide]';
const languageLinks = 'header a[hreflang]';
const experienceToggle = '[data-experience-toggle]';

function capturePosition() {
  const sections = Array.from(document.querySelectorAll<HTMLElement>(anchors));
  // Two columns can put the closest visible heading earlier in document order.
  let index = 0;
  let offset = -Infinity;
  sections.forEach((item, i) => {
    if (!item.getClientRects().length) return;
    const top = item.getBoundingClientRect().top;
    if (top <= 110 && top >= offset) {
      index = i;
      offset = top;
    }
  });
  return {
    index,
    offset: sections[index].getBoundingClientRect().top,
    bottom: scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2,
    details: Array.from(document.querySelectorAll<HTMLDetailsElement>('main details'), (item) => item.open),
    expanded: Array.from(
      document.querySelectorAll<HTMLButtonElement>(experienceToggle + '[aria-expanded="true"]'),
      (button) => button.getAttribute('aria-controls'),
    ),
    project: document.querySelector<HTMLElement>('[data-current]')?.dataset.name,
    workflowState: document.querySelector<HTMLElement>('[data-workflow-simulator]')?.dataset.workflowState,
    flipped: document.querySelector('[data-portrait]')?.classList.contains('flipped'),
    keyboard: document.activeElement?.matches(languageLinks + ':focus-visible'),
  };
}

type Position = ReturnType<typeof capturePosition>;

export function setupLanguageSwitch() {
  let saved: Position | undefined;
  let lastProject: string | undefined;
  let destination: string | undefined;
  let page = new AbortController();

  function initialize() {
    const position = saved;
    saved = undefined;
    const root = document.querySelector<HTMLElement>('[data-project-carousel]');
    if (root) {
      try {
        attachCarousel(root, position?.project ?? lastProject, page.signal);
      } catch {
        root.removeAttribute('data-ready');
        delete document.documentElement.dataset.js;
      }
    }
    document.querySelectorAll<HTMLButtonElement>(experienceToggle).forEach((button) => {
      button.hidden = false;
      const expanded = position?.expanded?.includes(button.getAttribute('aria-controls'));
      button.setAttribute('aria-expanded', String(!!expanded));
      button.addEventListener(
        'click',
        () => {
          button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
        },
        { signal: page.signal },
      );
    });
    if (position?.workflowState) {
      try {
        window.sessionStorage.setItem('kadvora-workflow-state', position.workflowState);
      } catch {
        // Ignore restricted storage
      }
    }
    if (position) {
      document.querySelectorAll<HTMLDetailsElement>('main details').forEach((item, index) => {
        item.open = position.details[index];
      });
      const portrait = document.querySelector<HTMLButtonElement>('[data-portrait]');
      if (portrait && position.flipped) {
        portrait.classList.add('flipped');
        portrait.title = portrait.dataset.back ?? '';
        portrait.setAttribute('aria-label', portrait.title);
      }
      const anchor = document.querySelectorAll(anchors)[position.index];
      if (anchor) {
        const align = () => {
          const top = position.bottom
            ? document.documentElement.scrollHeight
            : scrollY + anchor.getBoundingClientRect().top - position.offset;
          window.scrollTo({ top, behavior: 'instant' });
        };
        align();
        // Dev styles and translated island labels can settle after the initial
        // swap. Correct their reflow only if the reader has not moved since.
        const alignedY = scrollY;
        document.addEventListener(
          'astro:page-load',
          () => {
            if (scrollY === alignedY) align();
          },
          { once: true, signal: page.signal },
        );
      }
      history.replaceState({ ...history.state, readingPosition: position }, '');
      if (position.keyboard) {
        document
          .querySelector<HTMLAnchorElement>(languageLinks + '[aria-current]')
          ?.focus({ preventScroll: true });
      }
    }
    if (destination) {
      // After measuring the carousel, the sections below it can have moved.
      document.getElementById(destination)?.scrollIntoView({ behavior: 'instant' });
      destination = undefined;
    }
    if (document.querySelector('#focus')) trackActiveSection(page.signal);
    document.documentElement.style.removeProperty('scroll-behavior');
    document
      .querySelector<HTMLAnchorElement>(languageLinks + '[aria-current]')
      ?.addEventListener('click', (event) => event.preventDefault());
  }

  document.addEventListener('astro:before-swap', (event: TransitionBeforeSwapEvent) => {
    const next = event.newDocument;
    // A gallery outside the viewport can still contain only server HTML.
    // Let the new document supply its localized markup before React hydrates.
    document.querySelectorAll('astro-island[ssr][data-astro-transition-persist]').forEach((island) => {
      island.removeAttribute('data-astro-transition-persist');
    });
    next.documentElement.dataset.js = '1';
    next.documentElement.dataset.theme = document.documentElement.dataset.theme;
    const meta = next.querySelector<HTMLMetaElement>('#kadvora-theme-color');
    if (meta) meta.content = document.querySelector<HTMLMetaElement>('#kadvora-theme-color')!.content;

    // Capture at swap time, so scrolling while the translation loads is respected.
    const current = capturePosition();
    if (document.querySelector('[data-project-carousel]')) {
      lastProject = current.project;
    }
    const translating = event.sourceElement?.matches(languageLinks);
    if (event.navigationType === 'traverse') {
      saved = history.state?.readingPosition;
    } else {
      history.replaceState({ ...history.state, readingPosition: current }, '');
      if (translating) saved = current;
    }
    if (saved?.workflowState) {
      try {
        window.sessionStorage.setItem('kadvora-workflow-state', saved.workflowState);
      } catch {
        // Ignore restricted storage
      }
    }
    if (!saved && event.navigationType !== 'traverse') destination = event.to.hash.slice(1);
    if (saved || event.navigationType === 'traverse' || destination) {
      next.documentElement.dataset.translating = '';
      next.documentElement.style.scrollBehavior = 'auto';
    }
    page.abort();
    page = new AbortController();
  });
  // Astro calls this synchronously after its own scroll reset, before the next paint.
  document.addEventListener('astro:after-swap', initialize);
  initialize();
}
