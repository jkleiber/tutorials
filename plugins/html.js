// Build-time HTML helpers. They also run in the dev server, so pages need no
// client-side code for shared markup or equations.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import katex from 'katex';

const transform = (name, handler) => ({
  name,
  transformIndexHtml: { order: 'pre', handler },
});

/** Replaces `<!-- @include header -->` with the contents of `header.html`. */
export function partials(dir) {
  return {
    ...transform('html-partials', (html) =>
      html.replace(/<!-- @include ([\w-]+) -->/g, (_, name) =>
        readFileSync(resolve(dir, `${name}.html`), 'utf8').trim(),
      ),
    ),
    configureServer(server) {
      server.watcher.add(dir);
      server.watcher.on('change', (file) => {
        if (file.startsWith(dir)) server.ws.send({ type: 'full-reload' });
      });
    },
  };
}

/** Replaces `<!-- @toc -->` with links to every `<h2 id="...">` on the page. */
export function tableOfContents() {
  return transform('html-toc', (html) =>
    html.replace('<!-- @toc -->', () => {
      const headings = [...html.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)];
      const items = headings.map(([, id, text]) => `<li><a href="#${id}">${text.trim()}</a></li>`);
      return `<ol>${items.join('')}</ol>`;
    }),
  );
}

const ENTITIES = { '&lt;': '<', '&gt;': '>', '&amp;': '&' };

/** Renders `\( inline \)` and `\[ display \]` LaTeX to HTML with KaTeX. */
export function math() {
  const render = (tex, displayMode) =>
    katex.renderToString(tex.replace(/&(lt|gt|amp);/g, (entity) => ENTITIES[entity]).trim(), {
      displayMode,
      throwOnError: true,
    });

  return transform('html-math', (html) =>
    html
      .replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => render(tex, true))
      .replace(/\\\(([\s\S]+?)\\\)/g, (_, tex) => render(tex, false)),
  );
}

/**
 * Adds a Content Security Policy that only allows the site's own files, so a
 * page can't load or run third-party code. GitHub Pages can't set headers, hence
 * the meta tag. Build only: the dev server relies on inline scripts.
 */
export function contentSecurityPolicy() {
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'", // KaTeX and ApexCharts set inline styles
    "img-src 'self' data:",
    "font-src 'self' data:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

  return {
    name: 'html-csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
        injectTo: 'head-prepend',
      },
    ],
  };
}
