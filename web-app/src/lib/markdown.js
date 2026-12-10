/**
 * Lightweight, XSS-safe Markdown-to-HTML renderer for task instructions.
 * All raw text is HTML-escaped before Markdown tags are emitted.
 */

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeHttpUrl(url) {
  return /^https?:\/\/[^\s<>"']+$/i.test(String(url || "").trim());
}

function renderInline(raw) {
  const escaped = escapeHtml(raw);
  const codeSpans = [];
  let text = escaped.replace(/`([^`]+)`/g, (_, code) => {
    const idx = codeSpans.push(`<code>${code}</code>`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });

  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
    const decodedUrl = url.replace(/&amp;/g, "&");
    if (!isSafeHttpUrl(decodedUrl)) {
      return label;
    }
    return `<a href="${escapeHtml(decodedUrl)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
  text = text.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  text = text.replace(/(^|[\s(>])_([^_\n]+)_(?=$|[\s).,;:<])/g, "$1<em>$2</em>");

  return text.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)] ?? "");
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

export function renderMarkdown(source) {
  const normalized = String(source ?? "").replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "";

  const codeBlocks = [];
  const withPlaceholders = normalized.replace(
    /^```([A-Za-z0-9_-]*)\n([\s\S]*?)^```\s*$/gm,
    (_, lang, body) => {
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      const idx =
        codeBlocks.push(`<pre><code${cls}>${escapeHtml(body.replace(/\n$/, ""))}</code></pre>`) - 1;
      return `\u0000BLOCK${idx}\u0000`;
    }
  );

  const lines = withPlaceholders.split("\n");
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const blockMatch = trimmed.match(/^\u0000BLOCK(\d+)\u0000$/);
    if (blockMatch) {
      out.push(codeBlocks[Number(blockMatch[1])] ?? "");
      i += 1;
      continue;
    }

    if (/^(?:---|\*\*\*|___)$/.test(trimmed)) {
      out.push("<hr>");
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      out.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (
      i + 1 < lines.length &&
      line.includes("|") &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const headHtml = headers.map((h) => `<th>${renderInline(h)}</th>`).join("");
      const bodyHtml = rows
        .map((row) => {
          const cells = headers.map((_, col) => `<td>${renderInline(row[col] ?? "")}</td>`).join("");
          return `<tr>${cells}</tr>`;
        })
        .join("");
      out.push(
        `<div class="md-table-wrap"><table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`
      );
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote><p>${quoteLines.map(renderInline).join("<br>")}</p></blockquote>`);
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^[-*]\s+/, ""))}</li>`);
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i += 1;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    const paraLines = [];
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        /^\u0000BLOCK\d+\u0000$/.test(next) ||
        /^(#{1,4})\s+/.test(next) ||
        /^(?:---|\*\*\*|___)$/.test(next) ||
        next.startsWith(">") ||
        /^[-*]\s+/.test(next) ||
        /^\d+\.\s+/.test(next) ||
        (i + 1 < lines.length && lines[i].includes("|") && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(renderInline(lines[i].trim()));
      i += 1;
    }
    if (paraLines.length > 0) {
      out.push(`<p>${paraLines.join("<br>")}</p>`);
    }
  }

  return out.join("\n");
}
