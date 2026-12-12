# Read this: design

Status: design approved in conversation, not built yet.

## 1. What it is and why

A second right-click item, **Read this**, next to **Explain this**. It sends the highlighted text, and nothing else, to a text-to-speech (TTS) model on a local OpenAI-compatible server and plays the audio on the page. It is for listening to any text instead of reading it.

Read this has its own endpoint settings, because the chat server and the TTS server are often different. If the chat server also serves a TTS model, one button copies its base URL and API key, so the user only has to pick the model.

## 2. Goals, non-goals, anti-goals

**Goals**

- Right-click a selection, choose Read this, and hear it read from start to end.
- A small speaker icon on the page while it plays. Clicking it stops the audio.
- Its own endpoint (base URL, API key, model), with a one-click copy from the Explain endpoint.
- TTS settings: voice, speed, audio format, instructions, and the size of each request.

**Non-goals (not in this version)**

- Pause, resume, seek, or a speed control on the icon.
- Highlighting words as they are read.
- Reading the Explain panel's answers aloud.
- A voice list fetched from the server. There is no standard endpoint for it.
- A box for extra request fields (JSON).
- A keyboard shortcut.
- Downloading or saving the audio.

**Anti-goals (a failure even if it works)**

- Explain this behaves differently. The only accepted change is the submenu in section 4.
- Any text other than the selection is sent to the TTS server.
- It stops working on pages with a strict Content Security Policy (for example GitHub).
- The extension gets standing access to websites. Injection stays on-click only.
- The API key becomes readable by content scripts.

## 3. Constraints

These come from the existing extension (see `explain-this-implementation-plan.md`) and from the browsers.

- Chrome, Edge and Firefox 128+, MV3 everywhere.
- All server requests run in the background script. Content scripts can't call the server (Chrome treats their requests as coming from the page). The background never accepts a URL from a content script.
- The API keys are read only by the background and the Options page.
- Chrome's MV3 background is a service worker and can't play audio. Audio plays in the content script.
- Chrome's runtime messaging serializes messages as JSON, so an `ArrayBuffer` can't be sent. Audio goes from the background to the page as base64 in both browsers, so there is one code path.
- Injecting the content script again into a tab makes WXT invalidate the running copy and close the Explain panel. So Read this uses **the same content script** (`entrypoints/panel.content/`) and the same "send, inject if no answer, retry" path that Explain this uses now.
- `Intl.Segmenter` is available from Chrome 87 and Firefox 125, so it can be used for sentence splitting.
- Server support for `POST /v1/audio/speech`: oMLX serves it for TTS models. LiteLLM proxies it to the configured backend. llama.cpp's `llama-server` has no such endpoint, so it must produce a clear error.

## 4. Decisions

Decisions the user made are marked **(user)**. The rest are the designer's calls and can be changed.

### Menu

- New context menu item: id `read-this`, title `Read this`, contexts `["selection"]`. It is registered next to `explain-this` in `registerMenu()`.
- Consequence: with two items, Chrome, Edge and Firefox put both under a submenu named after the extension ("Explain This" > "Explain this" / "Read this"). The browsers do this for any extension with more than one top-level item, so it can't be avoided. Mention it in the README.

### What gets read **(user)**

- Any selected text, generic. Only the selection, never page context.
- The selection is read the same way as for Explain: `readSelection(message.selectionText).text` in the content script, before any UI takes focus.

### Endpoint **(user)**

- Its own base URL, API key and model, stored apart from the Explain endpoint.
- **Copy from Explain endpoint** button: copies the base URL and API key that are currently in the Explain fields on the Options page (including unsaved edits). It does not copy the model, because a chat model is not a TTS model. After copying it refreshes the TTS model list.
- The copy is one-time, not a live link. Changing the Explain endpoint later does not change Read this.
- Request: `POST {ttsBaseUrl}/audio/speech`, same headers as chat (`Content-Type: application/json`, `Authorization: Bearer {key}` only when a key is set).
- Body: `model`, `input`, `response_format`, `speed` always; `voice` and `instructions` only when they are not empty.
- Model: same rule as Explain. If empty and the server lists exactly one model, use it (reuse `resolveModel`).

### Settings

Stored in `storage.local` under a new key `ttsSettings`. The API key goes under its own key, `ttsApiKey`, so the content script never reads it.

