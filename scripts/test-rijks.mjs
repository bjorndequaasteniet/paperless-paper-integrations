// Live smoke test of rijksmuseum/rijks.js against the real Rijksmuseum API.
// Usage: node scripts/test-rijks.mjs [count]
import assert from "node:assert/strict";
import { loadArtwork, parseArtwork, fetchJson, recordUrl, imageUrl, hasShape, wantedShape } from "../rijksmuseum/rijks.js";

// 1. Known record: The Night Watch.
const nightWatch = await fetchJson(recordUrl("https://id.rijksmuseum.nl/200107928"));
const en = parseArtwork(nightWatch, "en");
const nl = parseArtwork(nightWatch, "nl");
assert.equal(en.objectNumber, "SK-C-5");
assert.equal(nl.title, "De Nachtwacht");
assert.equal(en.maker, "Rembrandt van Rijn");
assert.equal(en.date, "1642");
assert.equal(en.materials, "oil on canvas");
assert.equal(en.dimensions, "379.5 × 453.5 cm");
assert.equal(nl.dimensions, "379,5 × 453,5 cm");
const print = parseArtwork(await fetchJson(recordUrl("https://id.rijksmuseum.nl/" + (await fetchJson("https://data.rijksmuseum.nl/search/collection?objectNumber=RP-P-OB-3039")).orderedItems[0].id.split("/").pop())), "en");
assert.equal(print.dimensions, "72 × 48 mm");
assert.match(en.description, /^Rembrandt’s largest/);
assert.match(nl.description, /^Rembrandts beroemdste/);
assert.equal(en.image.iiifBase, "https://iiif.micr.io/PJEZO");
assert.equal(imageUrl(en.image.iiifBase, 960, 1100), "https://iiif.micr.io/PJEZO/full/!960,1100/0/default.jpg");
console.log("Night Watch parsed OK:", en.title);

// 2. Random picks per collection: every field the page shows, and how often it is missing.
const count = Number(process.argv[2] ?? 4);
const runs = [
  { collection: "top100", type: "any" },
  { collection: "top1000", type: "any" },
  { collection: "top1000", type: "painting" },
  { collection: "all", type: "painting" },
  { collection: "all", type: "print" }
];
for (const run of runs) {
  const missing = {};
  for (let i = 0; i < count; i++) {
    const started = Date.now();
    const art = await loadArtwork({ ...run, creator: "", mode: "random" }, i % 2 ? "nl" : "en");
    for (const key of ["title", "maker", "date", "materials", "dimensions", "description"]) {
      if (!art[key]) missing[key] = (missing[key] ?? 0) + 1;
    }
    console.log(
      `${(run.collection + "/" + run.type).padEnd(17)} ${String(Date.now() - started).padStart(5)} ms  ` +
        `${art.objectNumber.padEnd(16)} ${art.title.slice(0, 45)} | ${art.maker.slice(0, 28)} | ${art.date}`
    );
  }
  console.log("  missing of", count, JSON.stringify(missing));
}

// 3. Creator filter and daily mode.
const vermeer = await loadArtwork({ collection: "all", type: "painting", creator: "Johannes Vermeer", mode: "random" }, "en");
assert.match(vermeer.maker, /Vermeer/);
const day = new Date("2026-12-18T10:00:00Z");
const a = await loadArtwork({ type: "painting", creator: "", mode: "daily" }, "en", { now: day });
const b = await loadArtwork({ type: "painting", creator: "", mode: "daily" }, "en", { now: day });
assert.equal(a.id, b.id, "daily mode must pick the same work on the same day");
console.log("Creator filter OK:", vermeer.title, "| daily OK:", a.title);

// 4. Shape filter: "match" follows the frame, and every pick has the wanted shape (or falls back).
assert.equal(wantedShape("match", "portrait"), "portrait");
assert.equal(wantedShape("match", "landscape"), "landscape");
assert.equal(wantedShape("any", "portrait"), "any");
assert.equal(hasShape({ width: 3, height: 4 }, "portrait"), true);
assert.equal(hasShape({ width: 4, height: 3 }, "portrait"), false);
assert.equal(hasShape({ width: 4, height: 3 }, "any"), true);
// The Night Watch is landscape: asking for portrait falls back to it instead of failing.
const fallback = await loadArtwork({ objectId: "200107928", shape: "portrait" }, "en");
assert.equal(fallback.objectNumber, "SK-C-5");

for (const [shape, orientation] of [["match", "portrait"], ["portrait", "landscape"], ["landscape", "landscape"]]) {
  const wanted = wantedShape(shape, orientation);
  let hits = 0;
  let slowest = 0;
  for (let i = 0; i < count; i++) {
    const started = Date.now();
    const art = await loadArtwork({ collection: "top1000", type: "painting", shape }, "en", { orientation });
    slowest = Math.max(slowest, Date.now() - started);
    if (hasShape(art.size, wanted)) hits++;
  }
  console.log(`shape ${shape} on a ${orientation} frame: ${hits}/${count} ${wanted}, slowest ${slowest} ms`);
  assert.ok(hits >= count - 1, `expected (almost) all picks to be ${wanted}`);
}
console.log("Shape filter OK");
