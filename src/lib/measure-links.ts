// Fixed categories only. Never send the destination, visitor ID or referring URL.
document.addEventListener('click', (event) => {
  if (!event.isTrusted || event.defaultPrevented) return;
  const link = event.target instanceof Element && event.target.closest('a');
  if (!link) return;
  const kind =
    link.protocol === 'mailto:'
      ? 'email'
      : link.hostname === 'github.com'
        ? 'github'
        : ['linkedin.com', 'www.linkedin.com'].includes(link.hostname)
          ? 'linkedin'
          : link.hostname === 'kadvora.github.io'
            ? 'demo'
            : link.hostname === 'packagist.org'
              ? 'packagist'
              : null;
  if (kind)
    void fetch('/api/click', {
      method: 'POST',
      body: kind,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
    }).catch(() => {});
});
