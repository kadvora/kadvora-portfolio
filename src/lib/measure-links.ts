// Fixed categories only. Never send a URL, clipboard contents or a visitor identifier.
function send(action: string, language = document.documentElement.lang) {
  if (language !== 'es' && language !== 'en') return;
  void fetch('/api/click', {
    method: 'POST',
    body: language + ':' + action,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    keepalive: true,
  }).catch(() => {});
}

function destination(raw: string) {
  const url = new URL(raw, location.origin);
  url.hash = '';
  url.pathname = url.pathname.replace(/\/$/, '');
  return url.href;
}

function findProject(link: HTMLAnchorElement) {
  try {
    const projects: string[][] = JSON.parse(document.body.dataset.projectLinks || '[]');
    const target = destination(link.href);
    return projects.find(([url]) => destination(url) === target);
  } catch {
    return undefined;
  }
}

function measure(event: MouseEvent) {
  if (!event.isTrusted || event.defaultPrevented) return;
  const link =
    event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]');
  if (!link) return;
  const chat = link.hasAttribute('data-chat-link');
  const hero = link.closest('.hero');
  const from = chat ? 'chat' : hero ? 'hero' : link.closest('#contact') ? 'contact' : 'other';
  if (link.protocol === 'mailto:') return send(from + ':email');
  if (['linkedin.com', 'www.linkedin.com'].includes(link.hostname)) return send(from + ':linkedin');
  const project = findProject(link);
  if (project) {
    const source = chat ? 'chat' : link.closest('#projects') ? 'home' : 'detail';
    return send([source, project[1], project[2]].join(':'));
  }
  if (link.origin === location.origin) {
    if (hero && link.hash === '#contact') return send('hero:talk');
    if (hero && link.hash === '#projects') return send('hero:projects');
    const slug = link.pathname.match(/^\/(?:es|en)\/projects\/([a-z0-9-]+)\/?$/)?.[1];
    if (slug && (chat || link.closest('#projects, .entry, [data-next-project]'))) {
      const source = chat
        ? 'chat'
        : link.closest('#projects')
          ? 'home'
          : link.matches('.entry')
            ? 'catalog'
            : 'detail';
      send(source + ':case:' + slug);
    }
    return;
  }
  if (link.hostname === 'github.com') send(from + ':github');
}
// The client router cancels native navigation during bubbling.
document.addEventListener('click', measure, { capture: true });
document.addEventListener('auxclick', (event) => {
  if (event.button === 1) measure(event);
});
document.addEventListener('portfolio:copied', (event) =>
  send('contact:copy', (event as CustomEvent).detail),
);
