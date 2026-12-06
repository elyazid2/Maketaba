// Quran metadata, bundled datasets (gzip+base64, inflated on demand), editions and font registration.
// Everything here works offline: data and core fonts are inlined in the app bundle.
import { useEffect, useState } from 'react';
import meta from '../data/meta.json';
// @ts-ignore vite inline asset
import hafsUrl from '../assets/fonts/UthmanicHafs1Ver18.woff2?inline';
// @ts-ignore vite inline asset
import amiriUrl from '../assets/fonts/AmiriQuran.woff2?inline';
// @ts-ignore vite inline asset
import p1Url from '../assets/fonts/p1.woff2?inline';

export interface Surah { n: number; ar: string; en: string; tr: string; ayahs: number; place: string; page: number }
export const M = meta as unknown as {
  surahs: Surah[]; juzStart: number[]; rubStart: number[]; sajdah: number[];
  versePage: number[]; pageFirstVerse: number[]; sha256: { qpc: string; uthmani: string }; built: string;
};
export const SURAHS = M.surahs;
export const TOTAL = 6236;
export const PAGES = 604;
export const OFFSETS: number[] = [];
{ let o = 0; for (const s of SURAHS) { OFFSETS.push(o); o += s.ayahs; } }

function lowerBound(arr: ArrayLike<number>, v: number) { // last index with arr[i] <= v
  let lo = 0, hi = arr.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (arr[mid] <= v) lo = mid; else hi = mid - 1; }
  return lo;
}
export const clampVerse = (i: number) => Math.max(0, Math.min(TOTAL - 1, Math.round(i) || 0));
export const idxOf = (s: number, a: number) => clampVerse(OFFSETS[Math.max(1, Math.min(114, s)) - 1] + Math.max(1, Math.min(SURAHS[Math.max(1, Math.min(114, s)) - 1].ayahs, a)) - 1);
export function refOf(i: number) { const s = lowerBound(OFFSETS, i); return { s: s + 1, a: i - OFFSETS[s] + 1 }; }
export const keyOf = (i: number) => { const r = refOf(i); return `${r.s}:${r.a}`; };
export const pageOf = (i: number) => M.versePage[i];
export const juzOf = (i: number) => lowerBound(M.juzStart, i) + 1;
export function hizbOf(i: number) { const r = lowerBound(M.rubStart, i); return { hizb: (r >> 2) + 1, quarter: r & 3, rub: r }; }
export const arNum = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

// verses that have at least one word on a page
const pageLast: number[] = [];
{ let v = 0; for (let p = 1; p <= PAGES; p++) { while (v + 1 < TOTAL && M.versePage[v + 1] <= p) v++; pageLast.push(v); } }
export const pageVerses = (p: number): [number, number] => [M.pageFirstVerse[p - 1], pageLast[p - 1]];
/** First verse that begins on the page (falls back to the verse continuing onto it). */
export function pageAnchorVerse(p: number) {
  const [a, b] = pageVerses(p);
  for (let v = a; v <= b; v++) if (M.versePage[v] === p) return v;
  return a;
}

