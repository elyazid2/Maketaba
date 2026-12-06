// Arabic text utilities: diacritic-insensitive normalisation, search, mutashabihat (similar phrases), recitation diff.
import { data, TOTAL } from './quran';

const MARKS = /[\u0610-\u061A\u064B-\u065F\u06D6-\u06ED\u0640\u200B-\u200F\u00A0\u08D3-\u08FF]/g;
/** Strip harakat/Quranic marks and unify letter variants. `dagger` controls how superscript alef (ٰ) is treated. */
export function normalize(s: string, dagger: '' | 'ا' = ''): string {
  return s
    .replace(/\u0670/g, dagger)
    .replace(MARKS, '')
    .replace(/[ٱأإآٲٳ]/g, 'ا').replace(/[ىۍێیي]/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ء/g, '')
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
export const hasArabic = (s: string) => /[\u0621-\u064A]/.test(s);

interface Index { a: string[]; b: string[]; c: string[] }
let index: Promise<Index> | undefined;
export function searchIndex() {
  return (index ??= data.uthmani().then((d) => ({
    a: d.u.map((t) => normalize(t)),         // Uthmani, dagger alef dropped  (الرحمن)
    b: d.u.map((t) => normalize(t, 'ا')),    // Uthmani, dagger alef as alef  (العالمين)
    c: d.im.map((t) => normalize(t)),        // modern (imla'i) spelling as a search aid
  })));
}
export interface Hit { v: number; words: Set<string> }
export async function search(q: string, limit = 300): Promise<{ hits: Hit[]; total: number; arabic: boolean }> {
  q = q.trim(); const hits: Hit[] = []; let total = 0;
  if (!q) return { hits, total, arabic: false };
  if (hasArabic(q)) {
    const ix = await searchIndex(); const n = normalize(q); const n2 = normalize(q, 'ا');
    if (!n) return { hits, total, arabic: true };
    const words = new Set(n.split(' ').concat(n2.split(' ')));
    for (let v = 0; v < TOTAL; v++) {
      if (ix.a[v].includes(n) || ix.b[v].includes(n) || ix.c[v].includes(n) || (n2 !== n && (ix.a[v].includes(n2) || ix.b[v].includes(n2)))) { total++; if (hits.length < limit) hits.push({ v, words }); }
    }
    return { hits, total, arabic: true };
  }
  const tr = await data.pickthall(); const lq = q.toLowerCase(); const words = new Set(lq.split(/\s+/));
  for (let v = 0; v < TOTAL; v++) if (tr[v].toLowerCase().includes(lq)) { total++; if (hits.length < limit) hits.push({ v, words }); }
  return { hits, total, arabic: false };
}

// ---------- mutashabihat: verses sharing word n-grams (computed locally from the bundled text) ----------
let gram: Promise<{ words: string[][]; map: Map<string, number[]> }> | undefined;
function gramIndex() {
  return (gram ??= data.uthmani().then((d) => {
    // one entry per display word (same segmentation as the readers), so match flags line up with rendered words
    const words = d.u.map((t, v) => { const toks = t.split(' '), g = d.g[v]; let ws = toks; if (g) { ws = []; let p = 0; for (const c of g) { ws.push(toks.slice(p, p + c).join(' ')); p += c; } } return ws.map((w) => normalize(w).replace(/ /g, '')); });
    const map = new Map<string, number[]>();
    words.forEach((w, v) => { for (let i = 0; i + 3 <= w.length; i++) { const k = w[i] + ' ' + w[i + 1] + ' ' + w[i + 2]; const l = map.get(k); if (l) { if (l[l.length - 1] !== v) l.push(v); } else map.set(k, [v]); } });
    return { words, map };
  }));
}
export interface Similar { v: number; run: number; shared: boolean[]; coverage: number }
export async function similarVerses(v: number, limit = 24): Promise<{ list: Similar[]; own: boolean[] }> {
  const { words, map } = await gramIndex(); const w = words[v]; const counts = new Map<number, number>();
  for (let i = 0; i + 3 <= w.length; i++) { const l = map.get(w[i] + ' ' + w[i + 1] + ' ' + w[i + 2]); if (l && l.length < 400) for (const o of l) if (o !== v) counts.set(o, (counts.get(o) || 0) + 1); }
  const own = new Array(w.length).fill(false); const list: Similar[] = [];
  const cands = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 150);
  for (const [o] of cands) {
    const x = words[o]; const shared = new Array(x.length).fill(false); let best = 0; const mine: number[] = [];
    // longest common contiguous word runs (DP)
    let prev = new Uint16Array(x.length + 1);
    for (let i = 1; i <= w.length; i++) {
      const cur = new Uint16Array(x.length + 1);
      for (let j = 1; j <= x.length; j++) if (w[i - 1] && w[i - 1] === x[j - 1]) {
        cur[j] = prev[j - 1] + 1; if (cur[j] > best) best = cur[j];
        if (cur[j] >= 3) { for (let k = 0; k < cur[j]; k++) { shared[j - 1 - k] = true; mine.push(i - 1 - k); } }
      }
      prev = cur;
    }
    if (best >= 3) { mine.forEach((i) => (own[i] = true)); list.push({ v: o, run: best, shared, coverage: shared.filter(Boolean).length / Math.max(x.length, w.length) }); }
  }
  list.sort((a, b) => b.coverage - a.coverage || b.run - a.run);
  return { list: list.slice(0, limit), own };
}