| Setting | Default | Rule | Notes |
|---|---|---|---|
| `baseUrl` | empty | Empty, or a full `http://` / `https://` URL | Empty means Read this is not set up |
| `model` | empty | | Empty: the server's only model |
| `voice` | empty | | Free text. Empty: left out of the request, the server's default is used. Hint text: names depend on the model, for example `alloy` or `af_heart` |
| `speed` | `1.0` | 0.25 to 4.0 | Same range as the OpenAI speech API |
| `responseFormat` | `mp3` | One of `mp3`, `wav`, `opus`, `aac`, `flac` | `pcm` is left out: it has no header, so the browser can't decode it |
| `instructions` | empty | | Sent only when set. For models that accept a speaking style |
| `maxChunkChars` | `400` | Whole number, at least 100 | "Max characters per request". Long selections are split into requests of at most this size |

The TTS `apiKey` defaults to empty.

`withDefaults`-style loading (known keys of the right type only) applies to `ttsSettings` too. An empty TTS base URL must not block saving the Explain settings.

### Options page

A new section, **Read this**, after Display and before Permission, with three parts:

1. **Endpoint:** Copy from Explain endpoint button, base URL, API key (masked, with Show), model (text input with suggestions from `/models`, and Refresh).
2. **Test:** Test connection (`GET /models`, shows the count) and **Play test sound**. Play test sound sends a short fixed sentence (for example "This is how Read this will sound.") with the current form values, saved or not, and plays it on the Options page through the same decoding path the page uses (section "Playback"). This catches a format the browser can't decode.
3. **Voice:** voice, speed, audio format (radio buttons or a select), instructions (textarea), max characters per request.

Validation errors are shown next to each field, as in the rest of the page.

The **Permission** section checks both origins (Explain and Read this) and offers Grant access for each one that is missing. The single **Save** button saves both endpoints. If either base URL is not local, Save requests the missing origins in one `permissions.request` call, made before any `await` (Firefox needs this).

### Splitting long text

A pure function in a new file, `lib/chunk.ts`:

1. Split the text into sentences with `Intl.Segmenter(undefined, { granularity: 'sentence' })`. Line breaks also end a sentence.
2. Join neighbouring sentences into chunks of at most `maxChunkChars` characters.
3. A sentence longer than the limit is cut at the last space or comma before the limit. With no space (for example CJK text), cut at the limit.
4. Drop chunks with no letters or digits (for example a lone dash), because some TTS servers reject them.
5. No chunks at all: error "There is no text to read in the selection."

There is no cap on the selection length. A very long selection makes many requests; Stop cancels them.

### Requests (background)

