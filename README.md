# holako.dev

Plain HTML, CSS and TypeScript, with htmx for page-to-page navigation. No framework.

```sh
bun install
bun run dev        # http://localhost:4321, rebuilds on save
bun run build      # -> dist/
bun run typecheck
bun scripts/contrast.ts   # WCAG AA check for both themes
```

## Layout

- `src/pages/` — one HTML file per page. The `<!--@ {...} -->` header holds its title, description and path.
- `src/partials/` — `head`, `top` (header strip and sidebar) and `bottom`, pulled in with `<!-- include:name -->`.
- `src/styles.css` — light theme (paper) and dark theme (amber). It follows the system setting until the toggle is used.
- `src/main.ts` — theme toggle, focus after htmx navigation, and same-page anchors.
- `public/` — copied as is (images, favicon, `og.png`).
- `scripts/og.html` — source of `public/og.png`. To regenerate it:
  `google-chrome --headless=new --hide-scrollbars --window-size=1200,630 --screenshot=public/og.png "file://$PWD/scripts/og.html"`

Every page is complete HTML. htmx (`hx-boost` + `head-support`) only makes navigation smoother, so the site works without JavaScript and crawlers see all the content.

## Deploying to the VPS

`SITE_URL` sets the canonical URL, sitemap and Open Graph links. The default is `https://www.holako.dev`.

```sh
SITE_URL=https://www.holako.dev bun run build
rsync -av --delete dist/ user@your-vps:/var/www/holako.dev/
```

nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name www.holako.dev;
    root /var/www/holako.dev;

    location / { try_files $uri $uri/ =404; }
    error_page 404 /404.html;

    location /assets/ { expires 1y; add_header Cache-Control "public, immutable"; }
    location /img/    { expires 30d; }

    gzip on;
    gzip_types text/css application/javascript image/svg+xml application/xml;
}

# holako.dev -> www.holako.dev
server {
    listen 443 ssl http2;
    server_name holako.dev;
    return 301 https://www.holako.dev$request_uri;
}
```
