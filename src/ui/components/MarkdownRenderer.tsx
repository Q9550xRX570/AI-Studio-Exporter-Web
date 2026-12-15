import { h, ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { marked, Token, Tokens } from 'marked';

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  return /^(https?:|mailto:|#)/i.test(href.trim());
}

export function CodeBlock({
  code,
  language,
  copyLabel,
  copiedLabel,
}: {
  code: string;
  language?: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      });
    }
  };

  return (
    <div class="code-wrapper">
      <div class="code-header">
        <span>{language || 'code'}</span>
        <button type="button" class="btn btn-sm btn-ghost" onClick={handleCopy}>
          {copied ? copiedLabel : copyLabel}
        </button>
      </div>
      <pre class="code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInline(tokens: Token[] | undefined, keyPrefix: string): ComponentChildren {
  if (!tokens || tokens.length === 0) return null;

  return tokens.map((tok, i) => {
    const k = `${keyPrefix}-${i}`;
    switch (tok.type) {
      case 'text': {
        const t = tok as Tokens.Text;
        return t.tokens ? renderInline(t.tokens, k) : t.text;
      }
      case 'escape':
        return (tok as Tokens.Escape).text;
      case 'strong':
        return <strong key={k}>{renderInline((tok as Tokens.Strong).tokens, k)}</strong>;
      case 'em':
        return <em key={k}>{renderInline((tok as Tokens.Em).tokens, k)}</em>;
      case 'del':
        return <del key={k}>{renderInline((tok as Tokens.Del).tokens, k)}</del>;
      case 'codespan':
        return <code key={k}>{(tok as Tokens.Codespan).text}</code>;
      case 'br':
        return <br key={k} />;
      case 'link': {
        const link = tok as Tokens.Link;
        if (!isSafeHref(link.href)) {
          return <span key={k}>{link.text}</span>;
        }
        return (
          <a key={k} href={link.href} target="_blank" rel="noopener noreferrer">
            {renderInline(link.tokens, k)}
          </a>
        );
      }
      case 'image': {
        const img = tok as Tokens.Image;
        if (img.href && /^(https?:|data:image\/)/i.test(img.href)) {
          return <img key={k} class="att-image" src={img.href} alt={img.text || 'image'} />;
        }
        return <span key={k}>[Image: {img.text || img.href}]</span>;
      }
      default:
        return 'raw' in tok ? String(tok.raw) : '';
    }
  });
}

function renderBlocks(
  tokens: Token[],
  copyLabel: string,
  copiedLabel: string,
  keyPrefix = 'b'
): ComponentChildren {
  return tokens.map((tok, i) => {
    const k = `${keyPrefix}-${i}`;
    switch (tok.type) {
      case 'space':
        return null;
      case 'heading': {
        const hd = tok as Tokens.Heading;
        const tag = `h${Math.min(6, Math.max(1, hd.depth))}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
        return h(tag, { key: k }, renderInline(hd.tokens, k));
      }
      case 'paragraph':
        return <p key={k}>{renderInline((tok as Tokens.Paragraph).tokens, k)}</p>;
      case 'code': {
        const c = tok as Tokens.Code;
        return (
          <CodeBlock
            key={k}
            code={c.text}
            language={c.lang}
            copyLabel={copyLabel}
            copiedLabel={copiedLabel}
          />
        );
      }
      case 'blockquote':
        return (
          <blockquote key={k}>
            {renderBlocks((tok as Tokens.Blockquote).tokens ?? [], copyLabel, copiedLabel, k)}
          </blockquote>
        );
      case 'list': {
        const list = tok as Tokens.List;
        const ListTag = list.ordered ? 'ol' : 'ul';
        return (
          <ListTag key={k}>
            {list.items.map((item, idx) => (
              <li key={`${k}-li-${idx}`}>
                {renderBlocks(item.tokens ?? [], copyLabel, copiedLabel, `${k}-li-${idx}`)}
              </li>
            ))}
          </ListTag>
        );
      }
      case 'table': {
        const tbl = tok as Tokens.Table;
        return (
          <table key={k}>
            <thead>
              <tr>
                {tbl.header.map((cell, ci) => (
                  <th key={`${k}-th-${ci}`}>{renderInline(cell.tokens, `${k}-th-${ci}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tbl.rows.map((row, ri) => (
                <tr key={`${k}-tr-${ri}`}>
                  {row.map((cell, ci) => (
                    <td key={`${k}-td-${ri}-${ci}`}>
                      {renderInline(cell.tokens, `${k}-td-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        );
      }
      case 'hr':
        return <hr key={k} />;
      case 'text': {
        const t = tok as Tokens.Text;
        return <p key={k}>{t.tokens ? renderInline(t.tokens, k) : t.text}</p>;
      }
      case 'html':
        // Render raw HTML safely as plain text (zero innerHTML, AMO lint clean)
        return <pre key={k} class="code-pre">{(tok as Tokens.HTML).text}</pre>;
      default:
        return <p key={k}>{'raw' in tok ? String(tok.raw) : ''}</p>;
    }
  });
}

/**
 * XSS-safe, zero-innerHTML Markdown renderer powered by marked.lexer() -> Preact VNodes.
 * Passes Mozilla AMO web-ext lint with zero UNSAFE_VAR_ASSIGNMENT warnings.
 */
export function MarkdownRenderer({
  markdown,
  copyLabel,
  copiedLabel,
}: {
  markdown: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  const tokens = marked.lexer(markdown);
  return <div class="md-content">{renderBlocks(tokens, copyLabel, copiedLabel)}</div>;
}
