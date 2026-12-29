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

### On your own server

A server can keep its own copy up to date. It checks `main` every two minutes, and when there is a
new commit it runs the tests, builds the site and copies it to the folder the web server serves. If
a test or the build fails, the live site stays as it was.

The server needs Linux with systemd, git, rsync and Node 22.12 or newer. As a user who can write to
the web folder, clone the repository and run the installer once:

```sh
git clone https://github.com/jkleiber/tutorials.git
cd tutorials
deploy/install.sh /var/www/tutorials
```

Leave out the folder if the web server serves `dist/` in the clone directly. To see what it has
been doing, run `journalctl --user -u tutorials-site`. To stop it, run
`systemctl --user disable --now tutorials-site.timer`.
