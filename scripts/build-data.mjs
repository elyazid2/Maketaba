// Builds the bundled, offline Quran datasets from raw downloads in /tmp/raw.
// Sources: Quran.com API v4 (QPC Hafs text, Uthmani text, Madinah Mushaf V1 layout + glyph codes,
// word-by-word, tajweed markup, Alafasy word timings) and Tanzil.net (Pickthall, Jalalayn, Muyassar).
// Output: src/data/*.ts (gzip+base64 JSON payloads) and src/data/meta.json.
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const RAW = process.env.RAW || '/tmp/raw';
const OUT = 'src/data';
fs.mkdirSync(OUT, { recursive: true });
const problems = [];
const note = (m) => { problems.push(m); console.log('  ! ' + m); };

// ---------- load verses (dedupe across pages) ----------
const byId = new Map();
for (let p = 1; p <= 604; p++) {
  const j = JSON.parse(fs.readFileSync(`${RAW}/page-${p}.json`, 'utf8'));
  if (j.pagination.total_pages !== 1) note(`page ${p} paginated`);
  for (const v of j.verses) if (!byId.has(v.id)) byId.set(v.id, v);
}
const verses = [...byId.values()].sort((a, b) => a.id - b.id);
console.log('verses', verses.length);
if (verses.length !== 6236) note('verse count != 6236');
verses.forEach((v, i) => { if (v.id !== i + 1) note('id gap at ' + i); });

const chapters = JSON.parse(fs.readFileSync(`${RAW}/chapters.json`, 'utf8')).chapters;

// ---------- canonical texts (word-level source data, joined by single spaces) ----------
// QPC Hafs (KFGQPC encoding, includes the ayah-number token) and Uthmani (Tanzil-style encoding).
const qpc = verses.map((v) => v.words.map((w) => w.text_qpc_hafs).join(' '));
const uth = verses.map((v) => v.words.filter((w) => w.char_type_name !== 'end').map((w) => w.text_uthmani).join(' '));
const iml = verses.map((v) => v.text_imlaei_simple);
{
  const nows = (x) => x.replace(/[\s\u00a0]/g, '');
  let exact = 0, lettersSame = 0;
  verses.forEach((v, i) => { if (v.text_qpc_hafs.replace(/\u00a0/g, ' ') === qpc[i]) exact++; if (nows(v.text_qpc_hafs) === nows(qpc[i])) lettersSame++; });
  console.log(`qpc: words-joined vs verse-level field: identical ${exact}/6236, identical ignoring whitespace ${lettersSame}/6236`);
  if (lettersSame !== 6236) note('qpc word/verse letters differ');
}
try {
  const tz = fs.readFileSync(`${RAW}/tanzil-uthmani.txt`, 'utf8').split('\n').filter((l) => /^\d+\|\d+\|/.test(l));
  const bism = tz[0].split('|')[2] + ' ';
  const loose = (x) => x.replace(/[\u0640\s]/g, '');
  let same = 0, sameLoose = 0; const diffs = [];
  tz.forEach((l, i) => {
    const [su, a, ...rest] = l.split('|');
    let t = rest.join('|');
    if (a === '1' && su !== '1' && su !== '9' && t.startsWith(bism)) t = t.slice(bism.length);
    if (t === uth[i]) same++;
    if (loose(t) === loose(uth[i])) sameLoose++; else if (diffs.length < 2) diffs.push([su + ':' + a, t.slice(0, 70), uth[i].slice(0, 70)]);
  });
  console.log(`tanzil.net uthmani cross-check: byte-identical ${same}/6236, identical ignoring tatweel+spacing ${sameLoose}/6236`, JSON.stringify(diffs));
} catch (e) { console.log('tanzil check skipped', e.message); }

// ---------- meta ----------
const surahs = chapters.map((c) => ({
  n: c.id, ar: c.name_arabic, en: c.name_simple, tr: c.translated_name.name,
  ayahs: c.verses_count, place: c.revelation_place, bismillah: c.bismillah_pre,
}));
const surahOffset = []; { let o = 0; for (const s of surahs) { surahOffset.push(o); o += s.ayahs; } }
const juzStart = [], rubStart = [], sajdah = [];
let lastJuz = 0, lastRub = 0;
verses.forEach((v, i) => {
  if (v.juz_number !== lastJuz) { juzStart.push(i); lastJuz = v.juz_number; }
  if (v.rub_el_hizb_number !== lastRub) { rubStart.push(i); lastRub = v.rub_el_hizb_number; }
  if (v.sajdah_number) sajdah.push(i);
});
console.log('juz', juzStart.length, 'rub', rubStart.length, 'sajdah', sajdah.length);

