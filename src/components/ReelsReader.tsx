import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { bus, useStore } from '../lib/store';
import { data, EDITIONS, juzOf, pageOf, refOf, SURAHS, TOTAL, useData, verseWords, type EditionId } from '../lib/quran';

export const TAJWEED: Record<string, { c: string; label: string }> = {
  ham_wasl: { c: '#9A9A9A', label: 'Hamzat al-wasl' }, laam_shamsiyah: { c: '#9A9A9A', label: 'Lam shamsiyyah' }, slnt: { c: '#9A9A9A', label: 'Silent' },
  madda_normal: { c: '#537FFF', label: 'Madd 2' }, madda_permissible: { c: '#4050FF', label: 'Madd 2/4/6' }, madda_obligatory: { c: '#2144C1', label: 'Madd 4–5' }, madda_necessary: { c: '#7A1FD0', label: 'Madd 6' },
  qalaqah: { c: '#DD0008', label: 'Qalqalah' }, ghunnah: { c: '#FF7E1E', label: 'Ghunnah' }, ikhafa: { c: '#9400A8', label: 'Ikhfa' }, ikhafa_shafawi: { c: '#D500B7', label: 'Ikhfa shafawi' },
  iqlab: { c: '#26BFFD', label: 'Iqlab' }, idgham_ghunnah: { c: '#169777', label: 'Idgham with ghunnah' }, idgham_wo_ghunnah: { c: '#169200', label: 'Idgham without ghunnah' },
  idgham_shafawi: { c: '#58B800', label: 'Idgham shafawi' }, idgham_mutajanisayn: { c: '#A1A1A1', label: 'Idgham mutajanisayn' }, idgham_mutaqaribayn: { c: '#A1A1A1', label: 'Idgham mutaqaribayn' },
};
const WAQF = /[\u06D6-\u06DC]/g;

interface AyahProps { v: number; edition: EditionId; tajweed?: boolean; waqf?: boolean; reveal?: number; activeWord?: number; tips?: string[]; mark?: boolean[]; onWord?: (i: number) => void; showEnd?: boolean }
/** Renders one ayah word-by-word from the exact source text (display-only transforms: colour, optional hiding of pause marks). */
export const AyahText = memo(function AyahText({ v, edition, tajweed, waqf = true, reveal, activeWord = -1, tips, mark, onWord, showEnd = true }: AyahProps) {
  const vw = verseWords(edition, v);
  const taj = tajweed ? data.tajweed.peek() : undefined;
  if (!vw) return null;
  const r = taj ? (edition === 'qpc' ? taj.q : taj.u)[v] : undefined;
  const clean = (s: string) => (waqf ? s : s.replace(WAQF, ''));
  return (
    <span className="quran" dir="rtl" lang="ar" style={{ fontFamily: `"${EDITIONS[edition].font}", "AmiriQuran", serif` }}>
      {vw.words.map((w, i) => {
        const start = vw.starts[i], end = start + w.length; let body: React.ReactNode = clean(w);
        if (r && r.length) {
          const parts: React.ReactNode[] = []; let p = start;
          for (let k = 0; k < r.length; k += 3) {
            const a = Math.max(r[k], start), b = Math.min(r[k + 1], end); if (b <= a) continue;
            if (a > p) parts.push(clean(w.slice(p - start, a - start)));
            const rule = TAJWEED[taj!.rules[r[k + 2]]];
            parts.push(<span key={k} style={{ color: `color-mix(in oklab, ${rule?.c ?? 'currentColor'} 78%, var(--ink))` }}>{clean(w.slice(a - start, b - start))}</span>); p = b;
          }
          if (p < end) parts.push(clean(w.slice(p - start)));
          body = parts;
        }
        const hidden = reveal !== undefined && i >= reveal;
        return (
          <span key={i}>
            <span className={`qw${i === activeWord ? ' qw-active' : ''}${hidden ? ' qw-hidden' : ''}${mark?.[i] ? ' qw-mark' : ''}${onWord ? ' cursor-pointer' : ''}`}
              data-tip={!hidden && tips?.[i] ? tips[i] : undefined} onClick={onWord ? (e) => { e.stopPropagation(); onWord(i); } : undefined}>{body}</span>{' '}
          </span>
        );
      })}
      {showEnd && <span className="qw-end">{vw.end}</span>}
    </span>
  );
});

