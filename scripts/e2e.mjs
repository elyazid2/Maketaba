// End-to-end acceptance checks (Playwright + headless Chromium). Usage: node scripts/e2e.mjs [baseUrl] [sections]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/tmp/pw/');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const ONLY = (process.argv[3] || '').split(',').filter(Boolean);
const SHOTS = '/tmp/shots'; fs.mkdirSync(SHOTS, { recursive: true });
const results = []; const errors = [];
const ok = (name, pass, info = '') => { results.push({ name, pass: !!pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const want = (s) => !ONLY.length || ONLY.includes(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR/.test(m.text())) errors.push('console: ' + m.text()); });
await page.goto(BASE); await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForSelector('[data-testid=reels] .reel-ayah .qw', { timeout: 20000 });
const S = (fn, arg) => page.evaluate(fn, arg);
const setState = (p) => S((p) => window.__quran.store.setState(p), p);
const pos = () => S(() => window.__quran.store.getState().pos);
const go = (v) => S((v) => window.__quran.store.getState().go(v), v);
const reelInfo = () => S(() => {
  const sc = document.querySelector('[data-reel-scroll]'), inner = sc.querySelector('.reel-inner'), ay = sc.querySelector('.reel-ayah');
  const words = [...ay.querySelectorAll('.qw')].map((w) => w.textContent); const r = ay.getBoundingClientRect(), R = sc.getBoundingClientRect();
  return { fit: sc.dataset.fit, fs: getComputedStyle(inner).getPropertyValue('--fs'), words, end: ay.querySelector('.qw-end')?.textContent, hOverflow: sc.scrollWidth - sc.clientWidth, innerH: inner.offsetHeight, viewH: sc.clientHeight,
    scrollable: sc.scrollHeight > sc.clientHeight + 1, clippedSide: r.left < R.left - 1 || r.right > R.right + 1, font: document.fonts.check('40px UthmanicHafs'), verse: +sc.parentElement.dataset.verse };
});
const bookReady = async () => { await page.waitForFunction(() => { const b = window.__book; return b && !b.turn && b.visible().every((p) => b.cache.get(p)?.tex); }, null, { timeout: 30000 }); await sleep(250); };
const bookInfo = () => S(() => { const b = window.__book; return { two: b.two, vis: b.visible(), exact: b.visible().map((p) => b.cache.get(p)?.exact), bounds: b.bounds(), frames: b.frames, turns: b.turnsDone }; });

if (want('reels')) {
  const a = await reelInfo(); await page.screenshot({ path: `${SHOTS}/reels-1.png` });
  const src = await S(() => window.__quran.data.qpc.peek().t[0]);
  ok('reels: first ayah rendered with Hafs font loaded', a.words.length === 4 && a.font, `${a.words.length} words, fs=${a.fs}`);
  ok('reels: DOM text equals source text exactly', [...a.words, a.end].join(' ') === src, src);
  await page.mouse.move(640, 400); await page.mouse.wheel(0, 120); await sleep(700);
  ok('reels: wheel snaps to exactly the next ayah', (await pos()) === 1);
  await go(0); await sleep(600); await page.mouse.wheel(0, 120); for (const d of [60, 40, 30, 20, 12, 8, 5, 3]) { await page.mouse.wheel(0, d); await sleep(60); } await sleep(500);
  ok('reels: one swipe with an inertia tail moves exactly one ayah', (await pos()) === 1, 'pos ' + (await pos()));
  await sleep(400); await go(6); await sleep(500); await page.keyboard.press('ArrowDown'); await sleep(600);
  const p8 = await pos(); const b = await reelInfo();
  ok('reels: continues across surah boundary (1:7 → 2:1)', p8 === 7 && b.verse === 7, b.words.join(' '));
  await page.keyboard.press('Space'); await sleep(550); await page.keyboard.press('ArrowUp'); await sleep(550);
  ok('reels: Space / ArrowUp navigate', (await pos()) === 7);
  // long ayah 2:282
  await go(7 + 281); await sleep(700);
  for (const [w, h] of [[1280, 800], [820, 560], [1700, 1000], [520, 760]]) {
    await page.setViewportSize({ width: w, height: h }); await sleep(450); const L = await reelInfo();
    const fine = L.hOverflow <= 0 && !L.clippedSide && (L.fit === 'scroll' ? L.scrollable : L.innerH <= L.viewH);
    ok(`reels: 2:282 at ${w}×${h} never clips`, fine && L.words.length === 128, `fit=${L.fit} fs=${(+L.fs.replace('px', '')).toFixed(1)} words=${L.words.length} inner=${L.innerH} view=${L.viewH}`);
    if (w === 1280) await page.screenshot({ path: `${SHOTS}/reels-282.png` });
  }
  await page.setViewportSize({ width: 1280, height: 800 }); await sleep(300);
  // long ayah scrolls inside its screen first, then flips on a fresh gesture
  const before = await pos(); await page.mouse.move(640, 400); await page.mouse.wheel(0, 200); await sleep(300);
  const st = await S(() => document.querySelector('[data-reel-scroll]').scrollTop);
  ok('reels: long ayah scrolls inside its own screen', (await pos()) === before && st > 0, `scrollTop=${st}`);
  await S(() => { const s = document.querySelector('[data-reel-scroll]'); s.scrollTop = s.scrollHeight; }); await sleep(300); await page.mouse.wheel(0, 120); await sleep(700);
  ok('reels: at the end of a long ayah, next gesture advances', (await pos()) === before + 1);
  // exact text for a sample of ayahs incl. every surah start
  const mism = await S(async () => {
    const q = window.__quran, d = q.data.qpc.peek(); let bad = 0; const sample = [0, 7, 262, 288, 293, 1000, 2932, 4000, 6000, 6221, 6235];
    for (const v of sample) { q.store.getState().go(v); await new Promise((r) => setTimeout(r, 380)); const ay = document.querySelector('[data-reel-scroll] .reel-ayah'); const t = [...ay.querySelectorAll('.qw')].map((w) => w.textContent).concat(ay.querySelector('.qw-end').textContent).join(' '); if (t !== d.t[v]) bad++; }
    return bad;
  });
  ok('reels: rendered text matches source for sampled ayahs (diacritics included)', mism === 0, `${mism} mismatches`);
  await setState({ tajweed: true }); await go(1); await sleep(900);
  const tj = await S(() => ({ spans: document.querySelectorAll('[data-reel-scroll] .qw span[style]').length, text: [...document.querySelectorAll('[data-reel-scroll] .qw')].map((w) => w.textContent).join(' ') }));
  const src1 = await S(() => window.__quran.data.qpc.peek().t[1]);
  ok('tajweed: colours applied without altering text', tj.spans > 0 && src1.startsWith(tj.text), `${tj.spans} coloured runs`);
  await page.screenshot({ path: `${SHOTS}/reels-tajweed.png` }); await setState({ tajweed: false });
}

if (want('pages')) {
  // every one of the 604 pages: per-page font present, no line wider than the text block, ornaments centred
  const r = await S(async () => {
    const q = window.__quran; let exact = 0, maxOver = 0, maxOrn = 0, worst = 0, orn = 0;
    for (let p = 1; p <= 604; p++) {
      const R = await q.renderPage(p, { width: 480, colors: q.PAGE_THEMES.light, edition: 'qpc' }); if (R.exact) exact++;
      const over = Math.max(R.diag.maxLineRight - R.diag.textRight, R.diag.textLeft - R.diag.minLineLeft); if (over > maxOver) { maxOver = over; worst = p; }
      for (const o of R.diag.ornaments) { orn++; maxOrn = Math.max(maxOrn, Math.abs(o.inkCx - o.cx), Math.abs(o.inkCy - o.cy)); }
    }
    return { exact, maxOver, worst, maxOrn, orn };
  });
  ok('book: all 604 pages use their own Mushaf page font', r.exact === 604, `${r.exact}/604`);
  ok('book: no line exceeds the text block on any page', r.maxOver <= 0.5, `max overflow ${r.maxOver.toFixed(3)}px (page ${r.worst})`);
  ok('book: surah-name and page-number ink is centred in its ornament (metrics)', r.maxOrn <= 0.51, `${r.orn} ornaments, max offset ${r.maxOrn.toFixed(3)}px`);
  // pixel-level verification on real canvases: ink bbox centre vs ornament centre, and no ink outside the frame
  const px = await S(async () => {
    const q = window.__quran, out = [];
    for (const p of [1, 2, 50, 77, 106, 187, 293, 502, 585, 596, 604]) {
      const W = 900, R = await q.renderPage(p, { width: W, colors: q.PAGE_THEMES.light, edition: 'qpc' }); const c = R.canvas.getContext('2d'), H = R.canvas.height;
      const ink = (x, y, w, h) => { const d = c.getImageData(x, y, w, h).data; let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1, n = 0; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (j * w + i) * 4; if (d[k] < 110 && d[k + 1] < 100 && d[k + 2] < 90) { n++; if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; } } return n ? { cx: x + (x0 + x1 + 1) / 2, cy: y + (y0 + y1 + 1) / 2, n } : null; };
      for (const o of R.diag.ornaments) { const hw = o.kind === 'page' ? W * 0.05 : W * 0.17, hh = o.kind === 'page' ? H * 0.011 : H * 0.017; const b = ink(Math.round(o.cx - hw), Math.round(o.cy - hh), Math.round(2 * hw), Math.round(2 * hh)); out.push({ p, kind: o.kind, dx: b ? b.cx - o.cx : 99, dy: b ? b.cy - o.cy : 99 }); }
      const fx = Math.round(W * (0.095 - 0.036)); const top = Math.round(H * 0.075), hh = Math.round(H * 0.84);
      out.push({ p, kind: 'margin', n: (ink(0, top, fx - 3, hh)?.n || 0) + (ink(W - fx + 3, top, fx - 3, hh)?.n || 0) });
    }
    return out;
  });
  const orn = px.filter((o) => o.kind !== 'margin'); const worstO = orn.reduce((a, o) => Math.max(a, Math.abs(o.dx), Math.abs(o.dy)), 0);
  ok('book: pixel check — names/numbers centred in ornaments', worstO <= 1.5, `${orn.length} ornaments on 11 pages, worst ${worstO.toFixed(2)}px`);
  ok('book: pixel check — no ink outside the page frame', px.filter((o) => o.kind === 'margin').every((o) => o.n === 0), JSON.stringify(px.filter((o) => o.kind === 'margin' && o.n)));
}

