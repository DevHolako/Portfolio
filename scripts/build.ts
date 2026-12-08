// Static build: pages + partials -> dist/. No framework, just string includes.
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..");
const SRC = join(ROOT, "src");
const DIST = join(ROOT, "dist");
const VERSION = Date.now().toString(36);

type PageMeta = Record<string, string>;

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(p)));
    else if (entry.name.endsWith(".html")) out.push(p);
  }
  return out;
}

function fill(text: string, vars: PageMeta): string {
  return text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    if (!(key in vars)) throw new Error(`Unknown template variable ${match}`);
    return escapeAttr(vars[key]!);
  });
}

function escapeAttr(value: string): string {
  return value.replace(/&(?![a-z#0-9]+;)/gi, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

export async function build(): Promise<void> {
  const SITE = (process.env.SITE_URL ?? "https://www.holako.dev").replace(/\/$/, "");
  await rm(DIST, { recursive: true, force: true });
  await mkdir(join(DIST, "assets"), { recursive: true });

  await cp(join(ROOT, "public"), DIST, { recursive: true });

  const js = await Bun.build({
    entrypoints: [join(SRC, "main.ts")],
    outdir: join(DIST, "assets"),
    minify: true,
    format: "iife",
    target: "browser",
  });
  if (!js.success) throw new AggregateError(js.logs, "main.ts failed to build");

  const css = await Bun.build({
    entrypoints: [join(SRC, "styles.css")],
    outdir: join(DIST, "assets"),
    minify: true,
  });
  if (!css.success) throw new AggregateError(css.logs, "styles.css failed to build");

  await cp(join(ROOT, "node_modules/htmx.org/dist/htmx.min.js"), join(DIST, "assets/htmx.min.js"));
  await cp(join(ROOT, "node_modules/htmx-ext-head-support/dist/head-support.min.js"), join(DIST, "assets/head-support.min.js"));

  const partials: Record<string, string> = {};
  for (const name of ["head", "top", "bottom"]) {
    partials[name] = await readFile(join(SRC, "partials", `${name}.html`), "utf8");
  }

  const pagesDir = join(SRC, "pages");
  const sitemap: string[] = [];
  const today = new Date().toISOString().slice(0, 10);

  for (const file of await walk(pagesDir)) {
    const raw = await readFile(file, "utf8");
    const metaMatch = raw.match(/^<!--@\s*(\{[\s\S]*?\})\s*-->\n?/);
    if (!metaMatch) throw new Error(`${file} has no <!--@ {...} --> header`);
    const meta = JSON.parse(metaMatch[1]!) as PageMeta;
    const vars: PageMeta = { ...meta, site: SITE, v: VERSION, year: String(new Date().getFullYear()) };

    let html = raw.slice(metaMatch[0].length);
    html = html.replace(/<!-- include:(\w+) -->/g, (_, name: string) => {
      const partial = partials[name];
      if (partial === undefined) throw new Error(`Unknown partial ${name} in ${file}`);
      return partial;
    });
    html = fill(html, vars);
    // Mark the current page in the nav; drop the helper attribute everywhere.
    html = html.replace(/ data-page="(\w+)"/g, (_, page: string) => (page === meta.page ? ' aria-current="page"' : ""));

    const out = join(DIST, relative(pagesDir, file));
    await mkdir(join(out, ".."), { recursive: true });
    await writeFile(out, html);

    if (!meta.robots?.includes("noindex")) {
      sitemap.push(`  <url><loc>${SITE}${meta.path}</loc><lastmod>${today}</lastmod></url>`);
    }
  }

  await writeFile(
    join(DIST, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.join("\n")}\n</urlset>\n`,
  );
  await writeFile(join(DIST, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);

  console.log(`built ${sitemap.length} indexed pages -> ${relative(process.cwd(), DIST) || "."} (${SITE})`);
}

if (import.meta.main) await build();
