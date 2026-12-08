// Local preview: build once, serve dist/ like the VPS will, rebuild on change.
import { watch } from "node:fs";
import { join, normalize } from "node:path";
import { build } from "./build.ts";

const ROOT = join(import.meta.dir, "..");
const DIST = join(ROOT, "dist");
const PORT = Number(process.env.PORT ?? 4321);

process.env.SITE_URL ??= `http://localhost:${PORT}`;
await build();

let pending: Timer | undefined;
for (const dir of ["src", "public"]) {
  watch(join(ROOT, dir), { recursive: true }, () => {
    clearTimeout(pending);
    pending = setTimeout(() => build().catch((e) => console.error(e)), 100);
  });
}

Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
    const candidates = path.endsWith("/") ? [`${path}index.html`] : [path, `${path}.html`, `${path}/index.html`];
    const accepts = req.headers.get("accept-encoding") ?? "";
    for (const candidate of candidates) {
      const file = Bun.file(join(DIST, candidate));
      if (!(await file.exists())) continue;
      // Serve the pre-compressed copy like nginx gzip_static / brotli_static.
      for (const [enc, ext] of [["br", ".br"], ["gzip", ".gz"]] as const) {
        const packed = Bun.file(join(DIST, candidate + ext));
        if (accepts.includes(enc) && (await packed.exists())) {
          return new Response(packed, { headers: { "content-type": file.type, "content-encoding": enc, vary: "Accept-Encoding" } });
        }
      }
      return new Response(file);
    }
    return new Response(Bun.file(join(DIST, "404.html")), { status: 404, headers: { "content-type": "text/html" } });
  },
});

console.log(`preview: http://localhost:${PORT}/`);
