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
- `src/styles.css` — light theme (paper) and dark theme (amber). It follows the system setting until the toggle is used. The build inlines it into every page.
- `src/main.ts` — theme toggle, focus after htmx navigation, same-page anchors, and Plausible analytics loaded once the page is idle (only on holako.dev).
- `public/` — copied as is (images, favicon, `og.png`).
- `scripts/og.html` — source of `public/og.png`. To regenerate it:
  `google-chrome --headless=new --hide-scrollbars --window-size=1200,630 --screenshot=public/og.png "file://$PWD/scripts/og.html"`

Every page is complete HTML. htmx (`hx-boost` + `head-support`) only makes navigation smoother, so the site works without JavaScript and crawlers see all the content.

## Deploying

Hosted on **Vercel**. `vercel.json` sets the build (`bun run build` → `dist/`), turns off framework detection, and adds long cache headers for `/assets/` and `/fonts/`. Push to the production branch and Vercel builds it. The holako.dev → www.holako.dev redirect is configured in Vercel's domain settings.

`SITE_URL` sets the canonical URL, sitemap and Open Graph links. The default is `https://www.holako.dev`.

`dist/` is plain static files, so any static host works. Outside Vercel the build also writes `.gz` and `.br` copies for nginx `gzip_static` / `brotli_static`.
