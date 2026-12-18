# Hello World

paperlesspaper OpenIntegration scaffold.

## Develop

Install the local CLI helper first:

```sh
npm install --save-dev @paperlesspaper/openintegration
```

```sh
npx paperless check
npx paperless dev
npx paperless render --viewport 800x480 --output render.png
```

For a one-off run without a local install, use `npx --package @paperlesspaper/openintegration paperless dev`.

## Files

- `config.json`: integration manifest, defaults, and generated settings form.
- `render.html`: static render page. It must call `markReady()` when the frame is complete.
- `languages/*.json`: localized copy loaded from the host-selected payload language.
- `api/data.js`: optional local API handler used by the dev server.
