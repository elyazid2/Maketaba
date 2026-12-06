# Quran — Ayah & Mushaf Reader

Offline-first Quran reader (React + three.js). Two readers share one position (surah + ayah):

- **Ayah** — one ayah per screen, snap navigation, auto-fit / inner scroll for long ayahs.
- **Mushaf** — Madinah Mushaf, 604 pages × 15 lines, per-page QCF V1 fonts, WebGL page turning (RTL, right-side spine).

## Layout

| Path | Role |
| --- | --- |
| `scripts/build-data.mjs` | Builds `src/data/*` from raw downloads and runs integrity checks |
| `scripts/e2e.mjs` | Acceptance checks (Playwright, headless Chromium) |
| `src/lib/quran.ts` | Metadata, datasets, **editions** registry, font registration and font-source chain |
| `src/lib/pageRenderer.ts` | Mushaf page → canvas (measured, fitted lines; ornaments centred on ink) |
| `src/components/BookReader.tsx` | 3D book engine (two-sided opaque leaf, bend, lighting, shadow, drag) |
| `src/components/ReelsReader.tsx` | Ayah reader, tajweed colouring, memorization |
| `src/lib/arabic.ts` | Diacritic-insensitive search, mutashabihat, recitation diff |
| `src/lib/audio.ts` | Reciter registry and playback with word timings |
| `src/lib/asr.ts` | On-device speech model registry, recorder, transcription |
| `public/fonts/v1/` | 604 Mushaf page fonts (bundled; ~47 MB) |

Adding another riwayah (e.g. Warsh) means registering an edition in `EDITIONS` with its text loader, font and layout data.

## Sources and terms

| Asset | Source | Terms |
| --- | --- | --- |
| QPC Hafs text, Uthmani text, word-by-word, tajweed markup, Mushaf line layout, V1 glyph codes, Alafasy word timings | Quran.com / Quran Foundation API v4 | Quran text © King Fahd Glorious Quran Printing Complex; redistributed unmodified. Check Quran Foundation's API terms before redistributing. |
| KFGQPC Uthmanic Hafs font, QCF V1 page fonts | KFGQPC, via the quran.com-frontend-next repository | Free to use and distribute unmodified per KFGQPC; **confirm the current KFGQPC font licence before shipping a product**. |
| Amiri Quran font | Fontsource / Amiri project | SIL Open Font License 1.1 |
| English translation (Pickthall, 1930) | Tanzil.net | Public domain; Tanzil asks for attribution and a link to tanzil.net |
| Tafsir al-Jalalayn (Arabic) | Tanzil.net | Public domain text; Tanzil attribution |
| Al-Tafsir al-Muyassar (Arabic) | Tanzil.net | © KFGQPC, freely distributed; Tanzil attribution |
| Recitation audio (streamed, not bundled) | verses.quran.com, EveryAyah.com | Per reciter/source |
| Speech models (downloaded on demand) | Hugging Face: ONNX exports of `tarteel-ai/whisper-base-ar-quran` | Apache-2.0 |

Similar-verse (mutashabihat) matching is computed on device from the bundled text; no third-party dataset is used.

## Data notes

- Verse text is assembled from the API's word-level fields. For QPC Hafs it equals the verse-level field for all 6,236 ayahs when whitespace is ignored (12 ayahs differ only in spacing).
- The API's per-word `page_number` is wrong for 361 words; pages are rebuilt from line-number wraps and validated (604 pages, 114 surah headers, 112 basmala lines).
- SHA-256 checksums of both texts are stored at build time and can be re-verified in Settings.
