import { isAllowedHref } from './contract';

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'strong'; value: string }
  | { type: 'code'; value: string }
  | { type: 'link'; label: string; href: string; external: boolean };

export type MarkdownBlock =
  { type: 'paragraph'; tokens: InlineToken[] } | { type: 'list'; items: InlineToken[][] };

const IMAGE_MARKDOWN_REGEX = /!\[[^\]]*\]\([^)]*\)/g;
const INLINE_TOKEN_REGEX = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;

export function stripDangerousMarkdown(raw: string): string {
  // Block Markdown images completely (prevents tracking pixel / data exfiltration)
  return raw.replace(IMAGE_MARKDOWN_REGEX, '').trim();
}

export function parseInlineTokens(line: string, contactEmail?: string): InlineToken[] {
  const sanitized = stripDangerousMarkdown(line);
  if (!sanitized) return [];

  const tokens: InlineToken[] = [];
  let cursor = 0;

  for (const match of sanitized.matchAll(INLINE_TOKEN_REGEX)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      tokens.push({ type: 'text', value: sanitized.slice(cursor, index) });
    }

    const rawToken = match[0];
    if (rawToken.startsWith('**') && rawToken.endsWith('**')) {
      tokens.push({ type: 'strong', value: rawToken.slice(2, -2) });
    } else if (rawToken.startsWith('`') && rawToken.endsWith('`')) {
      tokens.push({ type: 'code', value: rawToken.slice(1, -1) });
    } else if (rawToken.startsWith('[')) {
      const linkMatch = rawToken.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const label = linkMatch[1].trim();
        const href = linkMatch[2].trim();
        if (isAllowedHref(href, contactEmail)) {
          tokens.push({
            type: 'link',
            label,
            href,
            external: href.startsWith('https://'),
          });
        } else {
          // Disallowed domains degrade to plain text without clickable href
          tokens.push({ type: 'text', value: label });
        }
      }
    }

    cursor = index + rawToken.length;
  }

  if (cursor < sanitized.length) {
    tokens.push({ type: 'text', value: sanitized.slice(cursor) });
  }

  return tokens;
}

export function parseSafeMarkdown(input: string, contactEmail?: string): MarkdownBlock[] {
  const cleaned = stripDangerousMarkdown(input);
  if (!cleaned) return [];

  const lines = cleaned.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let currentList: InlineToken[][] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length > 0) {
      const joined = paragraphLines.join(' ').trim();
      const tokens = parseInlineTokens(joined, contactEmail);
      if (tokens.length > 0) {
        blocks.push({ type: 'paragraph', tokens });
      }
      paragraphLines = [];
    }
  };

  const flushList = () => {
    if (currentList.length > 0) {
      blocks.push({ type: 'list', items: currentList });
      currentList = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }

    const bulletMatch = line.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      const tokens = parseInlineTokens(bulletMatch[1], contactEmail);
      if (tokens.length > 0) {
        currentList.push(tokens);
      }
      continue;
    }

    flushList();
    paragraphLines.push(line);
  }

  flushParagraph();
  flushList();

  return blocks;
}
