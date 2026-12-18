// Builds every integration folder (one with a config.json) into dist/<folder>/,
// ready to upload to any static HTTPS host (GitHub Pages, Netlify, Cloudflare Pages, ...).
// The dev server serves paperless.js / paperless.css virtually; a static host needs real copies.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const toolkit = join(root, "node_modules", "@paperlesspaper", "openintegration", "dist");
const out = join(root, "dist");
const SKIP = new Set(["previews", "README.md", "node_modules"]);
const TOOLKIT_FILES = ["paperless.css", "paperless.js", "fonts"];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, ".nojekyll"), ""); // GitHub Pages: serve files as-is

const integrations = readdirSync(root, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !["dist", "node_modules", "scripts"].includes(e.name))
  .filter((e) => existsSync(join(root, e.name, "config.json")))
  .map((e) => e.name);

for (const name of integrations) {
  const target = join(out, name);
  cpSync(join(root, name), target, {
    recursive: true,
    filter: (src) => !SKIP.has(src.split(/[\\/]/).pop())
  });
  for (const file of TOOLKIT_FILES) cpSync(join(toolkit, file), join(target, file), { recursive: true });
  console.log(`built dist/${name}/  ->  install URL: https://<your-host>/${name}/config.json`);
}