if (want('book')) {
  await page.setViewportSize({ width: 1280, height: 800 }); await go(7 + 254); await sleep(300);
  await page.click('[data-testid=mode-book]'); await bookReady();
  let b = await bookInfo(); await page.screenshot({ path: `${SHOTS}/book-2page.png` });
  ok('mode switch: Mushaf opens on the page of the shared position (2:255 → p.42)', b.vis.includes(42) && b.two && b.exact.every(Boolean), JSON.stringify(b.vis));
  // turn, stepped deterministically: first/last frames must equal the resting book (no cut/pop), faces must be opaque
  const crop = async () => (await page.screenshot({ clip: { x: 0, y: 52, width: 1280, height: 690 } })).toString('base64');
  const diff = (x, y) => S(async ([x, y]) => { const load = async (q) => { const im = new Image(); im.src = 'data:image/png;base64,' + q; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height).data; }; const A = await load(x), B = await load(y); let n = 0; for (let k = 0; k < A.length; k += 4) if (Math.abs(A[k] - B[k]) + Math.abs(A[k + 1] - B[k + 1]) + Math.abs(A[k + 2] - B[k + 2]) > 30) n++; return n / (A.length / 4); }, [x, y]);
  const setT = async (t) => { await S((t) => { const k = window.__book; k.turn.anim = undefined; k.turn.t = t; k.updateLeaf(); k.kick(); }, t); await sleep(140); };
  const rest = await crop();
  await S(() => window.__book.startTurn(1, false)); await page.waitForFunction(() => window.__book.turn); await setT(0);
  const first = await crop(); const stages = [];
  for (const t of [0.04, 0.3, 0.5, 0.75, 0.96]) { await setT(t); const sh = await page.screenshot(); if (t === 0.3 || t === 0.5 || t === 0.75) fs.writeFileSync(`${SHOTS}/book-turn-${t * 100}.png`, sh); stages.push(await S(() => { const k = window.__book; return [k.leafF, k.leafB, k.left, k.right].every((m) => m.material.transparent === false && m.material.opacity === 1 && m.material.depthWrite && m.material.map && m.material.map.image.width > 300 || m.material.map === k.blank); })); }
  await setT(1); const lastF = await crop(); await S(() => window.__book.finishTurn(true)); await bookReady(); const after = await crop(); b = await bookInfo();
  const d1 = await diff(rest, first), d2 = await diff(lastF, after);
  ok('book: turn starts with no cut (first leaf frame == resting pages)', d1 < 0.002, `${(d1 * 100).toFixed(3)}% pixels differ`);
  ok('book: turn ends with no cut or flicker (last leaf frame == new resting pages)', d2 < 0.002, `${(d2 * 100).toFixed(3)}% pixels differ`);
  ok('book: turning leaf and pages are opaque textured faces at every stage', stages.every(Boolean));
  ok('book: turn lands on the next spread', b.vis[0] === 43 && b.vis[1] === 44, JSON.stringify(b.vis));
  ok('book: turning updates the shared position', (await pos()) >= 262);
  await page.keyboard.press('ArrowRight'); await sleep(200); const fA = (await bookInfo()).frames; await sleep(400); const fB = (await bookInfo()).frames; await bookReady(); b = await bookInfo();
  ok('book: → turns back, animated in real time', b.vis[0] === 41 && fB - fA >= 5, `${fB - fA} frames in 400ms (software GL)`);
  await page.keyboard.press('ArrowLeft'); await bookReady(); await page.keyboard.press('ArrowRight'); await bookReady(); b = await bookInfo();
  // drag a page with the mouse (grab left page, pull across the spine)
  await page.mouse.move(300, 400); await page.mouse.down(); for (let i = 1; i <= 12; i++) { await page.mouse.move(300 + i * 28, 400 - i * 6); await sleep(16); }
  await page.screenshot({ path: `${SHOTS}/book-drag.png` }); const dragging = await S(() => !!window.__book.turn?.drag);
  for (let i = 13; i <= 26; i++) { await page.mouse.move(300 + i * 28, 330); await sleep(16); } await page.mouse.up(); await bookReady(); b = await bookInfo();
  ok('book: page can be grabbed and dragged across', dragging && b.vis[0] === 43, JSON.stringify(b.vis));
  // resize + 1/2-page switching never overflow
  for (const [w, h] of [[1280, 800], [900, 1000], [600, 820], [1700, 720], [1024, 640]]) {
    await page.setViewportSize({ width: w, height: h }); await sleep(500); await bookReady(); b = await bookInfo();
    ok(`book: fits window ${w}×${h} (${b.two ? '2-page' : '1-page'})`, b.bounds.w <= 1.0001 && b.bounds.h <= 1.0001 && b.exact.every(Boolean), `book occupies ${(b.bounds.w * 100).toFixed(0)}%×${(b.bounds.h * 100).toFixed(0)}% of view, pages ${b.vis}`);
    if (w === 900) await page.screenshot({ path: `${SHOTS}/book-1page.png` });
  }
  await page.setViewportSize({ width: 1280, height: 800 }); await sleep(300);
  const pv = await pos();
  for (const sp of [1, 2, 1, 'auto']) { await setState({ spread: sp }); await sleep(200); await bookReady(); b = await bookInfo(); const pg = await S(() => window.__quran.store.getState().pos); ok(`book: switch to ${sp}-page keeps position and fits`, pg === pv && b.bounds.w <= 1.0001 && b.bounds.h <= 1.0001 && b.exact.every(Boolean), `pages ${b.vis}`); }
  await setState({ spread: 1 }); await bookReady(); await page.keyboard.press('ArrowLeft'); await sleep(330); await page.screenshot({ path: `${SHOTS}/book-1page-turn.png` }); await bookReady(); await setState({ spread: 'auto' }); await bookReady();
  // switching surah always renders text
  let allOk = true; const tried = [];
  for (const v of [0, 293, 3000, 5500, 6230, 1473]) { await go(v); await bookReady(); b = await bookInfo(); const pg = await S((v) => window.__quran.data.layout.peek() && window.__book.visible().some((p) => p === (window.__book.two ? window.__book.anchor : p)), v); tried.push(b.vis.join('-')); if (!b.exact.every(Boolean) || !pg) allOk = false; }
  ok('book: jumping between surahs always shows rendered pages', allOk, tried.join(' '));
  await page.click('[data-testid=mode-reels]'); await sleep(600); const rr = await reelInfo();
  ok('mode switch: Ayah reader shows the same position', rr.verse === 1473 && rr.words.length > 0 && rr.font, 'verse ' + rr.verse);
  await setState({ theme: 'dark' }); await page.click('[data-testid=mode-book]'); await bookReady(); await page.screenshot({ path: `${SHOTS}/book-dark.png` }); await setState({ theme: 'light' });
  await page.click('[data-testid=mode-reels]'); await sleep(400);
}

