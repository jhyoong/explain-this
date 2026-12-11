# Known issues

Small issues found in the v1 review and left for later. None of them blocks normal use.

| # | Issue | Where | Effect | Possible fix |
|---|---|---|---|---|
| 1 | A failed panel setup is cached | `entrypoints/panel.content/index.ts` (`uiPromise ??= createUi()`) | If creating the shadow root UI fails once, the panel can't open in that tab until the page is reloaded. | Set `uiPromise` back to `null` when it rejects. |
| 2 | Markdown re-renders on every token | `entrypoints/panel.content/Message.svelte` (`renderMarkdown(exchange.answer)`) | The whole answer is parsed and sanitized again for each streamed piece. Slow for very long answers (large max answer length). | Render at most once per animation frame while streaming. |
| 3 | Selection position is approximate | `lib/extract.ts` (`readSelection`) | The relative position counts `body.textContent`, which includes inline script and style text. When the selection appears several times on a page, the wrong occurrence can be picked. | Count text with a TreeWalker that skips `script` and `style`. |
| 4 | Firefox minimum version vs data collection key | `wxt.config.ts` | `data_collection_permissions` is supported from Firefox 140, but `strict_min_version` is 128. `web-ext lint` warns. Firefox 128 to 139 ignore the key, so they show no data consent prompt. | Raise `strict_min_version` to `140.0`, or accept the warning. |
| 5 | Model list fetched before every request | `entrypoints/background.ts` (`runChat` → `resolveModel`) | With the model setting empty, each request first calls `GET /models`. | Cache the result while the background is running. |
| 6 | `npm audit` findings in dev tooling | `web-ext` (through `addons-linter`, `cheerio`, `css-what`, `minimatch`) | 8 moderate findings. All are in build tooling; none are in the shipped extension. | Update `web-ext` when a fixed release is out. |

## Not covered by automated tests

These UI behaviours were changed without a unit test and need a manual check:

- Copy buttons on `http://` pages (clipboard fallback).
- The panel shows an error, instead of staying empty, if reading the page or settings fails.
- Opening the panel does not scroll the page.
- The question box grows with its text (Chrome 123+; other browsers keep a fixed height).
