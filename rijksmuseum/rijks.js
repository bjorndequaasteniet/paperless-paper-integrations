// Rijksmuseum data layer: picks an artwork through the public Search API and reads its
// Linked Art record. No API key needed; every endpoint sends Access-Control-Allow-Origin: *.
// Docs: https://data.rijksmuseum.nl/docs/
// Runs in the browser and in Node 18+ (scripts/test-rijks.mjs); no DOM access here.

const SEARCH_URL = "https://data.rijksmuseum.nl/search/collection";
const DATA_URL = "https://data.rijksmuseum.nl";

const aat = (n) => `http://vocab.getty.edu/aat/${n}`;
const LANGUAGE = { nl: aat(300388256), en: aat(300388277) };
const AAT = {
  accessionNumber: aat(300312355),
  preferred: aat(300404670),
  makerStatement: aat(300435416),
  materialsStatement: aat(300435429),
  dimensionsStatement: aat(300435430),
  descriptionText: aat(300048722)
};
const LENGTH_UNITS = { [aat(300379098)]: "cm", [aat(300379097)]: "mm" };

// Search years per object type: a random year keeps the result set small (mostly < 100),
// which is how we get a random pick without paging through the opaque pageToken.
export const YEAR_RANGES = {
  painting: [1400, 1950],
  drawing: [1450, 1950],
  print: [1450, 1950],
  photograph: [1840, 1950],
  any: [1400, 1950]
};

// ---------- small helpers ----------

const list = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]);
const hasClass = (node, id) => list(node?.classified_as).some((c) => c?.id === id);
const inLanguage = (node, lang) => list(node?.language).some((l) => l?.id === LANGUAGE[lang]);
const otherLanguage = (lang) => (lang === "nl" ? "en" : "nl");

/** First item in `lang`, else in the other language, else any item. */
function preferLanguage(items, lang) {
  return (
    items.find((i) => inLanguage(i, lang)) ??
    items.find((i) => inLanguage(i, otherLanguage(lang))) ??
    items[0]
  );
}

/** Value from a JSON-LD notation list: [{ "@language": "en", "@value": "..." }]. */
function notation(node, lang) {
  const values = list(node?.notation);
  const hit =
    values.find((n) => n["@language"] === lang) ??
    values.find((n) => n["@language"] === otherLanguage(lang)) ??
    values[0];
  return hit?.["@value"];
}

const textOf = (node) => (typeof node?.content === "string" ? node.content.trim() : "");

/** Payload language → the data language the Rijksmuseum has (nl or en). */
export function dataLanguage(language) {
  return String(language || "").toLowerCase().startsWith("nl") ? "nl" : "en";
}

// ---------- random numbers ----------

/** Deterministic PRNG (mulberry32) so "daily" mode picks the same work all day. */
export function seededRandom(seedText) {
  let seed = 2166136261;
  for (const char of seedText) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randomInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));

// ---------- fetching ----------