// ---------- datasets ----------
async function inflate<T>(b64: string): Promise<T> {
  const bin = atob(b64); const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text()) as T;
}
export interface Loader<T> { (): Promise<T>; peek(): T | undefined }
function lazy<R, T = R>(imp: () => Promise<{ default: string }>, post?: (r: R) => T): Loader<T> {
  let p: Promise<T> | undefined; let v: T | undefined;
  const f = (() => (p ??= imp().then((m) => inflate<R>(m.default)).then((x) => (v = post ? post(x) : (x as unknown as T))))) as Loader<T>;
  f.peek = () => v;
  return f;
}
export type Line = [number, number] | ['s', number] | ['b'];
export interface Layout { codes: string[]; wc: number[]; first: Int32Array; pages: Line[][]; verseOfWord(w: number): number }
type Groups = Record<string, number[]>;
export const data = {
  qpc: lazy<{ t: string[]; g: Groups }>(() => import('../data/qpc')),
  uthmani: lazy<{ u: string[]; im: string[]; g: Groups }>(() => import('../data/uthmani')),
  tajweed: lazy<{ rules: string[]; q: number[][]; u: number[][] }>(() => import('../data/tajweed')),
  layout: lazy<{ codes: string; wc: number[]; pages: Line[][] }, Layout>(() => import('../data/layout'), (r) => {
    const first = new Int32Array(r.wc.length); let o = 0;
    r.wc.forEach((n, i) => { first[i] = o; o += n; });
    return { codes: r.codes.split('|'), wc: r.wc, first, pages: r.pages, verseOfWord: (w) => lowerBound(first, w) };
  }),
  wbw: lazy<{ t: string[]; l: string[] }>(() => import('../data/wbw')),
  segments: lazy<number[][]>(() => import('../data/segments')),
  pickthall: lazy<string[]>(() => import('../data/pickthall')),
  jalalayn: lazy<string[]>(() => import('../data/jalalayn')),
  muyassar: lazy<string[]>(() => import('../data/muyassar')),
};
export function useData<T>(loader: Loader<T>, enabled = true): T | undefined {
  const [v, setV] = useState<T | undefined>(() => loader.peek());
  useEffect(() => { let on = true; if (enabled && !loader.peek()) loader().then((x) => on && setV(x)); else if (enabled) setV(loader.peek()); return () => { on = false; }; }, [loader, enabled]);
  return v;
}

// ---------- editions (modular: add Warsh etc. by registering another edition + data loader) ----------
export type EditionId = 'qpc' | 'uthmani';
export interface Edition { id: EditionId; riwayah: 'hafs' | 'warsh'; label: string; font: string; source: string; load: () => Promise<unknown> }
export const FONT = { hafs: 'UthmanicHafs', amiri: 'AmiriQuran', p1: 'QCF_P1' };
export const EDITIONS: Record<EditionId, Edition> = {
  qpc: { id: 'qpc', riwayah: 'hafs', label: 'KFGQPC Uthmanic Hafs', font: FONT.hafs, source: 'KFGQPC text via Quran.com', load: data.qpc },
  uthmani: { id: 'uthmani', riwayah: 'hafs', label: 'Uthmani · Amiri Quran', font: FONT.amiri, source: 'Tanzil-style Uthmani via Quran.com', load: data.uthmani },
};
export interface VerseWords { text: string; words: string[]; starts: number[]; end: string }
const vwCache = new Map<string, VerseWords>();
/** Words of a verse exactly as in the source, with their character offsets in the verse text. */
export function verseWords(ed: EditionId, i: number): VerseWords | undefined {
  const k = ed + i; const hit = vwCache.get(k); if (hit) return hit;
  let text: string, g: number[] | undefined;
  if (ed === 'qpc') { const d = data.qpc.peek(); if (!d) return; text = d.t[i]; g = d.g[i]; }
  else { const d = data.uthmani.peek(); if (!d) return; text = d.u[i]; g = d.g[i]; }
  const toks = text.split(' '); const words: string[] = [];
  if (g) { let p = 0; for (const c of g) { words.push(toks.slice(p, p + c).join(' ')); p += c; } } else words.push(...toks);
  const starts: number[] = []; let o = 0; for (const w of words) { starts.push(o); o += w.length + 1; }
  let end: string;
  if (ed === 'qpc') { end = words.pop()!; starts.pop(); } else end = '\u06DD' + arNum(refOf(i).a);
  const r = { text, words, starts, end };
  if (vwCache.size > 4000) vwCache.clear();
  vwCache.set(k, r); return r;
}

// ---------- fonts ----------
async function addFace(family: string, src: string | ArrayBuffer) {
  const f = new FontFace(family, typeof src === 'string' ? `url(${src})` : src);
  await f.load(); (document.fonts as any).add(f);
}
let core: Promise<{ hafs: boolean; amiri: boolean }> | undefined;
/** Registers the bundled Quran fonts; resolves only once they are usable (text is never shown before this). */
export function ensureCoreFonts() {
  return (core ??= (async () => {
    const [h, a] = await Promise.all([
      addFace(FONT.hafs, hafsUrl).then(() => true, () => false),
      addFace(FONT.amiri, amiriUrl).then(() => true, () => false),
      addFace(FONT.p1, p1Url).then(() => true, () => false),
    ]);
    return { hafs: h, amiri: a };
  })());
}

