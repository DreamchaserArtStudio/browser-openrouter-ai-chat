# Dark Chat

A local-first interactive AI roleplay and storytelling web application powered by the **OpenRouter API**, built with React, TypeScript, Vite, Tailwind CSS v4, and IndexedDB (via Dexie). Designed primarily for writers to explore characters, test new plot ideas, and overcome writer's block—with all characters, stories, messages, personas, custom models, and settings stored locally in the user's browser.

> **Vibe Coding Disclaimer:** This project was vibe coded using **Gemini** and **Google AI Studio**. Please review and test any changes carefully when adapting or deploying it.

* **Live Hosted Demo:** <https://ashthedreamchaser.com/dark-chat/>
* **GitHub Repository:** <https://github.com/DreamchaserArtStudio/browser-openrouter-ai-chat>

---

## Features

* **Roleplay Commands, Dictation & Streaming Replies:** Real-time streaming responses with prominent **Regenerate** and **Edit** controls (plus compact icon-only **Copy** and **Fork** actions), `/i` inner thoughts, `/e` in-world events, suggested replies with an Edit-to-composer option (alongside direct send), and an optional browser Web Speech API dictation toggle on the left of the composer (hidden when unsupported).
* **Multi-Character & Branching Workflows:** Centered, mobile-friendly **Characters** modal (touch-first scrolling with hidden scrollbars on mobile/tablet) with 3-line cards (name + style pill, persona, story state/turn count), search, duplication, large edit/card-open controls, and conversation forking from any message to test alternate plot directions.
* **Library & Incremental Story Generation:** Dedicated in-app **Library** hub replacing automatic file exports—supports incremental story generation from your roleplay chats, rolling summaries, and in-app editing with `isEdited` tracking.
* **Story Journal & Persistent Memories:** Combines a sliding context window, persistent memories, and a rolling **Story Journal** (with strict `FIELD_LIMITS`: 1200 chars for History, 2000 for Story Journal) to keep long scenes coherent.
* **Player Personas:** Centered **My Personas** modal with persona cloning/duplication, a "Start from existing persona" picker on new presets, auto-growing textareas without inner scrollbars, default persona selection, and per-character assignments.
* **Chat Styles & Per-Style Models:** Switch between `Casual`, `Romance`, `Story`, and `Dark` styles, each with its own customizable prompt and model routing—plus a dedicated **Story Generation Model** and **Summary Model** in **Models**.
* **Local-First Browser Storage:** Uses Dexie (IndexedDB, including a `stories` table) and `localStorage` so stories, characters, personas, and settings persist in the browser with no backend server required.
* **Import & Export:** Full JSON backups (including `stories` with backward compatibility for older backups), character-with-chats exports and selective imports (including associated stories, while keeping setup-only imports story-free), and transcript exports.
* **Prompt Caching Support:** Orders system prompt blocks from least mutable to most mutable, supports sticky per-character `session_id` routing, and includes explicit `cache_control` breakpoints.

---

## Menu Structure

* **Character Sheet** (centered modal)
* **My Personas** (centered modal)
* **Library**
* **Journal**
* **Settings**
* **Models**
* **Export / Import**
* **GitHub**

---

## Adding Dark Chat to Your Own Website (Prebuilt Release)

The easiest way to host Dark Chat on your website is using the prebuilt release archive—no Node.js, Vite, or build step required.

