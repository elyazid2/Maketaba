// Draws one Madinah Mushaf page (15 lines, authentic line breaks) to a canvas.
// Uses the page's own QCF V1 font when available; otherwise the same lines are set in the Unicode Hafs font.
// Every line is measured and fitted to the text block, so text cannot overflow at any size.
import { data, ensureCoreFonts, ensurePageFont, FONT, SURAHS, arNum, refOf, juzOf, pageVerses, verseWords, EDITIONS, type EditionId } from './quran';
import type { Theme } from './store';

export const PAGE_ASPECT = 1.5;
export interface PageColors { paper: string; ink: string; frame: string; accent: string; muted: string; tint: string }
export const PAGE_THEMES: Record<Theme, PageColors> = {
  light: { paper: '#FBF6EA', ink: '#2A2018', frame: '#B9945A', accent: '#C8692B', muted: '#8C7A62', tint: '#F3E8D2' },
  sepia: { paper: '#F1E4C9', ink: '#3A2A1A', frame: '#A8824A', accent: '#B85F26', muted: '#8A7455', tint: '#E8D7B5' },
  dark: { paper: '#24211C', ink: '#E8DECD', frame: '#7A6646', accent: '#E08A4A', muted: '#9A8C78', tint: '#2E2A23' },
  black: { paper: '#0A0A0A', ink: '#D8CFC0', frame: '#5A4B36', accent: '#D9803F', muted: '#857A6A', tint: '#151412' },
};
export interface WordRect { x: number; y: number; w: number; h: number; verse: number; word: number }
export interface Diag { textLeft: number; textRight: number; maxLineRight: number; minLineLeft: number; ornaments: { kind: string; cx: number; cy: number; inkCx: number; inkCy: number }[] }
export interface RenderedPage { canvas: HTMLCanvasElement; rects: WordRect[]; exact: boolean; diag: Diag }
export interface PageOpts { width: number; colors: PageColors; edition: EditionId; hlVerse?: number; hlWord?: number; selVerse?: number; bookmarked?: boolean }

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function diamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath();
}
/** Draws text so the centre of its *ink* sits exactly at (cx, cy); returns the ink centre for verification. */
function inkCentered(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number) {
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(text);
  const x = cx + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
  const y = cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  ctx.fillText(text, x, y);
  return { inkCx: x + (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, inkCy: y + (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2 };
}

export async function renderPage(page: number, o: PageOpts): Promise<RenderedPage> {
  const fonts = await ensureCoreFonts();
  const ed: EditionId = o.edition === 'qpc' && !fonts.hafs ? 'uthmani' : o.edition;
  const [layout, family] = await Promise.all([data.layout(), ensurePageFont(page), EDITIONS[ed].load()]);
  const exact = !!family;
  const fam = exact ? family! : EDITIONS[ed].font;
  const uiFont = `"${FONT.amiri}", "${FONT.hafs}", serif`;
  const W = Math.round(o.width), H = Math.round(W * PAGE_ASPECT), c = o.colors;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = c.paper; ctx.fillRect(0, 0, W, H);
  (ctx as any).direction = 'rtl';
  const lines = layout.pages[page - 1]; const small = page <= 2;
  const mx = W * 0.095, top0 = H * 0.085, bot0 = H * 0.905;
  let textW = W - 2 * mx, left = mx, lineH = (bot0 - top0) / 15, top = top0;
  if (small) { textW *= 0.74; left = (W - textW) / 2; lineH *= 1.3; top = top0 + (bot0 - top0 - lines.length * lineH) / 2; }
  const diag: Diag = { textLeft: left, textRight: left + textW, maxLineRight: 0, minLineLeft: W, ornaments: [] };

  // ---- page furniture: frame, running header, page number ornament ----
  const fx = mx - W * 0.036, fy = top0 - H * 0.016, fw = W - 2 * fx, fh = bot0 - top0 + H * 0.032;
  ctx.strokeStyle = c.frame; ctx.lineWidth = Math.max(1, W * 0.003); ctx.strokeRect(fx, fy, fw, fh);
  ctx.lineWidth = Math.max(0.5, W * 0.0012); const g = W * 0.008; ctx.strokeRect(fx + g, fy + g, fw - 2 * g, fh - 2 * g);
  const [v0] = pageVerses(page); const r0 = refOf(v0);
  ctx.fillStyle = c.muted; ctx.font = `${W * 0.027}px ${uiFont}`; ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'right'; ctx.fillText(`سورة ${SURAHS[r0.s - 1].ar}`, W - fx, fy - H * 0.013);
  ctx.textAlign = 'left'; ctx.fillText(`الجزء ${arNum(juzOf(v0))}`, fx, fy - H * 0.013);
  { // page number in its cartouche
    const cx = W / 2, cy = fy + fh + (H - fy - fh) * 0.5, pw = W * 0.12, ph = H * 0.026;
    ctx.fillStyle = c.tint; ctx.strokeStyle = c.frame; ctx.lineWidth = Math.max(1, W * 0.0018);
    rr(ctx, cx - pw / 2, cy - ph / 2, pw, ph, ph / 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = c.frame; diamond(ctx, cx - pw / 2 - ph * 0.5, cy, ph * 0.18); ctx.fill(); diamond(ctx, cx + pw / 2 + ph * 0.5, cy, ph * 0.18); ctx.fill();
    ctx.fillStyle = c.ink; ctx.font = `${ph * 0.82}px ${uiFont}`;
    diag.ornaments.push({ kind: 'page', cx, cy, ...inkCentered(ctx, arNum(page), cx, cy) });
  }
  if (o.bookmarked) { const bx = fx + W * 0.07, bw = W * 0.032, bh = fy * 0.82; ctx.fillStyle = c.accent; ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx + bw, 0); ctx.lineTo(bx + bw, bh); ctx.lineTo(bx + bw / 2, bh - bw * 0.45); ctx.lineTo(bx, bh); ctx.closePath(); ctx.fill(); }

  // ---- measure ayah lines at a reference size, then fit the widest line to the text block ----
  const REF = 100; const minGap = exact ? 0 : 0.2 * REF;
  ctx.font = `${REF}px "${fam}"`;
  const token = (w: number) => {
    if (exact) return layout.codes[w];
    const v = layout.verseOfWord(w), k = w - layout.first[v], vw = verseWords(ed, v)!;
    return k < vw.words.length ? vw.words[k] : vw.end;
  };
  const meas = lines.map((ln) => {
    if (typeof ln[0] !== 'number') return null;
    const [start, count] = ln as [number, number]; const toks: string[] = [], ws: number[] = []; let sum = 0;
    for (let w = start; w < start + count; w++) { const t = token(w); const mw = ctx.measureText(t).width; toks.push(t); ws.push(mw); sum += mw; }
    return { start, toks, ws, sum, nat: sum + minGap * (count - 1) };
  });
  const maxNat = Math.max(1, ...meas.map((m) => (m ? m.nat : 0)));
  let fs = Math.min((textW / maxNat) * REF, lineH / (exact ? 1.5 : 1.85));
  const k = fs / REF;
  ctx.font = `${fs}px "${fam}"`;
  const fm = ctx.measureText(meas.find(Boolean)?.toks[0] ?? 'ا');
  const asc = fm.fontBoundingBoxAscent || fs * 0.85, desc = fm.fontBoundingBoxDescent || fs * 0.35;
  const baseOf = (y: number) => y + (lineH + asc - desc) / 2;

  const placed: { t: string; x: number; w: number; y: number; gap: number; verse: number; word: number }[] = [];
  meas.forEach((m, li) => {
    if (!m) return; const y = top + li * lineH; const n = m.toks.length;
    const natural = m.sum * k; const free = textW - natural - minGap * k * (n - 1);
    const justify = n > 1 && !small && free <= textW * (exact ? 0.14 : 0.22);
    const gap = justify ? (textW - natural) / (n - 1) : minGap * k;
    const total = natural + gap * (n - 1);
    let x = justify ? left + textW : left + textW / 2 + total / 2;
    diag.maxLineRight = Math.max(diag.maxLineRight, x); diag.minLineLeft = Math.min(diag.minLineLeft, x - total);
    for (let i = 0; i < n; i++) {
      const w = m.ws[i] * k; x -= w; const gw = m.start + i; const v = layout.verseOfWord(gw);
      placed.push({ t: m.toks[i], x, w, y, gap, verse: v, word: gw - layout.first[v] }); x -= gap;
    }
  });
  // highlights first (selection, recitation follow-along), then ink
  for (const p of placed) {
    const a = p.verse === o.hlVerse ? (p.word === o.hlWord ? 0.36 : 0.15) : p.verse === o.selVerse ? 0.07 : 0;
    if (a) { ctx.globalAlpha = a; ctx.fillStyle = c.accent; ctx.fillRect(p.x - p.gap / 2 - 0.5, p.y + lineH * 0.06, p.w + p.gap + 1, lineH * 0.88); ctx.globalAlpha = 1; }
  }
  ctx.fillStyle = c.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.font = `${fs}px "${fam}"`;
  for (const p of placed) ctx.fillText(p.t, p.x, baseOf(p.y));
  const rects: WordRect[] = placed.map((p) => ({ x: (p.x - p.gap / 2) / W, y: p.y / H, w: (p.w + p.gap) / W, h: lineH / H, verse: p.verse, word: p.word }));

  // ---- surah-name ornaments and basmala lines ----
  lines.forEach((ln, li) => {
    const y = top + li * lineH;
    if (ln[0] === 's') {
      const h = lineH * 0.86, oy = y + (lineH - h) / 2, ox = small ? mx : left, ow = small ? W - 2 * mx : textW, cx = ox + ow / 2, cy = oy + h / 2;
      ctx.lineWidth = Math.max(1, W * 0.0024); ctx.strokeStyle = c.frame; ctx.fillStyle = c.tint;
      rr(ctx, ox, oy, ow, h, h * 0.16); ctx.fill(); ctx.stroke();
      ctx.lineWidth = Math.max(0.5, W * 0.0012); rr(ctx, ox + h * 0.1, oy + h * 0.1, ow - h * 0.2, h - h * 0.2, h * 0.1); ctx.stroke();
      for (const s of [-1, 1]) { // side medallions
        const mxp = cx + s * (ow / 2 - h * 0.62);
        ctx.strokeStyle = c.frame; diamond(ctx, mxp, cy, h * 0.27); ctx.stroke(); diamond(ctx, mxp, cy, h * 0.15); ctx.fillStyle = c.accent; ctx.fill();
        ctx.fillStyle = c.frame; for (let d = 1; d <= 3; d++) { ctx.beginPath(); ctx.arc(mxp - s * (h * 0.27 + d * h * 0.16), cy, h * 0.035, 0, 7); ctx.fill(); }
      }
      const cw = ow * 0.5; // central cartouche with pointed ends
      ctx.beginPath(); ctx.moveTo(cx - cw / 2, cy); ctx.quadraticCurveTo(cx - cw / 2 + h * 0.12, oy + h * 0.14, cx - cw / 2 + h * 0.5, oy + h * 0.14);
      ctx.lineTo(cx + cw / 2 - h * 0.5, oy + h * 0.14); ctx.quadraticCurveTo(cx + cw / 2 - h * 0.12, oy + h * 0.14, cx + cw / 2, cy);
      ctx.quadraticCurveTo(cx + cw / 2 - h * 0.12, oy + h * 0.86, cx + cw / 2 - h * 0.5, oy + h * 0.86); ctx.lineTo(cx - cw / 2 + h * 0.5, oy + h * 0.86);
      ctx.quadraticCurveTo(cx - cw / 2 + h * 0.12, oy + h * 0.86, cx - cw / 2, cy); ctx.closePath();
      ctx.fillStyle = c.paper; ctx.fill(); ctx.strokeStyle = c.frame; ctx.stroke();
      const name = `سورة ${SURAHS[(ln[1] as number) - 1].ar}`;
      let ns = h * 0.5; ctx.font = `${ns}px ${uiFont}`; const nw = ctx.measureText(name).width;
      if (nw > cw - h * 0.9) { ns *= (cw - h * 0.9) / nw; ctx.font = `${ns}px ${uiFont}`; }
      ctx.fillStyle = c.ink;
      diag.ornaments.push({ kind: 'surah', cx, cy, ...inkCentered(ctx, name, cx, cy) });
    } else if (ln[0] === 'b') {
      const t = layout.codes.slice(0, 4); ctx.font = `${REF}px "${FONT.p1}"`;
      const ws = t.map((x) => ctx.measureText(x).width); const sum = ws.reduce((a, b) => a + b, 0);
      const bs = Math.min(fs * 1.02, (textW * 0.62 / sum) * REF, lineH / 1.5); ctx.font = `${bs}px "${FONT.p1}"`;
      const bm = ctx.measureText(t[0]); const ba = bm.fontBoundingBoxAscent || bs * 0.85, bd = bm.fontBoundingBoxDescent || bs * 0.35;
      let x = W / 2 + (sum * bs / REF) / 2; ctx.fillStyle = c.ink; ctx.textAlign = 'left';
      for (let i = 0; i < 4; i++) { x -= ws[i] * bs / REF; ctx.fillText(t[i], x, y + (lineH + ba - bd) / 2); }
    }
  });
  return { canvas, rects, exact, diag };
}