// Per-page Madinah Mushaf fonts (QCF V1). Source chain: Cache Storage -> bundled ./fonts/v1 -> CDN (only if not bundled).
const CDN = [
  (p: number) => `https://raw.githubusercontent.com/quran/quran.com-frontend-next/production/public/fonts/quran/hafs/v1/woff2/p${p}.woff2`,
  (p: number) => `https://cdn.jsdelivr.net/gh/quran/quran.com-frontend-next@production/public/fonts/quran/hafs/v1/woff2/p${p}.woff2`,
];
export const fontStats = { bundled: 0, cached: 0, cdn: 0, missing: 0 };
const CACHE = 'mushaf-page-fonts-v1';
const isWoff2 = (b: ArrayBuffer) => b.byteLength > 1000 && new DataView(b).getUint32(0) === 0x774f4632;
async function fetchFont(url: string, ms = 9000): Promise<ArrayBuffer | null> {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
    const r = await fetch(url, { signal: ctl.signal }); clearTimeout(t);
    if (!r.ok) return null; const b = await r.arrayBuffer(); return isWoff2(b) ? b : null;
  } catch { return null; }
}
async function cacheGet(p: number) { try { const c = await caches.open(CACHE); const r = await c.match(`/qcf-v1/p${p}`); if (r) { const b = await r.arrayBuffer(); if (isWoff2(b)) return b; } } catch { /* no cache storage */ } return null; }
async function cachePut(p: number, b: ArrayBuffer) { try { const c = await caches.open(CACHE); await c.put(`/qcf-v1/p${p}`, new Response(b.slice(0), { headers: { 'content-type': 'font/woff2' } })); } catch { /* ignore */ } }
let bundledOk: boolean | undefined;
async function getPageFontBytes(p: number): Promise<{ b: ArrayBuffer; src: keyof typeof fontStats } | null> {
  const c = await cacheGet(p); if (c) return { b: c, src: 'cached' };
  if (bundledOk !== false) {
    const b = await fetchFont(new URL(`fonts/v1/p${p}.woff2`, document.baseURI).href, 6000);
    if (b) { bundledOk = true; return { b, src: 'bundled' }; }
    if (bundledOk === undefined) bundledOk = false;
  }
  if (navigator.onLine !== false) for (const u of CDN) { const b = await fetchFont(u(p)); if (b) { cachePut(p, b); return { b, src: 'cdn' }; } }
  return null;
}
const pageFonts = new Map<number, Promise<string | null>>();
/** Resolves to the font-family for a mushaf page, or null if the per-page font is unavailable (Unicode fallback is used). */
export function ensurePageFont(p: number): Promise<string | null> {
  if (p === 1) return ensureCoreFonts().then(() => FONT.p1);
  let pr = pageFonts.get(p);
  if (!pr) {
    pr = (async () => {
      const got = await getPageFontBytes(p);
      if (!got) { fontStats.missing++; setTimeout(() => pageFonts.delete(p), 15000); return null; }
      try { await addFace(`QCF_P${p}`, got.b); fontStats[got.src]++; return `QCF_P${p}`; }
      catch { fontStats.missing++; setTimeout(() => pageFonts.delete(p), 15000); return null; }
    })();
    pageFonts.set(p, pr);
  }
  return pr;
}
/** Stores every page font in Cache Storage so the Mushaf stays exact with no network at all. */
export async function cacheAllPageFonts(onProgress: (done: number, ok: number) => void, signal?: { stop: boolean }) {
  let done = 0, ok = 0; const queue = Array.from({ length: PAGES - 1 }, (_, i) => i + 2);
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length && !signal?.stop) {
      const p = queue.shift()!; const got = await getPageFontBytes(p);
      if (got) { ok++; if (got.src !== 'cached') await cachePut(p, got.b); }
      onProgress(++done, ok);
    }
  }));
  return { done, ok };
}
export async function sha256Hex(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
