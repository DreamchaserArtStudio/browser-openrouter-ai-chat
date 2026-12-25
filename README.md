# Dark Chat

A local-first interactive roleplay and storytelling web application powered by the **OpenRouter API**, built with React, TypeScript, Vite, Tailwind CSS v4, and IndexedDB (via Dexie). All characters, stories, messages, personas, custom models, and settings are stored locally in the user's browser.

> **Vibe Coding Disclaimer:** This project was vibe coded using **Gemini** and **Google AI Studio**. Please review and test any changes carefully when adapting or deploying it.

* **Live Hosted Demo:** <https://ashthedreamchaser.com/dark-chat/>

* **GitHub Repository:** <https://github.com/DreamchaserArtStudio/browser-openrouter-ai-chat>

## Features

* **Local-First Browser Storage & Library:** Uses Dexie (IndexedDB, including a `stories` table) and `localStorage` so stories, characters, personas, and settings persist in the browser with no backend server required.

* **Library & Incremental Story Generation:** Dedicated in-app **Library** hub replacing automatic file exports—supports incremental story generation, rolling summaries, and in-app editing with `isEdited` tracking.

* **Multi-Character & Branching Workflows:** Centered mobile-friendly **Characters** modal (touch-first scrolling with hidden scrollbars on mobile/tablet) with 3-line cards (name + style pill, persona, story state/turn count), search, duplication, large edit/card-open controls, and conversation forking from any message.

* **Player Personas:** Centered **My Personas** modal with persona cloning/duplication, a "Start from existing persona" picker on new presets, auto-growing textareas without inner scrollbars, default persona selection, and per-character assignments.

* **Chat Styles & Per-Style Models:** Switch between `Casual`, `Romance`, `Story`, and `Dark` styles, each with its own customizable prompt and model routing—plus a dedicated **Story Generation Model** and renamed **Summary Model** in **Models**.

* **Roleplay Commands, Dictation & Streaming Replies:** Real-time streaming responses, prominent **Regenerate** and **Edit** controls with compact icon-only **Copy** and **Fork** actions, `/i` inner thoughts, `/e` in-world events, suggested replies with an Edit-to-composer button (alongside direct send), and an optional browser Web Speech API dictation toggle on the left of the composer (hidden when unsupported).

* **Story Journal & Persistent Memories:** Combines a sliding context window, persistent memories, and a rolling **Story Journal** (with strict `FIELD_LIMITS`: 1200 chars for History, 2000 for Story Journal).

* **Prompt Caching Support:** Orders system prompt blocks from least mutable to most mutable, supports sticky per-character `session_id` routing, and includes explicit `cache_control` breakpoints.

* **Import & Export:** Full JSON backups (including `stories` with backward compatibility for older backups), character-with-chats exports and selective imports (including associated stories, while keeping setup-only imports story-free), and transcript exports.

## Menu Structure

* **Character Sheet** (centered modal)

* **My Personas** (centered modal)

* **Library**

* **Journal**

* **Settings**

* **Models**

* **Export / Import**

* **GitHub**

## Running Locally

1. **Clone the repository:**

   ```
   git clone https://github.com/DreamchaserArtStudio/browser-openrouter-ai-chat.git
   cd browser-openrouter-ai-chat
   
   ```

2. **Install dependencies:**

   ```
   npm install
   
   ```

3. **Start the development server:**

   ```
   npm run dev
   
   ```

4. **Build for production:**

   ```
   npm run build
   
   ```

5. **Connect OpenRouter:** Open the app, complete persona setup, and add your OpenRouter API key (`sk-or-v1-...`) in **Models** (stored locally in your browser).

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
Set up your characters, custom setting presets, and (optionally) initial chats/stories in a running instance of Dark Chat, open **Menu → Export / Import → Export**, choose **Export Chosen Characters** (as **Characters + Chats & Journal** or **Character Setups Only**), download the `.json` file, and place it in your project's public/static directory as `default-characters.json` (extracting `customSettingPresets` into `default-setting-presets.json` if you want standalone default setting presets). *Note: API keys are never included in exports.*

## Adding Dark Chat to Your Own Website

Because Dark Chat is a client-side Vite/React single-page app with zero backend requirement, you can host it on a subpath (such as `/dark-chat/`) or embed it without compiling it yourself if you pull a prebuilt release:

1. **Get the bundle (either way):**

   * **Prebuilt release:** Download the latest `dark-chat-vX.Y.Z-dist.zip` (or `.tar.gz` + `SHA256SUMS.txt`) from [GitHub Releases](https://github.com/DreamchaserArtStudio/browser-openrouter-ai-chat/releases) and extract its contents directly into your target folder so `index.html` and `assets/` sit at the root of that folder.

   * **From source:** Set `base: '/dark-chat/'` (or your target subpath) in `vite.config.ts` if needed for relative asset and `./default-*.json` resolution, then run `npm run build` to generate `dist/`.

2. **Deploy over HTTPS:** Upload the files to your target folder (for example, `https://yourdomain.com/dark-chat/`). HTTPS is required for IndexedDB/Dexie reliability and Web Speech API dictation.

3. **Embed or link:** Link directly to your hosted route or embed it via an `<iframe>`. Visitors supply their own OpenRouter API keys in their browser, and all chats, personas, and Library stories remain local to each visitor's browser.