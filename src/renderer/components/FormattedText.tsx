import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  // Matches: `code`, **bold**, *italic*, __bold__
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|__[^_]+__)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${match.index}-${token.length}`;
    if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(<code key={key} className="inline-code">{token.slice(1, -1)}</code>);
    } else if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      parts.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else {
      parts.push(token);
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length ? parts : [text];
}

export function FormattedText({ content }: { content: string }) {
  if (!content) return null;

  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // 1. Code Block: ```lang ... ```
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      elements.push(
        <div key={`code-${blockKey++}`} className="md-code-block">
          {lang && <div className="md-code-lang">{lang}</div>}
          <pre className="md-pre"><code>{codeLines.join('\n')}</code></pre>
        </div>
      );
      continue;
    }

    // 2. Markdown Table: starts with | and contains |
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && i + 1 < lines.length && lines[i + 1].includes('|') && lines[i + 1].includes('-')) {
      const tableRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const rowText = lines[i].trim();
        // check if separator row (|---|---|)
        if (!/^[|\s:-]+$/.test(rowText)) {
          const cols = rowText.split('|').slice(1, -1).map(c => c.trim());
          tableRows.push(cols);
        }
        i++;
      }
      if (tableRows.length > 0) {
        const [header, ...body] = tableRows;
        elements.push(
          <div key={`table-${blockKey++}`} className="md-table-wrapper">
            <table className="md-table">
              <thead>
                <tr>
                  {header.map((th, thIdx) => (
                    <th key={thIdx}>{renderInline(th)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx}>{renderInline(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      continue;
    }

    // 3. Blockquote: > ...
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s*/, ''));
        i++;
      }
      elements.push(
        <blockquote key={`quote-${blockKey++}`} className="md-quote">
          {quoteLines.map((ql, qIdx) => (
            <div key={qIdx}>{renderInline(ql)}</div>
          ))}
        </blockquote>
      );
      continue;
    }

    // 4. Headers: #, ##, ###
    if (/^#{1,4}\s+/.test(trimmed)) {
      const level = trimmed.match(/^(#{1,4})\s+/)?.[1].length || 1;
      const text = trimmed.replace(/^#{1,4}\s+/, '');
      const Comp = level === 1 ? 'h2' : level === 2 ? 'h3' : 'h4';
      elements.push(
        <Comp key={`h-${blockKey++}`} className={`md-heading md-h${level}`}>
          {renderInline(text)}
        </Comp>
      );
      i++;
      continue;
    }

    // 5. Unordered List Items: •, -, *
    if (/^[•*-]\s+/.test(trimmed)) {
      const listItems: string[] = [];
      while (i < lines.length && /^[•*-]\s+/.test(lines[i].trim())) {
        listItems.push(lines[i].trim().replace(/^[•*-]\s+/, ''));
        i++;
      }
      elements.push(
        <ul key={`ul-${blockKey++}`} className="md-ul">
          {listItems.map((li, lIdx) => (
            <li key={lIdx}>{renderInline(li)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // 6. Ordered List Items: 1. , 2. 
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const listItems: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        listItems.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i++;
      }
      elements.push(
        <ol key={`ol-${blockKey++}`} className="md-ol">
          {listItems.map((li, lIdx) => (
            <li key={lIdx}>{renderInline(li)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // 7. Empty line
    if (!trimmed) {
      i++;
      continue;
    }

    // 8. Normal paragraph line
    elements.push(
      <p key={`p-${blockKey++}`} className="md-p">
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return <div className="md-rendered">{elements}</div>;
}
