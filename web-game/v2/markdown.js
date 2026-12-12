/**
 * Lightweight, XSS-safe Markdown-to-HTML renderer for task instructions.
 * All raw text is HTML-escaped before Markdown tags are emitted.
 * Highlights AWS resource names / exact identifiers with a distinct chip style
 * and attaches accessible one-click Copy buttons to copyable tokens and code blocks.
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
  return /^https?:\/\/[^\s<>"'\u0000-\u001f\u007f]+$/i.test(String(url || "").trim());
}

const COPY_ICON_SVG =
  '<svg class="md-copy-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<rect x="5" y="5" width="9" height="9" rx="1.5"></rect>' +
  '<path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"></path>' +
  "</svg>";

const CHECK_ICON_SVG =
  '<svg class="md-copy-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<path d="M3 8.5l3.2 3.2L13 4.8"></path>' +
  "</svg>";

export function classifyInlineCode(raw) {
  const value = String(raw ?? "").trim();
  if (!value || value.length < 4 || /\s/.test(value)) {
    return { copyable: false, isResource: false };
  }
  const isResource =
    /^aws[-_]/i.test(value) ||
    /^arn:aws:/i.test(value) ||
    /^[a-z0-9]+:[A-Za-z0-9*]+$/.test(value) ||
    /^[A-Z][A-Z0-9_]{2,}$/.test(value) ||
    /^[a-z0-9][a-z0-9._/-]*[-_.][a-z0-9._/-]+$/i.test(value);
  return { copyable: true, isResource };
}

function buildCopyButton(rawText, labelText, extraClass = "") {
  const escapedText = escapeHtml(rawText);
  const shortLabel = rawText.length > 42 ? `${rawText.slice(0, 39)}...` : rawText;
  const aria = escapeHtml(labelText || `Copy ${shortLabel}`);
  const cls = extraClass ? `md-copy-btn ${extraClass}` : "md-copy-btn";
  return (
    `<button type="button" class="${cls}" data-copy-text="${escapedText}" aria-label="${aria}" title="Copy to clipboard">` +
    `${COPY_ICON_SVG}<span class="md-copy-label">Copy</span>` +
    `</button><span class="md-copy-tip" role="status"></span>`
  );
}

function renderInline(raw) {
  const codeSpans = [];
  const rawWithPlaceholders = String(raw ?? "").replace(/`([^`]+)`/g, (_, rawCode) => {
    const escapedCode = escapeHtml(rawCode);
    const { copyable, isResource } = classifyInlineCode(rawCode);
    let html;
    if (copyable) {
      const chipCls = isResource ? "md-code-chip is-resource" : "md-code-chip";
      html =
        `<span class="${chipCls}">` +
        `<code>${escapedCode}</code>` +
        `${buildCopyButton(rawCode, `Copy ${rawCode}`)}` +
        `</span>`;
    } else {
      html = `<code>${escapedCode}</code>`;
    }
    const idx = codeSpans.push(html) - 1;
    return `\u0000CODE${idx}\u0000`;
  });

  let text = escapeHtml(rawWithPlaceholders);
  const links = [];

  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
    const decodedUrl = url.replace(/&amp;/g, "&");
    if (!isSafeHttpUrl(decodedUrl)) {
      return label;
    }
    const idx =
      links.push(
        `<a href="${escapeHtml(decodedUrl)}" target="_blank" rel="noopener noreferrer">${label}</a>`
      ) - 1;
    return `\u0000LINK${idx}\u0000`;
  });

  text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
  text = text.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  text = text.replace(/(^|[\s(>])_([^_\n]+)_(?=$|[\s).,;:<])/g, "$1<em>$2</em>");

  text = text.replace(/\u0000LINK(\d+)\u0000/g, (_, idx) => links[Number(idx)] ?? "");
  return text.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)] ?? "");
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map(cell => cell.trim());
}

function isTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every(cell => /^:?-{3,}:?$/.test(cell));
}

export function renderMarkdown(source) {
  const normalized = String(source ?? "").replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "";

  const codeBlocks = [];
  const withPlaceholders = normalized.replace(
    /^```([A-Za-z0-9_-]*)\n([\s\S]*?)^```\s*$/gm,
    (_, lang, body) => {
      const cleanBody = body.replace(/\n$/, "");
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      const langBadge = lang ? `<span class="md-pre-lang">${escapeHtml(lang)}</span>` : '<span class="md-pre-lang">code</span>';
      const idx =
        codeBlocks.push(
          `<div class="md-pre-wrap">` +
            `<div class="md-pre-bar">${langBadge}${buildCopyButton(cleanBody, `Copy ${lang || "code"} snippet`, "md-copy-block")}</div>` +
            `<pre><code${cls}>${escapeHtml(cleanBody)}</code></pre>` +
            `</div>`
        ) - 1;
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
      const headHtml = headers.map(h => `<th>${renderInline(h)}</th>`).join("");
      const bodyHtml = rows
        .map(row => {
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

function legacyCopyText(text, triggerEl) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0;";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    ta.remove();
    triggerEl?.focus?.({ preventScroll: true });
  }
  return ok;
}

export async function copyTextToClipboard(text, triggerEl = null) {
  if (!text) return false;
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea fallback when clipboard permission is blocked
    }
  }
  if (typeof document !== "undefined" && document.body) {
    return legacyCopyText(text, triggerEl);
  }
  return false;
}

export function handleMarkdownCopyClick(event) {
  const btn = event?.target?.closest?.(".md-copy-btn");
  if (!btn) return false;
  const text = btn.dataset?.copyText;
  if (!text) return false;
  event.preventDefault?.();
  event.stopPropagation?.();

  const tip = btn.nextElementSibling?.classList?.contains("md-copy-tip") ? btn.nextElementSibling : null;
  const label = btn.querySelector?.(".md-copy-label");
  const prevTimer = Number(btn.dataset.copyTimer || 0);
  if (prevTimer) clearTimeout(prevTimer);

  copyTextToClipboard(text, btn).then(ok => {
    const msg = ok ? "Copied" : "Copy failed";
    btn.classList?.toggle?.("is-copied", ok);
    btn.classList?.toggle?.("is-copy-error", !ok);
    if (ok) {
      btn.innerHTML = `${CHECK_ICON_SVG}<span class="md-copy-label">Copied</span>`;
    } else if (label) {
      label.textContent = "Failed";
    }
    if (tip) {
      const toggle = btn.dataset.copyToggle === "1" ? "" : "\u00A0";
      btn.dataset.copyToggle = toggle ? "1" : "0";
      tip.textContent = `${msg}${toggle}`;
      tip.classList?.add?.("is-visible");
    }
    const timer = setTimeout(() => {
      btn.classList?.remove?.("is-copied", "is-copy-error");
      btn.innerHTML = `${COPY_ICON_SVG}<span class="md-copy-label">Copy</span>`;
      if (tip) {
        tip.classList?.remove?.("is-visible");
        tip.textContent = "";
      }
      delete btn.dataset.copyTimer;
    }, 1800);
    btn.dataset.copyTimer = String(timer);
  });
  return true;
}
