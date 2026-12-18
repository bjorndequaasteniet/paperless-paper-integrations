# paperlesspaper OpenPaper L – custom integrations

Custom [OpenIntegrations](https://github.com/paperlesspaper/openintegration) for a paperlesspaper
OpenPaper L (13.3" Spectra 6 colour e-ink, 1600×1200).

## How an OpenIntegration works

An integration is a **static website**: a `config.json` manifest plus a `render.html` page.

1. You add the integration in the paperlesspaper app by pasting the **public HTTPS URL of its `config.json`**.
2. The app builds a settings form from `formSchema`. The values the user enters end up in `nativeSettings`.
3. The paperlesspaper cloud opens `render.html` in a headless browser at the frame's size and sends it a
   `postMessage` `INIT` payload (settings, language, orientation, frame kind).
4. The page draws itself and calls `markReady()`. The cloud then screenshots it, dithers it to the
   6 inks (black, white, red, yellow, green, blue) and sends it to the frame. The cloud waits at most ~30 s.

The toolkit `@paperlesspaper/openintegration` provides the helpers (`waitForPayload`, `getSettings`,
`markReady`, `fitText`, ...), `paperless.css` (colour themes, Open Sans) and the `paperless` CLI.

## Setup

Requires Node 20+ (tested with Node 22) and a Chromium browser for `render`.

```sh
npm install
```

`paperless render` needs a Chrome binary. On this machine, Brave works:

```powershell
$env:CHROME_BIN = "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"
```

## Workflow

| Command | What it does |
| --- | --- |
| `npm run dev` / `npm run dev:rijks` | Live preview at http://127.0.0.1:4300/__paperless/preview |
| `npm run check` | Validates `config.json` (the `color` warning is expected: the app adds its own theme picker) |
| `npm run render` / `npm run render:portrait` | PNG as the frame would show it, dithered to Spectra 6, into `hello-world/previews/` |
| `npm run render:rijks` | Renders a random Rijksmuseum work into `rijksmuseum/previews/random.png` |
| `npm run test:rijks` | Live smoke test of the Rijksmuseum data layer against the real API |
| `node scripts/screenshot.mjs <url> <out.png> [--viewport WxH] [--slow]` | Screenshots a page like the cloud does: waits for `markReady()`, uses the real fonts. `--slow` throttles the network. Use it on `dist/` or the live URL |
| `npm run build` | Copies each integration plus `paperless.js`, `paperless.css` and the fonts into `dist/<name>/` |

Override settings locally through the query string, e.g. `render.html?name=Bjorn&color=red-light`,
or with `--settings '{"name":"Bjorn"}'` on `render`.

## Putting it on the frame

Every push to `main` runs `.github/workflows/pages.yml`, which validates each `config.json`, builds and
deploys `dist/` to GitHub Pages (it sends `Access-Control-Allow-Origin: *`, which the app requires).

Install URLs, to paste into the paperlesspaper app when adding an integration plugin:

- Hello World: `https://bjorndequaasteniet.github.io/paperless-paper-integrations/hello-world/config.json`
- Rijksmuseum: `https://bjorndequaasteniet.github.io/paperless-paper-integrations/rijksmuseum/config.json`

A new integration folder `<name>/` is served at
`https://bjorndequaasteniet.github.io/paperless-paper-integrations/<name>/config.json`.

## Integrations

- `hello-world/`: greets `name` and shows a test strip of the six inks. Settings: `name`, `showColors`.
  Languages: en, de.
- `rijksmuseum/`: a work of art from the Rijksmuseum, as large as the screen allows, with a small
  two-line caption under it: the title, then maker · date · materials · size. Long lines shrink a
  little, then end in "…".
  Settings: `collection` (Top 1000, Top 100 or everything), `type`, `creator`, `mode` (a new work on
  every refresh, or one per day) and `shape`: `match` (the default: portrait works on a portrait
  frame, landscape works on a landscape frame), `portrait`, `landscape` or `any`. The shape is only known
  after fetching a work, so up to 16 candidates are checked in parallel batches of 4. If none match
  (e.g. a narrow `creator`), the first usable work is shown anyway. Languages: en, nl, de (the museum's
  data is in nl and en).
  - Data: the open Rijksmuseum API at `data.rijksmuseum.nl`. It needs no API key and allows CORS, so
    everything runs in the page (`rijksmuseum/rijks.js`). The old `www.rijksmuseum.nl/api` with a key
    is shut down (HTTP 410).
  - `rijks.js` also parses the museum's description text, which the page doesn't show any more.
  - Pin one work for testing with `objectId`, e.g. `render.html?objectId=200107928` (The Night Watch).

## Starting a new integration

```sh
npx paperless scaffold ./my-thing --name "My thing" --no-api
```

Leave out `--no-api` if you need server-side data fetching (`api/*.js`).
