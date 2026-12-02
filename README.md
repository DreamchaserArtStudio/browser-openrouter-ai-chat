#### browser-openrouter-ai-chat

A lightweight, zero-backend AI character chat and interactive story web app powered by [OpenRouter](https://openrouter.ai/) and browser IndexedDB. 

Built with React, TypeScript, Vite, and Tailwind CSS, it compiles into plain static files that you can drop into any existing website (including WordPress subfolders, static hosts, or shared hosting)—with **zero server setup** and **zero server-side data storage**. 

#### Try It Live

* **Live Hosted Example:** [Dark Chat on AshTheDreamChaser](https://ashthedreamchaser.com/dark-chat/)
* **Instant Browser Workspace (StackBlitz):** [Open in StackBlitz](https://stackblitz.com/edit/browser-openrouter-ai-chat?file=README.md)
* **Requirements:** An [OpenRouter API key](https://openrouter.ai/keys) (works with $0 using OpenRouter's :free models, or any paid model/preset).

#### Key Features

* **100% Client-Side & Private (BYOK):** API keys stay in localStorage and all characters, chat logs, journals, and custom models stay inside the user's browser (IndexedDB via Dexie) with automatic navigator.storage.persist() protection.
* **Multiple Character Sheets:** Create, edit, and switch between character profiles with dedicated fields for **Name**, **Gender**, **Personality**, **Appearance**, **Setting**, and **Opening Greeting**.
* **Global User Persona (My Persona):** Define your own character profile so every AI character reacts consistently to your name, gender, personality, and appearance.
* **Rolling Story Journal & Sliding Context Window:** Automatically summarizes older events into a multi-paragraph narrative chronicle while sending only the journal + recent messages (8, 12, 20, or All) to keep token usage low over long conversations.
* **Character Inner Thoughts (✦ /i):** Tap ✦ /i (or type /i [optional focus]) to peek into the character's private first-person thoughts inside a dedicated bubble without interrupting dialogue.
* **Persona-Tailored Suggested Replies:** Generates 2 contrasting next-turn reply options above the input box after each AI response (toggleable in **Settings**; typing overrides them).
* **Rich Roleplay Formatting:** Automatically renders *actions* in muted italics and "dialogue" in **bold** during real-time streaming and in saved history.
* **Custom Model Manager:** Includes built-in :free OpenRouter models plus an IndexedDB-backed model manager to add or remove any OpenRouter model slug or @preset/..., with separate model selection for main chat and journal summaries.
* **Full JSON Backup & Restore:** Export or import (merge/replace) your entire character library, chat history, custom models, persona, and settings as a single .json file.
* **Mobile-First & Installable PWA:** Designed with dynamic viewport sizing (h-dvh), iOS zoom prevention, and PWA manifest/service worker support for **Add to Home Screen** on iOS and Android.

#### Run Locally

1. **Clone the repository:** 

bash

git clone https://github.com/YOUR_USERNAME/browser-openrouter-ai-chat.git
cd browser-openrouter-ai-chat

Używaj kodu z rozwagą.

Skopiuj kod do schowka.
2. **Install dependencies:** 

bash

npm install

Używaj kodu z rozwagą.

Skopiuj kod do schowka.
3. **Start the development server:** 

bash

npm run dev

Używaj kodu z rozwagą.

Skopiuj kod do schowka.
4. Open the local URL shown in your terminal, open **☰ → API KEY**, paste your OpenRouter API key, and start chatting.

#### Host on Your Own Website

Because the app has no backend, you can host it on any web server (Apache/Nginx, cPanel, OVH, Cloudflare Pages, Netlify, Vercel, or GitHub Pages). 

#### Option A: Host on a Root Domain or Subdomain

1. Run the production build: 

bash

npm run build

Używaj kodu z rozwagą.

Skopiuj kod do schowka.
2. Upload the **contents** of the generated dist/ folder to your web root.

#### Option B: Host in a Subfolder (e.g., yourdomain.com/dark-chat/ alongside WordPress)

1. Set base in vite.config.ts to match your target subfolder: 

ts

export default defineConfig({
  base: '/dark-chat/',
  plugins: [react(), tailwindcss()],
});

Używaj kodu z rozwagą.

Skopiuj kod do schowka.
2. Ensure index.html and public/manifest.webmanifest use relative paths (./manifest.webmanifest, ./sw.js, "start_url": "./", "scope": "./").
3. Run npm run build and upload the **contents** of dist/ into your /dark-chat/ directory.
4. *(Apache / WordPress hosts)* Add a .htaccess file inside your /dark-chat/ folder so WordPress rewrite rules do not intercept the app: 

apache

DirectoryIndex index.html
RewriteEngine Off

Używaj kodu z rozwagą.

Skopiuj kod do schowka.

**Note:** Serve the app over **HTTPS** so mobile browsers allow PWA installation and persistent IndexedDB storage. 

#### Tech Stack

* **Framework:** React 19 + TypeScript + Vite
* **Styling:** Tailwind CSS v4 (@tailwindcss/vite)
* **Local Database:** [Dexie.js](https://dexie.org/) (IndexedDB)
* **LLM API:** [OpenRouter Chat Completions API](https://openrouter.ai/docs) (client-side SSE streaming)

#### License

MIT — feel free to fork, customize, and embed it into your own projects.