// ---------- words / layout ----------
const wc = [];            // words per verse incl. end marker
const codes = [];         // V1 glyph string per word (1 glyph, or 2 when a pause mark is attached), global order
const wordPage = [], wordLine = [];
const wbwT = [], wbwL = [], seg = [];
let multiCode = 0, wcMismatch = 0, qpcSplitMismatch = 0;
const groupQ = {}, groupU = {};
verses.forEach((v) => {
  wc.push(v.words.length);
  const nonEnd = v.words.filter((w) => w.char_type_name !== 'end');
  if (v.words[v.words.length - 1].char_type_name !== 'end' || nonEnd.length !== v.words.length - 1) note('end marker anomaly ' + v.verse_key);
  {
    // words that contain an inner space (e.g. "۞ وَإِذِ", "رَيْبَ ۛ"): record tokens-per-word so the UI can regroup exactly
    const vi = wc.length - 1;
    const gq = v.words.map((w) => w.text_qpc_hafs.split(' ').length);
    const gu = nonEnd.map((w) => w.text_uthmani.split(' ').length);
    if (gq.some((x) => x !== 1)) groupQ[vi] = gq;
    if (gu.some((x) => x !== 1)) groupU[vi] = gu;
    const regroup = (text, g, n) => { const t = text.split(' '); if (!g) return t; const o = []; let k = 0; for (const c of g) { o.push(t.slice(k, k + c).join(' ')); k += c; } return o; };
    const rq = regroup(qpc[vi], groupQ[vi]), ru = regroup(uth[vi], groupU[vi]);
    if (rq.length !== v.words.length || rq.some((x, k) => x !== v.words[k].text_qpc_hafs)) qpcSplitMismatch++;
    if (ru.length !== nonEnd.length || ru.some((x, k) => x !== nonEnd[k].text_uthmani)) wcMismatch++;
  }
  for (const w of v.words) {
    if (w.code_v1.length !== 1) multiCode++;
    codes.push(w.code_v1);
    wordPage.push(w.page_number); wordLine.push(w.line_number);
  }
  wbwT.push(nonEnd.map((w) => (w.translation?.text || '').replace(/\|/g, '/')).join('|'));
  wbwL.push(nonEnd.map((w) => (w.transliteration?.text || '').replace(/\|/g, '/')).join('|'));
  const s = [];
  for (const g of v.audio?.segments || []) if (g.length >= 4) s.push(g[1] - 1, g[2], g[3]);
  seg.push(s);
});
console.log('words', codes.length, 'two-glyph codes', multiCode, 'uthmani word-grouping mismatches', wcMismatch, 'qpc split mismatches', qpcSplitMismatch);
if (wcMismatch) note('uthmani word grouping mismatch'); if (qpcSplitMismatch) note('qpc split mismatch');
console.log('codes with whitespace:', codes.filter((c) => /\s/.test(c)).length, JSON.stringify(codes.filter((c) => /\s/.test(c)).slice(0, 3).map((c) => [...c].map((x) => x.codePointAt(0).toString(16)))));
for (let i = 0; i < codes.length; i++) codes[i] = codes[i].replace(/\s/g, '');
if (codes.some((c) => c.includes('|') || !c.length)) note('bad glyph code');


