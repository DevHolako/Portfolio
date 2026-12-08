// Static build: pages + partials -> dist/. No framework, just string includes.
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { createHash } from "node:crypto";
import { brotliCompressSync, constants as zlib } from "node:zlib";
import { NodeHtmlMarkdown } from "node-html-markdown";

const ROOT = join(import.meta.dir, "..");
const SRC = join(ROOT, "src");
const DIST = join(ROOT, "dist");
const VERSION = Date.now().toString(36);

type PageMeta = Record<string, string>;

const COMPRESSIBLE = new Set([".html", ".css", ".js", ".xml", ".txt", ".md", ".svg", ".ico", ".webmanifest"]);

async function walkAll(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkAll(p)));
    else out.push(p);
  }
  return out;
}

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

// Markdown copy of a page's <main>, for llms.txt readers. Decorative,
// aria-hidden bits (terminal prompts, the cursor) are dropped.
function toMarkdown(html: string, meta: PageMeta, site: string): string {
  const main = html.match(/<main[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? "";
  const clean = main
    .replace(/<(span|p)[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/\1>/g, "")
    .replace(/href="\//g, `href="${site}/`);
  const body = NodeHtmlMarkdown.translate(clean).trim();
  return `# ${meta.title}\n\n> ${meta.description}\n\nSource: ${site}${meta.path}\n\n${body}\n`;
}

function mdPathFor(path: string): string {
  return path.endsWith("/") ? `${path}index.html.md` : `${path}.md`;
}

// The inline theme script must match the hash allowed by the CSP in vercel.json.
async function checkCspHash(headPartial: string): Promise<void> {
  const inline = headPartial.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!inline) return;
  const hash = `'sha256-${createHash("sha256").update(inline).digest("base64")}'`;
  const vercel = await readFile(join(ROOT, "vercel.json"), "utf8");
  if (!vercel.includes(hash)) {
    throw new Error(`The inline <script> in head.html changed. Put ${hash} in script-src in vercel.json.`);
  }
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
    external: ["/fonts/*"],
  });
  if (!css.success) throw new AggregateError(css.logs, "styles.css failed to build");

  await cp(join(ROOT, "node_modules/htmx.org/dist/htmx.min.js"), join(DIST, "assets/htmx.min.js"));
  await cp(join(ROOT, "node_modules/htmx-ext-head-support/dist/head-support.min.js"), join(DIST, "assets/head-support.min.js"));
  await cp(join(ROOT, "node_modules/htmx-ext-preload/dist/preload.min.js"), join(DIST, "assets/preload.min.js"));
  await mkdir(join(DIST, "fonts"), { recursive: true });
  await cp(
    join(ROOT, "node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2"),
    join(DIST, "fonts/jetbrains-mono-latin-wght.woff2"),
  );

  // The stylesheet is small: inline it into every page to save a request.
  const cssPath = join(DIST, "assets/styles.css");
  const inlineCss = `<style>${(await readFile(cssPath, "utf8")).trim()}</style>`;
  await rm(cssPath);

  const partials: Record<string, string> = {};
  for (const name of ["head", "top", "bottom"]) {
    partials[name] = await readFile(join(SRC, "partials", `${name}.html`), "utf8");
  }
  await checkCspHash(partials.head!);
  const markdown: { path: string; md: string }[] = [];

  const pagesDir = join(SRC, "pages");
  const sitemap: string[] = [];
  const today = new Date().toISOString().slice(0, 10);

  for (const file of await walk(pagesDir)) {
    const raw = await readFile(file, "utf8");
    const metaMatch = raw.match(/^<!--@\s*(\{[\s\S]*?\})\s*-->\n?/);
    if (!metaMatch) throw new Error(`${file} has no <!--@ {...} --> header`);
    const meta = JSON.parse(metaMatch[1]!) as PageMeta;
    const indexed = !meta.robots?.includes("noindex");
    const mdPath = indexed ? mdPathFor(meta.path!) : "/llms.txt";
    const vars: PageMeta = { ...meta, mdPath, site: SITE, v: VERSION, year: String(new Date().getFullYear()) };

    let html = raw.slice(metaMatch[0].length);
    html = html.replace(/<!-- include:(\w+) -->/g, (_, name: string) => {
      const partial = partials[name];
      if (partial === undefined) throw new Error(`Unknown partial ${name} in ${file}`);
      return partial;
    });
    html = fill(html, vars);
    html = html.replace("<!-- inline:css -->", () => inlineCss);
    // Mark the current page in the nav; drop the helper attribute everywhere.
    html = html.replace(/ data-page="(\w+)"/g, (_, page: string) => (page === meta.page ? ' aria-current="page"' : ""));

    const out = join(DIST, relative(pagesDir, file));
    await mkdir(join(out, ".."), { recursive: true });
    await writeFile(out, html);

    if (indexed) {
      const md = toMarkdown(html, meta, SITE);
      await writeFile(join(DIST, mdPath), md);
      markdown.push({ path: meta.path!, md });
      sitemap.push(`  <url><loc>${SITE}${meta.path}</loc><lastmod>${today}</lastmod></url>`);
    }
  }

  await writeFile(
    join(DIST, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.join("\n")}\n</urlset>\n`,
  );
  await writeFile(
    join(DIST, "robots.txt"),
    `User-agent: *\nAllow: /\n\n# Plain-text guide for language models: ${SITE}/llms.txt\nSitemap: ${SITE}/sitemap.xml\n`,
  );

  // llms.txt (llmstxt.org) and the whole site as one Markdown file.
  const llms = (await readFile(join(SRC, "llms.txt"), "utf8")).replaceAll("{{site}}", SITE);
  await writeFile(join(DIST, "llms.txt"), llms);
  markdown.sort((a, b) => a.path.length - b.path.length);
  await writeFile(join(DIST, "llms-full.txt"), [llms.trim(), ...markdown.map((m) => m.md.trim())].join("\n\n---\n\n") + "\n");

  // security.txt (RFC 9116) must carry an expiry date: one year from each build.
  const expires = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString();
  await mkdir(join(DIST, ".well-known"), { recursive: true });
  await writeFile(
    join(DIST, ".well-known/security.txt"),
    `Contact: mailto:marouane@holako.dev\nExpires: ${expires}\nPreferred-Languages: en\nCanonical: ${SITE}/.well-known/security.txt\n`,
  );

  // Pre-compressed copies for nginx gzip_static / brotli_static.
  // Vercel compresses on its own, so skip them there.
  let compressed = 0;
  for (const file of process.env.VERCEL ? [] : await walkAll(DIST)) {
    if (!COMPRESSIBLE.has(extname(file))) continue;
    const data = await readFile(file);
    await writeFile(`${file}.gz`, Bun.gzipSync(data, { level: 9 }));
    await writeFile(`${file}.br`, brotliCompressSync(data, { params: { [zlib.BROTLI_PARAM_QUALITY]: 11 } }));
    compressed++;
  }

  console.log(`compressed ${compressed} files (.gz + .br)`);
  console.log(`built ${sitemap.length} indexed pages -> ${relative(process.cwd(), DIST) || "."} (${SITE})`);
}

if (import.meta.main) await build();
