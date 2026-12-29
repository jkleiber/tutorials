# tutorials

A website for robotics tutorials, built with [Vite](https://vite.dev) and hosted on GitHub Pages.

## Development

Requires Node 22.12 or newer.

```sh
npm install
npm run dev      # local server with hot reload
npm run build    # production build in dist/
npm run preview  # serve the production build
npm test         # test the algorithms behind the demos
```

## Adding a tutorial

See [Writing a tutorial](docs/writing-tutorials.md).

## Deployment

Pushing to `main` builds and deploys the site with `.github/workflows/deploy.yml`. This needs one
setting, once: under **Settings > Pages**, set **Source** to **GitHub Actions**.