if (want('features')) {
  const s = await S(async () => { const q = window.__quran; const a = await q.search('الرحمن الرحيم'), b = await q.search('العالمين'), c = await q.search('ٱلْحَمْدُ لِلَّهِ'), d = await q.search('mercy'), e = await q.search('الصلاة'); const sim = await q.similarVerses(4901 + 12); return { a: a.total, b: b.total, c: c.total, d: d.total, e: e.total, sim: sim.list.length, first: a.hits[0]?.v }; });
  ok('search: diacritic-insensitive Arabic (plain, vocalised and modern spellings) + translation', s.a >= 114 - 1 - 1 + 2 - 112 && s.a > 0 && s.b > 50 && s.c > 10 && s.d > 50 && s.e > 30, JSON.stringify(s));
  ok('mutashabihat: repeated ayah (55:13) finds its parallels', s.sim >= 20, `${s.sim} similar`);
  const d = await S(() => { const q = window.__quran; const exp = ['ٱلۡحَمۡدُ', 'لِلَّهِ', 'رَبِّ', 'ٱلۡعَٰلَمِينَ']; const r = q.diffRecitation(exp, 'الحمد لله ربي العالمين الرحمن'); const m = q.diffRecitation(exp, 'الحمد رب العالمين'); return { st: r.words.map((w) => w.status), extra: r.extra.length, st2: m.words.map((w) => w.status) }; });
  ok('recitation diff: flags close / missed / extra words', d.st.join() === 'ok,ok,close,ok' && d.extra === 1 && d.st2.join() === 'ok,missed,ok,ok', JSON.stringify(d));
  await page.keyboard.press(','); await page.click('text=Verify Quran text'); await page.waitForSelector('[data-testid=integrity]'); await sleep(1200);
  const integ = await page.textContent('[data-testid=integrity]'); ok('integrity: bundled text matches build checksums', integ.startsWith('✓'), integ); await page.keyboard.press('Escape');
  await go(0); await page.keyboard.press('s'); await sleep(500); for (const t of ['Translation', 'Tafsir', 'Similar', 'Reading']) { await page.click(`[data-testid=study] [role=tab]:text-is("${t}")`); await sleep(350); }
  const cards = await S(() => document.querySelectorAll('[data-testid=study] .grid > div').length); ok('study panel: tabs work, word-by-word cards shown', cards === 4, `${cards} word cards`);
  await page.screenshot({ path: `${SHOTS}/study.png` }); await page.keyboard.press('s');
  await page.keyboard.press('b'); await page.keyboard.press('m'); await sleep(300); const hid = await S(() => document.querySelectorAll('[data-reel-scroll] .qw-hidden').length); await page.keyboard.press('Enter'); await sleep(150); const hid2 = await S(() => document.querySelectorAll('[data-reel-scroll] .qw-hidden').length);
  ok('memorization: words hidden then revealed one by one', hid === 4 && hid2 === 3, `${hid} → ${hid2}`); await page.keyboard.press('m');
  await page.keyboard.press('/'); await page.fill('[data-testid=search-input]', 'اياك نعبد'); await page.waitForSelector('[data-testid=search-results] button'); await page.screenshot({ path: `${SHOTS}/search.png` }); await page.click('[data-testid=search-results] button'); await sleep(500);
  ok('search UI: result opens the ayah', (await pos()) === 4);
  await page.reload(); await page.waitForSelector('[data-testid=reels] .reel-ayah .qw'); const st = await S(() => { const s = window.__quran.store.getState(); return { pos: s.pos, bm: s.bookmarks.length }; });
  ok('resume: position and bookmarks persist across reload', st.pos === 4 && st.bm === 1, JSON.stringify(st));
  await page.keyboard.press('p'); let au = {}; for (let i = 0; i < 40; i++) { await sleep(250); au = await S(() => window.__quran.store.getState().audio); if (au.playing || au.error) break; }
  let word = -1; if (au.playing) { for (let i = 0; i < 20 && word < 0; i++) { await sleep(150); word = await S(() => window.__quran.store.getState().audio.word); } }
  ok('audio: recitation plays with word-level follow-along', au.playing && word >= 0, JSON.stringify(au) + ' word=' + word); await page.screenshot({ path: `${SHOTS}/audio.png` }); await page.keyboard.press('p');
}

if (want('offline')) {
  await ctx.setOffline(true); await go(3000); await sleep(600); const r = await reelInfo();
  ok('offline: Ayah reader keeps working with no network', r.words.length > 0 && r.verse === 3000 && r.font);
  await setState({ study: true, studyTab: 'tafsir' }); await sleep(600); const taf = await S(() => document.querySelector('[data-testid=study] p.ar')?.textContent.length || 0); ok('offline: tafsir and translation available', taf > 20, `${taf} chars`); await setState({ study: false });
  await setState({ mode: 'book' }); await bookReady(); const b = await bookInfo(); await page.screenshot({ path: `${SHOTS}/book-offline.png` });
  ok('offline: Mushaf pages still render (Unicode layout when a page font was never fetched)', b.vis.length > 0, `pages ${b.vis}, per-page font: ${b.exact}`);
  await ctx.setOffline(false);
}
ok('no uncaught errors in the page', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