export async function fetchJson(url, { timeoutMs = 10000, fetchImpl = fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: { Accept: "application/ld+json" }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// Curated sets of the Rijksmuseum (found through member_of on The Night Watch).
export const COLLECTIONS = {
  top100: "https://id.rijksmuseum.nl/260213",
  top1000: "https://id.rijksmuseum.nl/260214",
  all: ""
};

// Up to this many result pages (100 items each) we walk to a random page; beyond it we
// narrow the search to a random year instead, to keep the number of requests small.
const MAX_PAGE_HOPS = 12;

export function searchUrl({ type, creator, collection, year }) {
  const params = new URLSearchParams({ imageAvailable: "true" });
  if (type && type !== "any") params.set("type", type);
  if (creator) params.set("creator", creator);
  if (COLLECTIONS[collection]) params.set("memberOfSetId", COLLECTIONS[collection]);
  if (year) params.set("creationDate", String(year));
  return `${SEARCH_URL}?${params}`;
}

/**
 * Returns candidate object URIs (https://id.rijksmuseum.nl/<n>) from one random result page,
 * shuffled with `rng`. Small result sets: walk `next` to a random page. Large ones: search a
 * random year (retried until a hit), because the pageToken is opaque and cannot be jumped to.
 */
export async function findCandidates({
  type = "painting",
  creator = "",
  collection = "top1000",
  rng = Math.random,
  get = fetchJson
}) {
  const shuffle = (ids) => {
    const copy = [...ids];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = randomInt(rng, 0, i);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  const ids = (page) => list(page?.orderedItems).map((item) => item.id).filter(Boolean);
  const filters = { type, creator: creator.trim(), collection };

  let page = await get(searchUrl(filters));
  const total = page?.partOf?.totalItems ?? ids(page).length;
  if (!total) throw new Error("No artworks with an image match these settings");

  const pages = Math.ceil(total / 100);
  if (pages <= MAX_PAGE_HOPS) {
    for (let hops = randomInt(rng, 0, pages - 1); hops > 0 && page?.next?.id; hops--) {
      page = await get(page.next.id);
    }
    return shuffle(ids(page));
  }

  const [from, to] = YEAR_RANGES[type] ?? YEAR_RANGES.any;
  for (let attempt = 0; attempt < 8; attempt++) {
    const found = ids(await get(searchUrl({ ...filters, year: randomInt(rng, from, to) })));
    if (found.length) return shuffle(found);
  }
  throw new Error("No artworks found, try other settings");
}

/** "https://id.rijksmuseum.nl/200107928" → "https://data.rijksmuseum.nl/200107928?_profile=la-framed" */
export function recordUrl(objectUri) {
  const id = String(objectUri).split("/").pop();
  return `${DATA_URL}/${id}?_profile=la-framed`;
}

// ---------- parsing one Linked Art record ----------

const IIIF_PATTERN = /^(https:\/\/iiif\.micr\.io\/[^/]+)\//;

function findImage(record) {
  for (const subject of list(record.subject_of)) {
    for (const carrier of list(subject.digitally_carried_by)) {
      for (const access of list(carrier.access_point)) {
        const match = IIIF_PATTERN.exec(access?.id ?? "");
        if (match) {
          const rights = list(carrier.referred_to_by)[0];
          return { iiifBase: match[1], rightsLabel: rights?._label ?? "", rightsUrl: textOf(rights) };
        }
      }
    }
  }
  return null;
}

function findWebPage(record) {
  for (const subject of list(record.subject_of)) {
    for (const carrier of list(subject.digitally_carried_by)) {
      for (const access of list(carrier.access_point)) {
        if (/^https:\/\/www\.rijksmuseum\.nl\//.test(access?.id ?? "")) return access.id;
      }
    }
  }
  return "";
}

function findDimensions(record, lang) {
  const format = (v) => (lang === "nl" ? String(v).replace(".", ",") : String(v));
  for (const [unitId, unit] of Object.entries(LENGTH_UNITS)) {
    const value = (kind) =>
      list(record.dimension).find(
        (d) => d?.unit?.id === unitId && list(d.classified_as).some((c) => notation(c, "en") === kind)
      )?.value;
    const height = value("height");
    const width = value("width");
    if (height && width) return `${format(height)} × ${format(width)} ${unit}`;
  }
  const statement = preferLanguage(
    list(record.referred_to_by).filter((r) => hasClass(r, AAT.dimensionsStatement)),
    lang
  );
  return textOf(statement);
}

function findDescription(record, lang) {
  const texts = list(record.subject_of)
    .map((subject) => ({
      language: subject.language,
      content: textOf(list(subject.part).find((p) => hasClass(p, AAT.descriptionText)))
    }))
    .filter((t) => t.content);
  return preferLanguage(texts, lang)?.content ?? "";
}

function findMaker(record, lang) {
  const production = record.produced_by ?? {};
  const statement = preferLanguage(
    list(production.referred_to_by).filter((r) => hasClass(r, AAT.makerStatement)),
    lang
  );
  if (textOf(statement)) return textOf(statement);
  const names = list(production.part)
    .flatMap((part) => list(part.carried_out_by))
    .map((actor) => notation(actor, lang))
    .filter(Boolean);
  return [...new Set(names)].join(", ");
}

/** Turns a la-framed record into the fields the render page shows. */
export function parseArtwork(record, lang = "en") {
  const names = list(record.identified_by).filter((i) => i?.type === "Name");
  const title =
    textOf(preferLanguage(names.filter((n) => hasClass(n, AAT.preferred)), lang)) ||
    textOf(preferLanguage(names, lang));

  const objectNumber = textOf(
    list(record.identified_by).find((i) => i?.type === "Identifier" && hasClass(i, AAT.accessionNumber))
  );

  const date = textOf(preferLanguage(list(record.produced_by?.timespan?.identified_by), lang));

  const materials = textOf(
    preferLanguage(list(record.referred_to_by).filter((r) => hasClass(r, AAT.materialsStatement)), lang)
  );

  return {
    id: record.id,
    objectNumber,
    title,
    maker: findMaker(record, lang),
    date,
    materials,
    dimensions: findDimensions(record, lang),
    description: findDescription(record, lang),
    type: notation(list(record.classified_as)[0], lang) ?? "",
    webPage: findWebPage(record),
    image: findImage(record)
  };
}

/** Image URL that fits inside width × height (IIIF "!w,h" = best fit, keeps aspect ratio). */
export function imageUrl(iiifBase, width, height) {
  return `${iiifBase}/full/!${Math.round(width)},${Math.round(height)}/0/default.jpg`;
}

/** Pixel size of the full image, from the IIIF info.json. */
export async function imageSize(iiifBase, get = fetchJson) {
  const info = await get(`${iiifBase}/info.json`);
  return { width: info.width, height: info.height };
}

/** Does an image of `size` have the wanted shape ("portrait", "landscape" or anything else = any)? */
export function hasShape(size, shape) {
  if (shape === "portrait") return size.height > size.width;
  if (shape === "landscape") return size.width > size.height;
  return true;
}

/**
 * The shape to look for. settings.shape is "match" (the frame's own orientation), "portrait",
 * "landscape" or "any"; `orientation` is the frame's: "portrait" or "landscape".
 */
export function wantedShape(shape, orientation) {
  if (shape === "match") return orientation === "portrait" ? "portrait" : "landscape";
  return shape === "portrait" || shape === "landscape" ? shape : "any";
}

/**
 * Picks one artwork that has an image and a title, preferably in the wanted shape.
 * settings: { collection, type, creator, mode: "random" | "daily", shape }, language: payload language,
 * orientation: the frame's orientation ("portrait" | "landscape"), used when shape is "match".
 * Candidates are checked in parallel batches; the shape is only known after fetching a record and
 * its image info. If none of the checked candidates has the wanted shape, the first usable one is
 * returned instead, so a narrow filter still shows something.
 */
export async function loadArtwork(
  settings,
  language,
  { get = fetchJson, now = new Date(), orientation = "landscape", batchSize = 4 } = {}
) {
  const lang = dataLanguage(language);
  const { collection = "top1000", type = "any", creator = "", mode = "random" } = settings;
  const shape = wantedShape(settings.shape ?? "any", orientation);
  const maxTries = shape === "any" ? 4 : 16;
  const rng =
    mode === "daily"
      ? seededRandom(`${now.toISOString().slice(0, 10)}|${collection}|${type}|${creator}`)
      : Math.random;

  // objectId (e.g. 200107928, The Night Watch) pins one work: handy for testing layouts.
  const candidates = settings.objectId
    ? [`https://id.rijksmuseum.nl/${settings.objectId}`]
    : await findCandidates({ collection, type, creator, rng, get });

  let lastError;
  let fallback = null;
  const load = async (uri) => {
    try {
      const artwork = parseArtwork(await get(recordUrl(uri)), lang);
      if (!artwork.image || !artwork.title) return null;
      artwork.size = await imageSize(artwork.image.iiifBase, get);
      return artwork;
    } catch (error) {
      lastError = error;
      return null;
    }
  };

  const pool = candidates.slice(0, maxTries);
  for (let start = 0; start < pool.length; start += batchSize) {
    // Results keep candidate order, so "daily" mode stays deterministic.
    const batch = await Promise.all(pool.slice(start, start + batchSize).map(load));
    for (const artwork of batch) {
      if (!artwork) continue;
      if (hasShape(artwork.size, shape)) return artwork;
      fallback ??= artwork;
    }
  }
  if (fallback) return fallback;
  throw lastError ?? new Error("No artwork with an image found");
}