1. **Download the latest release zip:** Go to [GitHub Releases](https://github.com/DreamchaserArtStudio/browser-openrouter-ai-chat/releases) and download the latest `.zip` file containing the prebuilt `dist` files (e.g. `dark-chat-vX.Y.Z-dist.zip`).
2. **Extract the contents:** Unzip the archive on your computer. You will see `index.html`, an `assets/` folder, and any static files directly inside.
3. **Upload to your hosting folder:** Upload those extracted files directly into your target folder on your web server (for example, `/dark-chat/` so it is served at `https://yourdomain.com/dark-chat/`).
4. **Serve over HTTPS:** Make sure your site uses HTTPS, which is required for reliable IndexedDB/Dexie storage and optional Web Speech API voice dictation.
5. **Link or embed:** Link directly to your hosted folder or embed it via an `<iframe>`. Each visitor adds their own OpenRouter API key in **Models**, and all characters, chats, personas, and Library stories stay local to their browser.

---

## Running Locally & Building from Source

If you want to modify the code, customize the theme, or build the bundle yourself:

1. **Clone the repository:**
   ```bash
   git clone https://github.com/DreamchaserArtStudio/browser-openrouter-ai-chat.git
   cd browser-openrouter-ai-chat
   ```
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Start the development server:**
   ```bash
   npm run dev
   ```
4. **Build for production:**
   ```bash
   npm run build
   ```
   *(If hosting on a custom subpath, check `base` in `vite.config.ts`—e.g. `base: '/dark-chat/'`—before running `npm run build`.)*
5. **Run tests (optional):** Run `npm test` for the offline Vitest suite (see [Testing](#testing) below).
6. **Connect OpenRouter:** Open the app, complete persona setup, and add your OpenRouter API key (`sk-or-v1-...`) in **Models** (stored locally in your browser).

---

## Testing

All tests run completely offline—OpenRouter requests are mocked or aborted, and Dexie runs against `fake-indexeddb` in unit/integration tests.

### Running Tests

* **Unit, integration & interaction tests (Vitest):**
  ```bash
  npm test
  ```
  For watch mode while editing:
  ```bash
  npm run test:watch
  ```
* **Mobile E2E smoke test (Playwright):**
  ```bash
  npm run build
  npm run test:e2e
  ```
  If Chromium is not yet installed on your machine or Codespace, install it first with:
  ```bash
  npx playwright install chromium
  ```
  In CI/Codespaces or containers with a preinstalled Chromium binary, set `PLAYWRIGHT_EXECUTABLE_PATH` to point Playwright at that executable.

### What the Test Suite Covers

* **Unit & parser tests (`src/test/unit.test.ts`):** `FIELD_LIMITS` (History: `1200`, Story Journal: `2000`), story delimiter stripping (`<<<SUMMARY>>>` / `<<<END_STORY>>>` / typoed tags) and summary capping, `/i` and `/e` command parsing, dictation spacing and error mapping, prompt block ordering, `session_id` sticky routing, and `cache_control` breakpoints.
* **Dexie & backup/import integration tests (`src/test/dexie-backup.test.tsx`):** Full JSON backup round-trips (defaulting `isEdited: false`), backward compatibility for legacy backups without `stories`, character-with-chats export/import with slug-only fallback remapping, and setup-only exports/imports leaving `stories` untouched.
* **Component interaction tests (`src/test/interactions.test.tsx`):** Icon-only accessible **Copy**/**Fork** buttons alongside prominent **Regenerate**/**Edit** labels, suggested reply **Edit** (focuses composer without sending) vs. direct card click send, and Web Speech API hidden-when-unsupported behavior plus `abort()` cleanup on chat switch and unmount.
* **Mobile E2E smoke test (`e2e/mobile-smoke.spec.ts`):** Serves the built `dist/` bundle under `/dark-chat/` at `390x844` (via `e2e/serve-dist.mjs`), seeds a long character name and unbroken message token in IndexedDB, aborts live OpenRouter calls, and asserts zero horizontal overflow (`document.documentElement.scrollWidth <= document.documentElement.clientWidth`).

---

## Customization

### 1. Theme & Typography (`src/index.css` & `src/App.css`)

* `src/index.css` imports Tailwind CSS v4 (`@import "tailwindcss";`) and defines `@theme` font tokens (`--font-sans` set to `"Inter"` and `--font-serif` set to `"Lora"`), along with base `body` styles.
* `src/App.css` holds component and layout styles (including mobile/tablet scrollbar-hiding rules for touch-scrolled modals).
* To re-theme the app for your own site, update your tokens in `src/index.css` (`#171717`, `#000000`, `#d5b35e` by default) and component rules in `src/App.css` while keeping `App.tsx` logic intact.

### 2. Default Characters & Setting Presets (JSON Files)

On initial seeding (or when restoring defaults with original characters), the app looks for optional JSON configuration files in the public root (`./`) and falls back to built-in defaults if absent:

* **`default-characters.json`**: Provide an object containing a `characters` array (and optional `customSettingPresets`, plus `exportType: "characters-with-chats"`, `messages`, and `stories` if you want to seed initial chats, journals, or stories).
* **`default-setting-presets.json`**: Provide an array of custom setting presets (or an object with `customSettingPresets` / `settingPresets`), each with `id`, `name`, and `description`.

**Tip — Creating JSON files from a running app:**
Set up your characters, custom setting presets, and (optionally) initial chats/stories in a running instance of Dark Chat, open **Menu → Export / Import → Export**, choose **Export Chosen Characters** (as **Characters + Chats & Journal** or **Character Setups Only**), download the `.json` file, and place it in your hosting folder (or `public/` when building from source) as `default-characters.json` (extracting `customSettingPresets` into `default-setting-presets.json` if you want standalone default setting presets). *Note: API keys are never included in exports.*