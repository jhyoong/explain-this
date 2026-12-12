# explain-this

A browser extension for Chrome, Edge and Firefox. Highlight text on a page, right-click **Explain this**, and your local OpenAI-compatible LLM explains it using the page as context. Ask follow-up questions in a small panel on the page.

Works with oMLX, a LiteLLM proxy and llama.cpp `llama-server`. See [the implementation plan](explain-this-implementation-plan.md) for the full design.

## Use the prebuilt extension (no npm needed)

You can install the extension on a machine without Node.js or npm (for example Windows).

- **Firefox (128 or later):** download the signed `.xpi` from the [Releases page](https://github.com/jhyoong/explain-this/releases). Open `about:addons`, click the gear icon, choose **Install Add-on From File** and select the `.xpi`. Firefox keeps it after a restart. To update, install the newer `.xpi` the same way.
- **Chrome or Edge:** clone the repository, or download it as a zip from GitHub and extract it. Open `chrome://extensions` or `edge://extensions`, turn on Developer mode, click **Load unpacked** and select the `.output/chrome-mv3` folder. After pulling a new version, click the reload button on the extension's card.

Folders starting with a dot can be hidden in Windows File Explorer. Turn on View > Show > Hidden items, or type the path into the folder picker.

When you change the code, run `npm run build` and `npm run build:firefox` before committing, so the prebuilt folders stay current.

## Build

Requires Node.js 20 or later.

```sh
npm install
npm run build            # Chrome and Edge: .output/chrome-mv3/
npm run build:firefox    # Firefox: .output/firefox-mv3/
```

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Unit tests (Vitest) |
| `npm run check` | Type check (svelte-check) |
| `npm run dev` / `npm run dev:firefox` | Development build that reloads on change |
| `npm run zip` / `npm run zip:firefox` | Zip files in `.output/` |

## Install

### Chrome and Edge

1. Run `npm run build`.
2. Open `chrome://extensions` or `edge://extensions`, turn on Developer mode, click **Load unpacked** and select `.output/chrome-mv3/`.
3. After a rebuild, click the reload button on the extension's card.

### Firefox (128 or later)

- **For a quick test:** open `about:debugging`, choose This Firefox, click **Load Temporary Add-on** and select `.output/firefox-mv3/manifest.json`. Firefox removes it when it restarts.
- **To keep it:** install the signed `.xpi` from the [Releases page](https://github.com/jhyoong/explain-this/releases), as described above.
- The Firefox add-on ID is set in `wxt.config.ts` (`explain-this@personal.local`). Change it before you sign for the first time, if you want a different one. Keep it the same after that.

### Sign and release a new Firefox version

Regular Firefox only keeps add-ons that Mozilla has signed. Sign them as unlisted, so Mozilla signs the add-on without listing it on addons.mozilla.org (AMO).

1. Raise the version in `package.json`. AMO does not sign the same version twice.
2. Run `npm run build` and `npm run build:firefox`, then commit and push the updated `.output/` folders. The release tag in step 4 is created on the latest commit of `main` on GitHub.
3. Get your API credentials from the [AMO API key page](https://addons.mozilla.org/developers/addon/api/key/) and sign:
   ```sh
   export WEB_EXT_API_KEY=...      # JWT issuer
   export WEB_EXT_API_SECRET=...   # JWT secret
   npx web-ext sign --channel=unlisted --source-dir .output/firefox-mv3
   ```
   The signed `.xpi` is saved in `web-ext-artifacts/`. Keep your credentials out of the repository. `web-ext-artifacts/` and the `.amo-upload-uuid` file that web-ext writes are listed in `.gitignore`.
4. Rename the file and publish it as a release:
   ```sh
   cp web-ext-artifacts/<signed-file>.xpi web-ext-artifacts/explain-this-<version>.xpi
   gh release create v<version> web-ext-artifacts/explain-this-<version>.xpi --target main --title "v<version>"
   ```

## Set up

Click the toolbar button to open the settings.

| Server | Base URL | API key |
|---|---|---|
| oMLX | `http://localhost:8000/v1` | Required, unless key verification is turned off in oMLX's admin settings |
| LiteLLM proxy | `http://localhost:4000/v1` | Master key or a virtual key, if you set one |
| llama.cpp | `http://localhost:8080/v1` | Only if `llama-server` was started with `--api-key` |

1. Pick a preset or type the base URL, then click **Test connection**.
2. Choose a model. If you leave it empty and the server lists exactly one model, that model is used.
3. Set **Context window** to the context size your server was started with.
4. Click **Save**. For a server on another machine, the browser asks for permission to reach it.

With LiteLLM, page text goes to whatever backend the model alias points to. If that is a cloud provider, the page content leaves your machine.

## Limitations

- Doesn't run on browser internal pages, extension store pages or built-in PDF viewers. The toolbar button shows "!" when that happens.
- Only the top frame is read. Selections inside embedded frames still work, but the context comes from the outer page.
- Token counts are estimates.
- No chat history: closing the panel discards the chat.

Small known issues are listed in [known-issues.md](known-issues.md).