// page -> lines
const pages = []; // pages[p-1] = array of line entries: [startWord,count] | ['s',surah] | ['b'] | null
const verseOfWord = []; verses.forEach((v, i) => { for (let k = 0; k < v.words.length; k++) verseOfWord.push(i); });
const firstWordOfVerse = []; { let o = 0; for (const n of wc) { firstWordOfVerse.push(o); o += n; } }
// The API's per-word page_number is wrong for a few verses; rebuild pages from line-number wraps.
{ let pg = 1, prevLine = 0, fixed = 0;
  for (let w = 0; w < codes.length; w++) { if (wordLine[w] < prevLine) pg++; prevLine = wordLine[w]; if (wordPage[w] !== pg) { fixed++; wordPage[w] = pg; } }
  console.log('pages reconstructed:', pg, 'word page tags corrected:', fixed);
  if (pg !== 604) note('page reconstruction != 604');
  let vp = 0; verses.forEach((v, i) => { if (wordPage[firstWordOfVerse[i]] !== v.page_number) vp++; });
  console.log('verses whose first-word page differs from verse.page_number:', vp);
}
for (let p = 1; p <= 604; p++) pages.push(new Array(15).fill(null));
for (let w = 0; w < codes.length; w++) {
  const L = pages[wordPage[w] - 1];
  const ln = wordLine[w] - 1;
  if (!L[ln]) L[ln] = [w, 1];
  else { if (L[ln][0] + L[ln][1] !== w) note(`non-contiguous line p${wordPage[w]} l${ln + 1}`); L[ln][1]++; }
}
// monotonic check + infer header lines from empty slots
let prev = -1;
for (let p = 0; p < 604; p++) for (let l = 0; l < 15; l++) { const e = pages[p][l]; if (e) { if (e[0] <= prev) note(`order p${p + 1} l${l + 1}`); prev = e[0]; } }
let nameCount = 0, bismCount = 0;
const slots = [];
for (let p = 0; p < 604; p++) {
  let last = 14;
  if (p < 2) { last = -1; for (let l = 0; l < 15; l++) if (pages[p][l]) last = l; }
  for (let l = 0; l <= last; l++) slots.push([p, l]);
  if (p < 2) pages[p].length = last + 1;
}
let pendingSurah = 1, pendingStage = 0; // stage 0 -> expect name, 1 -> expect bismillah
for (const [p, l] of slots) {
  const e = pages[p][l];
  if (e) {
    const v = verseOfWord[e[0]];
    const sIdx = surahs.findIndex((s, i) => v >= surahOffset[i] && v < surahOffset[i] + s.ayahs);
    if (e[0] === firstWordOfVerse[surahOffset[sIdx]]) {
      // a surah starts on this line: headers must have been consumed
      const need = surahs[sIdx].bismillah ? 2 : 1;
      if (pendingSurah !== sIdx + 1 || pendingStage !== need) note(`header mismatch before surah ${sIdx + 1} (stage ${pendingStage}/${need})`);
      pendingSurah = sIdx + 2; pendingStage = 0;
    }
    continue;
  }
  if (pendingStage === 0) { pages[p][l] = ['s', pendingSurah]; pendingStage = 1; nameCount++; }
  else if (pendingStage === 1 && surahs[pendingSurah - 1].bismillah) { pages[p][l] = ['b']; pendingStage = 2; bismCount++; }
  else note(`unassigned empty line p${p + 1} l${l + 1}`);
}
console.log('surah-name lines', nameCount, 'bismillah lines', bismCount);
if (nameCount !== 114 || bismCount !== 112) note('header line counts off');

// verse -> page (of first word), page -> first verse
const versePage = verses.map((v, i) => wordPage[firstWordOfVerse[i]]);
const pageFirstVerse = pages.map((L) => { const e = L.find((x) => x && typeof x[0] === 'number'); return verseOfWord[e[0]]; });
surahs.forEach((s, i) => { s.page = versePage[surahOffset[i]]; delete s.bismillah; });

