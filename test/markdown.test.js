import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, renderInline } from '../public/js/markdown.js';

test('Markdown: Überschriften, Listen, Schritte, Hinweise, Code', () => {
  const html = renderMarkdown([
    '# Aufbau', 'Erst **Strom**, dann *Pult*.', '', '1. Einschalten', '2. Szene `Aula` laden', '',
    '- XLR prüfen', '- Batterien', '', '> Achtung: Phantomspeisung!', '', '```', 'a < b', '```',
  ].join('\n'));
  assert.match(html, /<h2>Aufbau<\/h2>/);
  assert.match(html, /<p>Erst <strong>Strom<\/strong>, dann <em>Pult<\/em>\.<\/p>/);
  assert.match(html, /<ol>\n<li>Einschalten<\/li>\n<li>Szene <code>Aula<\/code> laden<\/li>\n<\/ol>/);
  assert.match(html, /<ul>\n<li>XLR prüfen<\/li>\n<li>Batterien<\/li>\n<\/ul>/);
  assert.match(html, /<blockquote>Achtung: Phantomspeisung!<\/blockquote>/);
  assert.match(html, /<pre><code>a &lt; b<\/code><\/pre>/);
});

test('Markdown: kein HTML, nur sichere Links', () => {
  const html = renderMarkdown('<script>alert(1)</script> <img src=x onerror=alert(1)>');
  assert.ok(!html.includes('<script'));
  assert.ok(!html.includes('<img'));
  assert.equal(renderInline('[klick](javascript:alert(1))'), 'klick (javascript:alert(1))');
  assert.equal(
    renderInline('Handbuch: https://example.com/x32?a=1&b=2.'),
    'Handbuch: <a href="https://example.com/x32?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">https://example.com/x32?a=1&amp;b=2</a>.',
  );
  assert.equal(
    renderInline('[Thomann](https://www.thomann.de/"onmouseover=x)'),
    '<a href="https://www.thomann.de/&quot;onmouseover=x" target="_blank" rel="noopener noreferrer">Thomann</a>',
  );
  assert.equal(renderInline('a * b * c und 2*3'), 'a * b * c und 2*3', 'Einzelne Sternchen bleiben stehen');
  assert.equal(renderInline('nicht `zu'), 'nicht `zu');
  assert.equal(renderInline('Siehe [Lager](#/lager).'), 'Siehe <a href="#/lager">Lager</a>.', 'Links in die App');
  assert.equal(renderInline('[x](#/a"b)'), 'x (#/a&quot;b)');
});