function Slide({ v, anim, onAnimEnd, active }: { v: number; anim: string; onAnimEnd?: () => void; active: boolean }) {
  const sc = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const edition = useStore((s) => s.edition), tajweed = useStore((s) => s.tajweed), waqf = useStore((s) => s.waqf);
  const showTr = useStore((s) => s.showTranslation), scale = useStore((s) => s.fontScale), wbwHover = useStore((s) => s.wbwHover);
  const memorize = useStore((s) => s.memorize);
  const audioWord = useStore((s) => (s.audio.verse === v ? s.audio.word : -1));
  const audioHere = useStore((s) => s.audio.verse === v);
  const tr = useData(data.pickthall, showTr); const wbw = useData(data.wbw, wbwHover); const taj = useData(data.tajweed, tajweed);
  const text = useData(edition === 'qpc' ? (data.qpc as any) : (data.uthmani as any));
  const [reveal, setReveal] = useState(0);
  const vw = text ? verseWords(edition, v) : undefined;
  const n = vw?.words.length ?? 0;
  useEffect(() => { setReveal(0); }, [v, memorize]);
  useEffect(() => { if (!active || !memorize) return; return bus.on('reveal', () => setReveal((r) => Math.min(n, r + 1))); }, [active, memorize, n]);

  // Auto-fit: shrink the type until the ayah fits its screen; if it still cannot (e.g. 2:282), the slide scrolls internally.
  useLayoutEffect(() => {
    const s = sc.current, el = inner.current; if (!s || !el) return;
    const fit = () => {
      const availH = s.clientHeight, w = s.clientWidth; if (!availH || !w) return;
      const base = scale * Math.max(28, Math.min(66, w * 0.052, availH * 0.105)); const min = Math.max(21, base * 0.5);
      el.style.setProperty('--fs', base + 'px');
      if (el.offsetHeight <= availH) { s.dataset.fit = 'full'; return; }
      let lo = min, hi = base;
      for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; el.style.setProperty('--fs', mid + 'px'); if (el.offsetHeight <= availH) lo = mid; else hi = mid; }
      el.style.setProperty('--fs', lo + 'px');
      s.dataset.fit = el.offsetHeight <= availH ? 'shrunk' : 'scroll';
    };
    fit(); const ro = new ResizeObserver(fit); ro.observe(s);
    return () => ro.disconnect();
  }, [v, scale, showTr, edition, tajweed, waqf, !!text, !!tr, !!taj, memorize]);

  const ref = refOf(v);
  return (
    <div className={`reel-slide ${anim}`} onAnimationEnd={onAnimEnd} data-verse={v}>
      <div ref={sc} className="reel-scroll" data-reel-scroll={active ? '1' : undefined}>
        <div ref={inner} className="reel-inner">
          {ref.a === 1 && (
            <div className="mb-[0.9em] text-center" style={{ fontSize: 'calc(var(--fs) * 0.3)' }}>
              <div className="text-muted tracking-[0.2em] uppercase" style={{ fontSize: 'max(11px, 0.8em)' }}>Surah {ref.s} · {SURAHS[ref.s - 1].tr}</div>
            </div>
          )}
          <p className="reel-ayah" dir="rtl" onClick={memorize ? () => setReveal((r) => Math.min(n, r + 1)) : undefined}>
            {!!text && <AyahText v={v} edition={edition} tajweed={tajweed && !!taj} waqf={waqf} reveal={memorize ? reveal : undefined}
              activeWord={audioWord} tips={wbwHover && wbw ? wbw.t[v].split('|') : undefined} />}
          </p>
          {showTr && !memorize && <p className="reel-tr" dir="ltr">{tr ? tr[v] : '\u00a0'}</p>}
          {memorize && (
            <div className="mt-[1.2em] flex justify-center gap-2 text-[13px]" onClick={(e) => e.stopPropagation()}>
              <button className="chip" onClick={() => setReveal((r) => Math.min(n, r + 1))}>Reveal word <kbd>→</kbd></button>
              <button className="chip" onClick={() => setReveal(n)}>Show ayah</button>
              <button className="chip" onClick={() => setReveal(0)}>Hide</button>
              <span className="self-center text-muted tabular-nums">{Math.min(reveal, n)}/{n}</span>
            </div>
          )}
          <div className="reel-meta">{SURAHS[ref.s - 1].en} {ref.s}:{ref.a}<span className="mx-2 opacity-40">·</span>Juz {juzOf(v)}<span className="mx-2 opacity-40">·</span>Page {pageOf(v)}{audioHere && <span className="ml-2 text-accent">● reciting</span>}</div>
        </div>
      </div>
    </div>
  );
}