// ---------- tajweed: ranges from quran.com markup, aligned (LCS) onto both bundled texts ----------
const rules = []; const tajQ = [], tajU = [];
const EQ = { '\u0672': '\u0670', '\u0652': '\u06E1', '\u06E1': '\u0652' };
const eq = (a, b) => a === b || EQ[a] === b;
const isMark = (c) => /[\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED]/.test(c || '');
function align(src, tgt) {
  const n = src.length, m = tgt.length, map = new Int32Array(n).fill(-1);
  if (src === tgt) { for (let i = 0; i < n; i++) map[i] = i; return map; }
  const W = m + 1, T = new Uint16Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    T[i * W + j] = eq(src[i], tgt[j]) ? T[(i + 1) * W + j + 1] + 1 : Math.max(T[(i + 1) * W + j], T[i * W + j + 1]);
  let i = 0, j = 0;
  while (i < n && j < m) { if (eq(src[i], tgt[j])) { map[i] = j; i++; j++; } else if (T[(i + 1) * W + j] >= T[i * W + j + 1]) i++; else j++; }
  return map;
}
function mapRanges(r, src, tgt) {
  const map = align(src, tgt), out = [];
  for (let k = 0; k < r.length; k += 3) {
    let lo = -1, hi = -1;
    for (let x = r[k]; x < r[k + 1]; x++) if (map[x] >= 0) { if (lo < 0) lo = map[x]; hi = map[x]; }
    if (lo < 0) continue;
    hi++;
    if (!isMark(src[r[k + 1]])) while (hi < tgt.length && isMark(tgt[hi])) hi++;
    if (out.length && lo < out[out.length - 2]) lo = out[out.length - 2];
    if (hi > lo) out.push(lo, hi, r[k + 2]);
  }
  return out;
}
let tajRanges = 0, tajKeptQ = 0, tajKeptU = 0;
verses.forEach((v, vi) => {
  let plain = ''; const r = [];
  const re = /<tajweed class=([a-z_]+)>(.*?)<\/tajweed>|<span class=end>.*?<\/span>|([^<]+)/g;
  let m;
  while ((m = re.exec(v.text_uthmani_tajweed))) {
    if (m[1]) { let k = rules.indexOf(m[1]); if (k < 0) k = rules.push(m[1]) - 1; r.push(plain.length, plain.length + m[2].length, k); plain += m[2]; }
    else if (m[3]) plain += m[3];
  }
  const q = mapRanges(r, plain, qpc[vi]), u = mapRanges(r, plain, uth[vi]);
  tajRanges += r.length / 3; tajKeptQ += q.length / 3; tajKeptU += u.length / 3;
  tajQ.push(q); tajU.push(u);
});
console.log(`tajweed ranges ${tajRanges}; mapped onto qpc ${tajKeptQ}, onto uthmani ${tajKeptU}; rules: ${rules.join(',')}`);

// ---------- translations / tafsir (Tanzil format s|a|text) ----------
function tanzil(file) {
  const lines = fs.readFileSync(`${RAW}/${file}`, 'utf8').split('\n').filter((l) => /^\d+\|\d+\|/.test(l));
  if (lines.length !== 6236) note(`${file}: ${lines.length} lines`);
  return lines.map((l) => l.split('|').slice(2).join('|').trim());
}
const pickthall = tanzil('en.pickthall.txt');
const jalalayn = tanzil('ar.jalalayn.txt');
const muyassar = tanzil('ar.muyassar.txt');

// ---------- write ----------
const sha = (arr) => crypto.createHash('sha256').update(arr.join('\n'), 'utf8').digest('hex');
function pack(name, obj) {
  const b64 = zlib.gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'), { level: 9 }).toString('base64');
  fs.writeFileSync(`${OUT}/${name}.ts`, `// generated by scripts/build-data.mjs — gzip+base64 JSON\nexport default "${b64}";\n`);
  console.log(`  ${name}.ts ${(b64.length / 1024).toFixed(0)} KB`);
}
pack('qpc', { t: qpc, g: groupQ });
pack('uthmani', { u: uth, im: iml, g: groupU });
pack('tajweed', { rules, q: tajQ, u: tajU });
pack('layout', { codes: codes.join('|'), wc, pages });
pack('wbw', { t: wbwT, l: wbwL });
pack('segments', seg);
pack('pickthall', pickthall);
pack('jalalayn', jalalayn);
pack('muyassar', muyassar);
fs.writeFileSync(`${OUT}/meta.json`, JSON.stringify({
  surahs, juzStart, rubStart, sajdah, versePage, pageFirstVerse,
  sha256: { qpc: sha(qpc), uthmani: sha(uth) },
  built: new Date().toISOString().slice(0, 10),
}));
console.log('meta.json', (fs.statSync(`${OUT}/meta.json`).size / 1024).toFixed(0), 'KB');
console.log(problems.length ? `PROBLEMS: ${problems.length}` : 'ALL CHECKS PASSED');
console.log('sample 2:255 qpc:', qpc[surahOffset[1] + 254].slice(0, 60));
console.log('page 1 lines', JSON.stringify(pages[0]), 'page 2', JSON.stringify(pages[1]), 'page 604', JSON.stringify(pages[603]));
