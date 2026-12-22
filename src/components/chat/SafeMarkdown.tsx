import { ArrowUpRight } from 'lucide-react';
import { Fragment } from 'react';
import { parseSafeMarkdown, type InlineToken } from '@/lib/chat/safe-markdown';

interface SafeMarkdownProps {
  content: string;
  contactEmail: string;
  externalHint: string;
}

function renderTokens(tokens: InlineToken[], keyPrefix: string, externalHint: string) {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case 'text':
        return <Fragment key={key}>{token.value}</Fragment>;
      case 'strong':
        return (
          <strong key={key} className="font-semibold text-[var(--fg)]">
            {token.value}
          </strong>
        );
      case 'code':
        return (
          <code
            key={key}
            className="rounded border border-[var(--border)] bg-[var(--elevated)] px-1.5 py-0.5 font-mono text-[0.85em] text-[var(--fg)]"
          >
            {token.value}
          </code>
        );
      case 'link':
        return (
          <a
            key={key}
            data-chat-link=""
            href={token.href}
            target={token.external ? '_blank' : undefined}
            rel={token.external ? 'noopener noreferrer' : undefined}
            className="font-medium text-[var(--accent-text)] underline decoration-[var(--accent-text)]/50 hover:decoration-[var(--accent-text)]"
          >
            {token.label}
            {token.external && (
              <>
                <ArrowUpRight size={14} className="ml-0.5 inline" aria-hidden="true" />
                <span className="sr-only"> {externalHint}</span>
              </>
            )}
          </a>
        );
    }
  });
}

export default function SafeMarkdown({ content, externalHint, contactEmail }: SafeMarkdownProps) {
  const blocks = parseSafeMarkdown(content, contactEmail);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2.5 text-sm leading-relaxed">
      {blocks.map((block, blockIndex) => {
        if (block.type === 'paragraph') {
          return (
            <p key={`p-${blockIndex}`} className="break-words">
              {renderTokens(block.tokens, `p-${blockIndex}`, externalHint)}
            </p>
          );
        }

        return (
          <ul
            key={`ul-${blockIndex}`}
            className="list-disc space-y-1.5 pl-4 marker:text-[var(--accent)]"
          >
            {block.items.map((itemTokens, itemIndex) => (
              <li key={`li-${blockIndex}-${itemIndex}`} className="break-words">
                {renderTokens(itemTokens, `li-${blockIndex}-${itemIndex}`, externalHint)}
              </li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}
