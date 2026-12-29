# robotics-tutorials

A website for robotics tutorials, built with [Vite](https://vite.dev) and hosted on GitHub Pages.

## Development

Requires Node 22.12 or newer.

```sh
npm install
npm run dev      # local server with hot reload
npm run build    # production build in dist/
npm run preview  # serve the production build
```

## Adding a tutorial

1. Create `my-tutorial.html` in the project root, using `pid-control.html` as a starting point. Every
   HTML file in the root becomes a page.
2. Link to it from `src/partials/header.html` and `index.html`.

Pages can use these, which are filled in at build time (see `plugins/html.js`):

| Syntax | Result |
| --- | --- |
| `<!-- @include header -->` | The contents of `src/partials/header.html` |
| `<!-- @toc -->` | Links to each `<h2 id="...">` on the page |
| `\( ... \)` and `\[ ... \]` | Inline and display LaTeX equations, rendered with KaTeX |

Pages with equations also need `import 'katex/dist/katex.min.css'` in their script.

## Deployment

Pushing to `main` builds and deploys the site with `.github/workflows/deploy.yml`. This needs one
setting, once: under **Settings > Pages**, set **Source** to **GitHub Actions**.
