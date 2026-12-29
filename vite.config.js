import { globSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import {
  contentSecurityPolicy,
  math,
  partials,
  tableOfContents,
  tutorialLinks,
} from './plugins/html.js';

const root = import.meta.dirname;

export default defineConfig({
  // Relative asset URLs, so the build works from any path or domain:
  // <user>.github.io/tutorials/, a custom domain, or a subfolder.
  base: './',
  // Every HTML file is a real page; unknown URLs should 404 in dev too.
  appType: 'mpa',
  plugins: [
    partials(resolve(root, 'src/partials')),
    tableOfContents(),
    tutorialLinks(root),
    math(),
    contentSecurityPolicy(),
  ],
  build: {
    chunkSizeWarningLimit: 700, // ApexCharts
    rolldownOptions: {
      // Each HTML file in the project root becomes a page.
      input: globSync('*.html', { cwd: root }).map((file) => resolve(root, file)),
    },
  },
});
