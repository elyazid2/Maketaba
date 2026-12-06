# Quran — native macOS app (Tauri v2)

This is the existing offline Quran web app wrapped in a Tauri v2 shell. The web app itself is unchanged apart from a relative-path Vite base (`base: "./"`).

Node and Rust were installed into your home directory (not system-wide). In any new shell, run this first:

```bash
export PATH="$HOME/.local/nodejs/bin:$HOME/.cargo/bin:$PATH"
```

## Run in development

```bash
npm install
npm run tauri dev
```

This starts the Vite dev server (`http://localhost:5173`) and opens a debug Tauri window.

## Build

```bash
npm install
npm run tauri build
```

Build output:

```
src-tauri/target/release/bundle/macos/Quran.app
```

A copy is also installed at `~/Applications/Quran.app`.

Because the `.app` is **ad-hoc signed** (no Apple Developer account), macOS Gatekeeper may refuse the first launch. If that happens, right-click the app and choose **Open**, then confirm **Open** in the dialog. After that it launches normally.

## Offline notes

- Quran fonts (KFGQPC Uthmanic Hafs, Amiri Quran, QCF page fonts) are bundled locally in `dist/`.
- A strict Content Security Policy blocks remote scripts, fonts, media and network calls. Streamed recitation audio and the on-device speech-model download are therefore unavailable offline; those features were already network-dependent in the web app.

## Layout

- `index.html`, `src/`, `public/` — original web app (untouched).
- `dist/` — Vite build output consumed by Tauri (regenerated on build).
- `src-tauri/` — Tauri v2 shell, window/CSP/bundle config, icons, and `Info.plist` with the microphone permission.
- `app-icon.png`, `scripts/make-icon.py` — source icon and its generator.
