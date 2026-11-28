// Sehr kleiner, sicherer Markdown-Leser für die Anleitungen im Bereich „Wissen“.
//
// Unterstützt: # Überschriften, - Listen, 1. nummerierte Schritte, > Hinweise,
// ``` Code-Blöcke, `Code`, **fett**, *kursiv*, [Text](https://…), Links in die
// App selbst wie [Inventar](#/inventar) und Links,
// die einfach so im Text stehen. Alles andere wird als normaler Text gezeigt.
// Es wird zuerst alles maskiert, deshalb kann im Text kein HTML/Skript landen.

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SAFE_URL = /^(https?:\/\/|mailto:)/i;
const APP_URL = /^#\/[\w\-/]*$/; // Seite innerhalb der App, z. B. #/lager

function link(url, label) {
  if (APP_URL.test(url)) return `<a href="${esc(url)}">${esc(label ?? url)}</a>`;
  // Satzzeichen am Ende gehören meistens nicht zum Link („siehe https://x.de.“).
  const trail = /[.,;:!?)]+$/.exec(url)?.[0] ?? '';
  const clean = trail ? url.slice(0, -trail.length) : url;
  if (!SAFE_URL.test(clean)) return esc(label ?? url);
  return `<a href="${esc(clean)}" target="_blank" rel="noopener noreferrer">${esc(label ?? clean)}</a>${label ? '' : esc(trail)}`;
}

/** Eine Zeile: Code, Links, fett, kursiv. */
export function renderInline(text) {
  const parts = String(text).split('`');
  return parts.map((part, n) => {
    // Ungerade Teile stehen zwischen Backticks (nur wenn der Backtick auch wieder zugeht).
    if (n % 2 === 1 && n < parts.length - 1) return `<code>${esc(part)}</code>`;
    const raw = n % 2 === 1 ? `\`${part}` : part;
    const slots = [];
    const keep = (html) => `\u0000${slots.push(html) - 1}\u0000`;
    let s = raw
      .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_, label, url) => keep(SAFE_URL.test(url) || APP_URL.test(url) ? link(url, label) : esc(`${label} (${url})`)))
      .replace(/\b(?:https?:\/\/|mailto:)[^\s<>"]+/gi, (url) => keep(link(url)));
    s = esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*(?!\s)([^*]+?)\*(?!\w)/g, '$1<em>$2</em>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => slots[Number(i)]);
  }).join('');
}

/** Ganzer Text -> HTML. */
export function renderMarkdown(source) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [];
  let quote = [];
  let list = null;
  let code = null;
  const flush = () => {
    if (para.length) { out.push(`<p>${para.map(renderInline).join('<br>')}</p>`); para = []; }
    if (quote.length) { out.push(`<blockquote>${quote.map(renderInline).join('<br>')}</blockquote>`); quote = []; }
    if (list) { out.push(`</${list}>`); list = null; }
  };
  for (const line of lines) {
    if (code) {
      if (/^\s*```/.test(line)) { out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); code = null; } else code.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) { flush(); code = []; continue; }
    if (!line.trim()) { flush(); continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }
    const heading = /^\s*(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      const level = heading[1].length + 1; // # -> h2, ## -> h3, ### -> h4 (h1 ist der Titel)
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = /^\s*[-*•]\s+(.+)$/.exec(line);
    const step = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || step) {
      const type = bullet ? 'ul' : 'ol';
      if (list !== type || para.length || quote.length) { flush(); out.push(`<${type}>`); list = type; }
      out.push(`<li>${renderInline((bullet ?? step)[1])}</li>`);
      continue;
    }
    const q = /^\s*>\s?(.*)$/.exec(line);
    if (q) {
      if (para.length || list) flush();
      quote.push(q[1]);
      continue;
    }
    if (list || quote.length) flush();
    para.push(line);
  }
  if (code) out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
  flush();
  return out.join('\n');
}