export default function ReelsReader() {
  const pos = useStore((s) => s.pos);
  const [st, setSt] = useState({ cur: pos, prev: -1, dir: 1, key: 0 });
  if (pos !== st.cur) setSt({ cur: pos, prev: st.cur, dir: pos > st.cur ? 1 : -1, key: st.key + 1 });
  const root = useRef<HTMLDivElement>(null);
  const g = useRef({ last: 0, acc: 0, lock: 0, stepped: false, minAbs: 1e9, inner: false });

  useEffect(() => { const t = setTimeout(() => useStore.getState().markRead(pos), 1500); return () => clearTimeout(t); }, [pos]);

  useEffect(() => {
    const el = root.current!;
    const scroller = () => el.querySelector<HTMLElement>('[data-reel-scroll]');
    const canScroll = (dir: number) => { const s = scroller(); if (!s || s.scrollHeight <= s.clientHeight + 2) return false; return dir > 0 ? s.scrollTop + s.clientHeight < s.scrollHeight - 2 : s.scrollTop > 2; };
    const step = (d: number) => { const s = useStore.getState(); s.go(Math.max(0, Math.min(TOTAL - 1, s.pos + d))); };
    const keyStep = (d: number) => { if (canScroll(d)) scroller()!.scrollBy({ top: d * scroller()!.clientHeight * 0.7, behavior: 'smooth' }); else step(d); };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) { e.preventDefault(); const s = useStore.getState(); s.set({ fontScale: Math.max(0.6, Math.min(1.8, s.fontScale * Math.exp(-e.deltaY * 0.008))) }); return; }
      const now = performance.now(), dy = e.deltaY, G = g.current; if (!dy) return;
      if (now - G.last > 150) { G.acc = 0; G.stepped = false; G.inner = false; G.minAbs = 1e9; }
      G.last = now;
      if (canScroll(dy)) { G.inner = true; return; }            // long ayah: scroll inside its own screen first
      e.preventDefault();
      if (G.inner) return;                                        // the gesture that scrolled the ayah never also flips it
      const abs = Math.abs(dy);
      if (G.stepped) {                                            // ignore trackpad inertia; allow a deliberate new push
        if (now < G.lock) { G.minAbs = Math.min(G.minAbs, abs); return; }
        if (!(abs >= 90 || (abs > 24 && abs > G.minAbs * 3))) { G.minAbs = Math.min(G.minAbs, abs); return; }
      }
      G.acc += dy;
      if (Math.abs(G.acc) >= 36) { step(G.acc > 0 ? 1 : -1); G.acc = 0; G.stepped = true; G.lock = now + 420; G.minAbs = 1e9; }
    };
    let ty = 0, tOk = false;
    const onTS = (e: TouchEvent) => { ty = e.touches[0].clientY; tOk = true; };
    const onTE = (e: TouchEvent) => { if (!tOk) return; tOk = false; const dy = ty - e.changedTouches[0].clientY; if (Math.abs(dy) > 48 && !canScroll(dy)) step(dy > 0 ? 1 : -1); };
    el.addEventListener('wheel', onWheel, { passive: false }); el.addEventListener('touchstart', onTS, { passive: true }); el.addEventListener('touchend', onTE, { passive: true });
    const offs = [bus.on('next', () => keyStep(1)), bus.on('prev', () => keyStep(-1)),
      bus.on('zoomIn', () => { const s = useStore.getState(); s.set({ fontScale: Math.min(1.8, +(s.fontScale + 0.1).toFixed(2)) }); }),
      bus.on('zoomOut', () => { const s = useStore.getState(); s.set({ fontScale: Math.max(0.6, +(s.fontScale - 0.1).toFixed(2)) }); })];
    return () => { el.removeEventListener('wheel', onWheel); el.removeEventListener('touchstart', onTS); el.removeEventListener('touchend', onTE); offs.forEach((f) => f()); };
  }, []);

  const far = st.prev >= 0 && Math.abs(st.cur - st.prev) > 1;
  return (
    <div ref={root} className="absolute inset-0 overflow-hidden select-none" data-testid="reels">
      {st.prev >= 0 && <Slide key={'o' + st.key} v={st.prev} active={false} anim={far ? 'reel-fade-out' : st.dir > 0 ? 'reel-out-up' : 'reel-out-down'} />}
      <Slide key={'i' + st.key} v={st.cur} active anim={st.prev < 0 ? '' : far ? 'reel-fade-in' : st.dir > 0 ? 'reel-in-up' : 'reel-in-down'}
        onAnimEnd={() => setSt((s) => (s.prev >= 0 ? { ...s, prev: -1 } : s))} />
      <div className="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 flex-col gap-2 max-sm:hidden">
        <button aria-label="Previous ayah" className="round-btn pointer-events-auto" onClick={() => bus.emit('prev')}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 15 6-6 6 6" /></svg></button>
        <button aria-label="Next ayah" className="round-btn pointer-events-auto" onClick={() => bus.emit('next')}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg></button>
      </div>
    </div>
  );
}