- New port name `tts`, separate from `llm`.
- On `start { requestId, text }`: load TTS settings and key. If the base URL is empty, return the "not set up" error. Check host permission for the origin. Resolve the model. Split the text. Then request the chunks **one after another**, without waiting for playback, and post each as soon as it arrives.
- On `stop`, or when the port disconnects (icon clicked, tab closed, page navigated): abort the current request and send no more.
- One active read per port. The content script opens a new port for each Read this, so a new one cancels the old one.
- Keep-alive: the content script sends `ping` every 20 s while connected, as the panel does now.
- A 200 response with a JSON content type is treated as an error (the server didn't send audio). Any other content type is passed on and decoding decides.

### Messages (`lib/messages.ts`)

Background to tab, with the same `{ ok: true }` acknowledgement as `explain`:

- `read { requestId, selectionText }`

Port `tts`, page to background:

- `start { requestId, text }` (text must be a string; empty text gets the "no text to read" error)
- `stop { requestId }`
- `ping`

Port `tts`, background to page:

- `audio { requestId, index, data, mimeType }` (`data` is base64)
- `done { requestId, chunks }` (number of chunks sent)
- `error { requestId, kind, message, status? }`

Each new message gets a type guard, like the existing ones.

### Playback (content script)

- Audio plays with the Web Audio API: decode each chunk with `AudioContext.decodeAudioData` and play it with an `AudioBufferSourceNode`.
- Why not an `<audio>` element with a `blob:` URL: a page's CSP (`media-src`) can block that URL in a content script. Web Audio loads no URL. It also lets chunks be scheduled back to back with no gap.
- Chunks arrive in order. Decoding is async, so decode them one at a time in arrival order. Each chunk starts at the later of "now" and the end of the previous chunk.
- Decoded audio is large (about 11 MB per minute), so at most two decoded chunks are scheduled ahead. The rest wait encoded, and played chunks are let go.
- When `done` has arrived and the last chunk has finished playing, close the `AudioContext`, close the port and remove the icon.
- If a chunk can't be decoded: stop and show "Couldn't play the audio the server sent. Try another audio format in settings."

**Autoplay:** the page normally has user activation from the mouse or keyboard used to select the text, so the `AudioContext` can start. If it is still `suspended` after `resume()`, the icon shows a play symbol with the tooltip "Click to start reading". That click resumes the audio. After that, clicking means stop again.

### Speaker icon **(user)**

- A small round button (about 40 px) in a shadow root, `position: fixed`, bottom-left, 16 px from the edges, `z-index: 2147483647`, `:host { all: initial }`. Bottom-left keeps it clear of the Explain panel, which opens bottom-right. It does not move on scroll and can't be dragged.
- It lives in the same content script as the panel, as a second `createShadowRootUi` with its own name, mounted outside `<body>` like the panel. It is independent of the panel: both can be open.
- States:
  - **Loading** (until the first chunk plays): speaker icon with a pulse or spinner. Tooltip and `aria-label`: "Preparing audio. Click to cancel."
  - **Playing:** speaker icon. Tooltip and `aria-label`: "Stop reading".
  - **Blocked by autoplay:** play symbol, as above.
  - **Error:** the button grows into a small pill with the message, plus an "Open settings" link for setting errors (the same `openOptions` message the panel uses). It closes when clicked or after 8 seconds.
- Clicking the icon in the loading or playing state **(user)**: stop everything (send `stop`, disconnect the port, close the `AudioContext`) and remove the icon. No pause.
- Without a click, the whole selection plays and the icon goes away at the end **(user)**.
- Choosing Read this again while audio plays stops the old audio and starts the new selection (remount, like the panel).
- Colours follow `prefers-color-scheme`. Icons are inline SVG. No new dependency.

### Errors

Reuse `LlmError` and the existing kinds. Add two kinds: `not_set_up`, and `bad_audio` for "no audio" and "decoding fails". Messages that differ from chat:

| Condition | Message |
|---|---|
| TTS base URL empty | Read this isn't set up yet. Open settings to add a text-to-speech endpoint. |
| 404 on `/audio/speech`, not about the model | This server has no text-to-speech endpoint ({baseUrl}/audio/speech). Check the base URL, or use a server with a TTS model. |
| 400 or 404 mentioning the model | Model "{model}" not found. Choose a TTS model in settings. |
| 400 mentioning length, characters or tokens | The text is too long for the TTS model. Lower "Max characters per request" in settings. |
| 200 with a JSON body | The server didn't send audio. Check that the model is a TTS model. |
| Decoding fails | Couldn't play the audio the server sent. Try another audio format in settings. |

Unreachable, auth, permission and other server errors use the current messages. The existing chat error mapping must not change.

Every error except the generic `server` kind and `aborted` points to settings and shows "Open settings". The "no text to read" error uses the `server` kind, so it shows no link. Restricted pages show the toolbar badge, as Explain does now.

### Manifest

No new permissions. `activeTab`, `scripting` and the existing host permissions cover it. Firefox's `data_collection_permissions` already declares `websiteContent`, which covers the selected text.

### Documentation and builds

- README: a Read this section, how to set it up, which servers serve `/audio/speech` (oMLX and LiteLLM yes, `llama-server` no), the submenu note, and that with LiteLLM the selected text goes to whatever backend the alias points to.
- Run `npm run build` and `npm run build:firefox` and include the `.output/` changes, as the repo does now.

## 5. Testing

**Unit tests (Vitest), following the existing tests:**

- `chunk`: empty text; short text gives one chunk; sentences are grouped under the limit; a long sentence is cut at a space; CJK without spaces is cut at the limit; punctuation-only chunks are dropped; line breaks split sentences.
- TTS settings: defaults, loading with wrong types, validation (empty base URL is valid, bad URL, speed range, chunk size).
- Messages: guards for `read` and the `tts` port messages.
- Base64 encode and decode round trip.
- Request body: `voice` and `instructions` left out when empty, included when set.
- Errors: the TTS 404, model and length messages; chat messages unchanged.

**Manual checks, in Chrome and Firefox:**

- oMLX with a TTS model, and LiteLLM if available. `llama-server` gives the "no text-to-speech endpoint" error.
- Not set up: the error with Open settings.
- Copy from Explain endpoint, then pick a model, Play test sound, Save.
- A strict-CSP page (GitHub), a long Wikipedia selection (several chunks, plays to the end), a one-word selection, CJK text.
- Click the icon while loading and while playing: audio stops at once and the server stops generating.
- Read this again while playing. Read this with the Explain panel open, and Explain this while audio plays.
- Restricted page: the badge.
- Autoplay blocked state, if it can be produced.
- The menu shows both items under the submenu after a browser restart.

## 6. Left to the builder

- File and component names (for example `Reader.svelte`, `lib/tts.ts`), and how the TTS settings type is structured in `lib/settings.ts`.
- The exact look of the icon and its states, within the rules above.
- The exact patterns used to recognise the model and length errors.
- How the Options page code is split, as long as the layout above is kept.
- Whether to bump the version. Only needed for a Firefox release.
