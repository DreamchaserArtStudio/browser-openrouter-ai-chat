# Dark Chat

A local-first interactive roleplay and storytelling web application powered by the **OpenRouter API**, built with React, TypeScript, Vite, Tailwind CSS v4, and IndexedDB (via Dexie). All characters, messages, personas, custom models, and settings are stored locally in the user's browser.

> **Vibe Coding Disclaimer:** This project was vibe coded using **Gemini** and **Google AI Studio**. Please review and test any changes carefully when adapting or deploying it.

* **Live Hosted Demo:** [https://ashthedreamchaser.com/dark-chat/](https://ashthedreamchaser.com/dark-chat/)
* **Runnable StackBlitz Workspace:** [https://stackblitz.com/edit/browser-openrouter-ai-chat-gfedpqxl?file=src%2FApp.tsx](https://stackblitz.com/edit/browser-openrouter-ai-chat-gfedpqxl?file=src%2FApp.tsx)
* **GitHub Repository:** [https://github.com/MariannaJan/browser-openrouter-ai-chat](https://github.com/MariannaJan/browser-openrouter-ai-chat)

---

## Features

* **Local-First Browser Storage:** Uses Dexie (IndexedDB) and `localStorage` so stories, characters, personas, and settings persist in the browser with no backend server required.
* **Multi-Character & Branching Workflows:** Create, edit, search, duplicate (fresh setup), or fork conversations from any message into a new branch.
* **Player Personas:** Create multiple player personas (name, gender, personality, appearance, background), set a default persona, and assign specific personas per character.
* **Chat Styles & Per-Style Models:** Switch between `Casual`, `Romance`, `Story`, and `Dark` styles, each with its own customizable style prompt and assigned OpenRouter model (including built-in free models and saved custom models / `@preset/...` slugs).
* **Roleplay Commands & Streaming Replies:** Supports real-time streaming responses, inline editing and regeneration of the latest assistant reply, copy-to-clipboard, `/i` for character inner thoughts, `/e` for introducing in-world story events, and optional persona-tailored suggested replies.
* **Story Journal & Persistent Memories:** Combines a sliding context window, up to 3 persistent canon memories per character, and a rolling **Story Journal** (manual or automatic batch updates using a configurable summary model).
* **Prompt Caching Support:** Orders system prompt blocks from least mutable to most mutable, supports sticky per-character session IDs, and includes an explicit `cache_control` (`ephemeral`) toggle.
* **Import & Export:** Export full JSON backups, selected characters (with chats/journals or setup-only), or active chat transcripts as `.txt` or `.md`, and import JSON backups or character sets.

---

## Running Locally

1. **Clone the repository:**
   ```bash
   git clone https://github.com/MariannaJan/browser-openrouter-ai-chat.git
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
5. **Connect OpenRouter:** Open the app, complete persona setup, and add your OpenRouter API key (`sk-or-v1-...`) in **Models** (stored locally in your browser).

---

## Customization

### 1. Theme & Typography (`src/index.css` & `src/App.css`)

* `src/index.css` imports Tailwind CSS v4 (`@import "tailwindcss";`) and defines `@theme` font tokens (`--font-sans` set to `"Inter"` and `--font-serif` set to `"Lora"`), along with base `body` styles.
* `src/App.css` holds component and layout styles.
* To re-theme the app for your own site, update your `@theme` color/font tokens in `src/index.css` and component rules in `src/App.css` while keeping `App.tsx` logic intact.

### 2. Default Characters & Setting Presets (JSON Files)

On initial seeding (or when restoring defaults with original characters), the app looks for optional JSON configuration files in the public root (`./`) and falls back to built-in defaults if absent:

* **`default-characters.json`**: Provide an object containing a `characters` array (and optional `customSettingPresets`, plus `exportType: "characters-with-chats"` and `messages` if you want to seed initial chats/journals).
* **`default-setting-presets.json`**: Provide an array of custom setting presets (or an object with `customSettingPresets` / `settingPresets`), each with `id`, `name`, and `description`.

**Tip — Creating JSON files from a running app:**
Set up your characters, custom setting presets, and (optionally) initial chats in a running instance of Dark Chat, open **Menu → Export / Import → Export**, choose **Export Chosen Characters** (as **Characters + Chats & Journal** or **Character Setups Only**), download the `.json` file, and place it in your project's public/static directory as `default-characters.json` (extracting `customSettingPresets` into `default-setting-presets.json` if you want standalone default setting presets). *Note: API keys are never included in exports.*

---

## Adding Dark Chat to Your Own Website

Because Dark Chat is a client-side Vite/React single-page app with zero backend requirement, you can host it on a subpath (such as `/dark-chat/`) or embed it:

1. **Configure the base path (for subpath hosting):** In `vite.config.ts`, set `base: '/dark-chat/'` (or your target subpath) so relative assets and `./default-characters.json` / `./default-setting-presets.json` resolve properly under that path.
2. **Build the static bundle:** Run `npm run build` to generate the production files (typically in `dist/`).
3. **Deploy to your web server:** Upload the built files to your target folder (for example, `https://yourdomain.com/dark-chat/`) over HTTPS.
4. **Embed or link:** Link directly to your hosted route or embed it via an `<iframe>` on a page of your site. Keep in mind that users supply their own OpenRouter API keys in their browser, and stories stay in each visitor's local browser storage.