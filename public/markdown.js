/**
 * Zero-dependency, streaming-friendly Markdown + Code Highlighter renderer.
 * Safely escapes HTML first and handles unclosed fenced code blocks during SSE streaming.
 */
(function (global) {
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeUrl(url) {
    const trimmed = String(url || "").trim();
    if (/^(https?:|mailto:)/i.test(trimmed)) {
      return trimmed.replace(/"/g, "%22");
    }
    return "#";
  }

  const KEYWORDS = new Set([
    "const", "let", "var", "function", "return", "if", "else", "for", "while", "do",
    "switch", "case", "break", "continue", "default", "import", "from", "export",
    "async", "await", "try", "catch", "finally", "throw", "new", "class", "extends",
    "super", "this", "true", "false", "null", "undefined", "typeof", "instanceof",
    "def", "elif", "lambda", "with", "as", "pass", "raise", "yield", "in", "is",
    "not", "and", "or", "None", "True", "False", "SELECT", "FROM", "WHERE", "INSERT",
    "UPDATE", "DELETE", "JOIN", "CREATE", "TABLE", "VALUES", "INTO", "ORDER", "BY",
    "GROUP", "LIMIT", "type", "interface", "enum", "public", "private", "static", "void"
  ]);

  function highlightCode(rawCode, lang) {
    const lower = (lang || "").toLowerCase();
    // Single-pass tokenizer avoids HTML attribute corruption
    const tokenRegex =
      /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g;

    let out = "";
    let lastIdx = 0;
    let match;

    while ((match = tokenRegex.exec(rawCode)) !== null) {
      if (match.index > lastIdx) {
        out += escapeHtml(rawCode.slice(lastIdx, match.index));
      }
      const tok = match[0];
      const escaped = escapeHtml(tok);

      if (
        tok.startsWith("//") ||
        tok.startsWith("/*") ||
        tok.startsWith("<!--") ||
        (tok.startsWith("#") &&
          !["css", "scss", "html"].includes(lower))
      ) {
        out += `<span class="tok-comment">${escaped}</span>`;
      } else if (
        tok.startsWith('"') ||
        tok.startsWith("'") ||
        tok.startsWith("`")
      ) {
        out += `<span class="tok-string">${escaped}</span>`;
      } else if (/^\d/.test(tok)) {
        out += `<span class="tok-number">${escaped}</span>`;
      } else if (KEYWORDS.has(tok)) {
        out += `<span class="tok-keyword">${escaped}</span>`;
      } else {
        // Check if followed by '(' -> function call
        const nextChar = rawCode[tokenRegex.lastIndex];
        if (nextChar === "(") {
          out += `<span class="tok-func">${escaped}</span>`;
        } else {
          out += escaped;
        }
      }
      lastIdx = tokenRegex.lastIndex;
    }

    if (lastIdx < rawCode.length) {
      out += escapeHtml(rawCode.slice(lastIdx));
    }
    return out;
  }

  function renderInline(text) {
    // Protect inline code spans first
    const codeSpans = [];
    let processed = text.replace(/`([^`\n]+)`/g, (_, code) => {
      const idx = codeSpans.length;
      codeSpans.push(`<code>${escapeHtml(code)}</code>`);
      return `\u0000CODE${idx}\u0000`;
    });

    processed = escapeHtml(processed);

    // Markdown links [text](url)
    processed = processed.replace(
      /\[([^\]]+)\]\(([^)\s]+)\)/g,
      (_, label, url) =>
        `<a href="${sanitizeUrl(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`
    );

    // Bold **text** or __text__
    processed = processed.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    processed = processed.replace(/__([^_]+)__/g, "<strong>$1</strong>");

    // Strikethrough ~~text~~
    processed = processed.replace(/~~([^~]+)~~/g, "<del>$1</del>");

    // Italic *text* or _text_
    processed = processed.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    processed = processed.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, "$1<em>$2</em>");

    // Restore inline code spans
    processed = processed.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeSpans[Number(i)]);
    return processed;
  }

  function renderCodeBlock(code, lang, id) {
    const cleanLang = (lang || "text").trim().toLowerCase();
    const displayLang = cleanLang || "code";
    const canPreview = cleanLang === "html" || cleanLang === "htm" || cleanLang === "svg";
    const highlighted = highlightCode(code, cleanLang);

    return `
      <div class="code-block" data-code-id="${id}">
        <div class="code-header">
          <span class="code-lang">${escapeHtml(displayLang)}</span>
          <div class="code-actions">
            ${
              canPreview
                ? `<button type="button" class="code-btn preview-code-btn" data-code-id="${id}" title="Preview in Canvas">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
                    <span>Preview</span>
                  </button>`
                : ""
            }
            <button type="button" class="code-btn copy-code-btn" data-code-id="${id}" title="Copy code">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
              <span>Copy</span>
            </button>
          </div>
        </div>
        <pre><code>${highlighted}</code></pre>
      </div>
    `;
  }

  function renderBlocks(markdownText, codeStore) {
    const lines = markdownText.split(/\r?\n/);
    const html = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Blank line
      if (!line.trim()) {
        i++;
        continue;
      }

      // Fenced code block (``` or ~~~) — also gracefully handles unclosed block while streaming
      const fenceMatch = line.match(/^\s*(```|~~~)\s*([A-Za-z0-9_+-]*)\s*$/);
      if (fenceMatch) {
        const fence = fenceMatch[1];
        const lang = fenceMatch[2] || "";
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].match(new RegExp(`^\\s*${fence}\\s*$`))) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++; // skip closing fence
        const codeId = `cb_${codeStore.length}`;
        const rawCode = codeLines.join("\n");
        codeStore.push({ id: codeId, code: rawCode, lang: lang.toLowerCase() });
        html.push(renderCodeBlock(rawCode, lang, codeId));
        continue;
      }

      // Horizontal rule
      if (/^\s*(?:---+|===+|\*\*\*+)\s*$/.test(line)) {
        html.push("<hr />");
        i++;
        continue;
      }

      // Headings
      const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        html.push(`<h${level}>${renderInline(headingMatch[2].trim())}</h${level}>`);
        i++;
        continue;
      }

      // Table detection: header row + separator row
      if (
        line.includes("|") &&
        i + 1 < lines.length &&
        /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(lines[i + 1])
      ) {
        const parseRow = (rowLine) => {
          let trimmed = rowLine.trim();
          if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
          if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
          return trimmed.split("|").map((c) => c.trim());
        };
        const headers = parseRow(lines[i]);
        i += 2; // skip header + separator
        const rows = [];
        while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
          rows.push(parseRow(lines[i]));
          i++;
        }
        let tableHtml = '<div class="table-wrap"><table><thead><tr>';
        for (const h of headers) {
          tableHtml += `<th>${renderInline(h)}</th>`;
        }
        tableHtml += "</tr></thead><tbody>";
        for (const r of rows) {
          tableHtml += "<tr>";
          for (let c = 0; c < headers.length; c++) {
            tableHtml += `<td>${renderInline(r[c] || "")}</td>`;
          }
          tableHtml += "</tr>";
        }
        tableHtml += "</tbody></table></div>";
        html.push(tableHtml);
        continue;
      }

      // Blockquote
      if (/^\s*>\s?/.test(line)) {
        const quoteLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
          i++;
        }
        html.push(`<blockquote>${renderBlocks(quoteLines.join("\n"), codeStore)}</blockquote>`);
        continue;
      }

      // Unordered / Ordered lists
      const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
      const olMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
      if (ulMatch || olMatch) {
        const isOrdered = Boolean(olMatch);
        const tag = isOrdered ? "ol" : "ul";
        const items = [];
        while (i < lines.length) {
          const cur = lines[i];
          const m = isOrdered
            ? cur.match(/^\s*\d+\.\s+(.*)$/)
            : cur.match(/^\s*[-*+]\s+(.*)$/);
          if (!m) break;
          let itemContent = m[1];
          // Task list checkbox
          const task = itemContent.match(/^\[([ xX])\]\s+(.*)$/);
          if (task) {
            const checked = task[1].toLowerCase() === "x" ? "checked" : "";
            items.push(
              `<li class="task-item"><input type="checkbox" disabled ${checked} /><span>${renderInline(
                task[2]
              )}</span></li>`
            );
          } else {
            items.push(`<li>${renderInline(itemContent)}</li>`);
          }
          i++;
        }
        html.push(`<${tag}>${items.join("")}</${tag}>`);
        continue;
      }

      // Paragraph: collect contiguous normal lines
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !/^\s*(```|~~~)/.test(lines[i]) &&
        !/^(#{1,6})\s+/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i]) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i]) &&
        !/^\s*(?:---+|===+|\*\*\*+)\s*$/.test(lines[i])
      ) {
        paraLines.push(lines[i]);
        i++;
      }
      if (paraLines.length) {
        html.push(`<p>${renderInline(paraLines.join("<br />"))}</p>`);
      }
    }

    return html.join("\n");
  }

  function renderMarkdown(text) {
    const codeStore = [];
    const html = renderBlocks(text || "", codeStore);
    return { html, codeStore };
  }

  global.NovaMarkdown = {
    renderMarkdown,
    escapeHtml,
  };
})(window);