// ---------- recitation check: word-level alignment of what was heard against the expected ayah(s) ----------
export type WordStatus = 'ok' | 'close' | 'wrong' | 'missed';
export interface DiffWord { expected: string; status: WordStatus; heard?: string }
export interface DiffResult { words: DiffWord[]; extra: { after: number; heard: string }[]; accuracy: number }
function lev(a: string, b: string) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
/** `expected` are display words (any encoding); comparison is letter-level and diacritic-insensitive. */
export function diffRecitation(expected: string[], heardText: string): DiffResult {
  const en = expected.map((w) => normalize(w).replace(/\s/g, '')); const en2 = expected.map((w) => normalize(w, 'ا').replace(/\s/g, ''));
  const heardRaw = heardText.split(/\s+/).filter((w) => hasArabic(w)); const hn = heardRaw.map((w) => normalize(w).replace(/\s/g, ''));
  const hn2 = heardRaw.map((w) => normalize(w, 'ا').replace(/\s/g, ''));
  const cost = (i: number, j: number) => {
    if (en[i] === hn[j] || en2[i] === hn[j] || en[i] === hn2[j] || en2[i] === hn2[j]) return 0;
    const d = Math.min(lev(en[i], hn[j]), lev(en2[i], hn2[j])); const L = Math.max(en[i].length, hn[j].length, 1);
    return d / L <= 0.34 ? 0.6 : 1.2;
  };
  const m = en.length, n = hn.length; const D: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) D[i][0] = i; for (let j = 1; j <= n; j++) D[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + cost(i - 1, j - 1));
  const words: DiffWord[] = new Array(m); const extra: { after: number; heard: string }[] = [];
  let i = m, j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && Math.abs(D[i][j] - (D[i - 1][j - 1] + cost(i - 1, j - 1))) < 1e-9) {
      const c = cost(i - 1, j - 1);
      words[i - 1] = { expected: expected[i - 1], status: c === 0 ? 'ok' : c < 1 ? 'close' : 'wrong', heard: c === 0 ? undefined : heardRaw[j - 1] }; i--; j--;
    } else if (i > 0 && Math.abs(D[i][j] - (D[i - 1][j] + 1)) < 1e-9) { words[i - 1] = { expected: expected[i - 1], status: 'missed' }; i--; }
    else { extra.unshift({ after: i - 1, heard: heardRaw[j - 1] }); j--; }
  }
  const ok = words.filter((w) => w.status === 'ok').length;
  return { words, extra, accuracy: m ? ok / m : 0 };
}
