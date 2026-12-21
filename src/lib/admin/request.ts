/** A streamed request may have no Content-Length after crossing the Worker. */
export async function boundedText(request: Request, limit: number) {
  if (!request.body || Number(request.headers.get('content-length')) > limit) return;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      limit -= value.byteLength;
      if (limit < 0) {
        await reader.cancel();
        return;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return;
  }
}
export function clientOrigin(request: Request, host?: string) {
  return host && !host.includes(':') && host !== 'localhost' && host !== '127.0.0.1'
    ? 'https://' + host
    : new URL(request.url).origin;
}
