import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { countRead, useStore, type Theme } from '../lib/store';
import { cacheAllPageFonts, data, EDITIONS, fontStats, hizbOf, idxOf, juzOf, keyOf, M, pageAnchorVerse, pageOf, PAGES, refOf, sha256Hex, SURAHS, TOTAL, useData, verseWords, type EditionId } from '../lib/quran';
import { normalize, search, type Hit } from '../lib/arabic';
import { AyahText, TAJWEED } from './ReelsReader';

const ICONS: Record<string, string> = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3', bookmark: 'M6 4h12v17l-6-4-6 4z', x: 'M6 6l12 12M18 6L6 18',
  sliders: 'M4 6h9m4 0h3M4 12h3m4 0h9M4 18h11m4 0h1M15 4v4M9 10v4M17 16v4', play: 'M7 5v14l11-7z', pause: 'M8 5v14M16 5v14',
  book: 'M12 6c-2-1.5-5-2-8-2v15c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v15', reels: 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 10h6M9 14h6',
  translate: 'M4 5h8M8 3v2M5.5 5c.5 3 2.5 6 5.5 8M10.5 5c-.5 3-2.5 6-6 8M13 21l4-10 4 10M14.5 17h5', mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  chart: 'M5 20V11M12 20V4M19 20v-6', expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', panel: 'M3 5h18v14H3zM14 5v14', keyboard: 'M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M7 14h10',
  eyeoff: 'M3 3l18 18M10.6 6.2A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a15 15 0 0 1-2.6 3M6.3 7.7A15 15 0 0 0 3 12s4 6 9 6a9 9 0 0 0 3-.5', audio: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z',
  next: 'M6 5l9 7-9 7zM18 5v14', prev: 'M18 5l-9 7 9 7zM6 5v14', list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', more: 'M5 12h.01M12 12h.01M19 12h.01', check: 'M5 12l5 5 9-10', stop: 'M7 7h10v10H7z',
};
export function Icon({ name, size = 18, fill }: { name: string; size?: number; fill?: boolean }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={name === 'more' ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ICONS[name]} /></svg>;
}
export function Modal({ title, children, wide, onClose }: { title: string; children: ReactNode; wide?: boolean; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/25 p-4 pt-[8vh] backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={title} className={`flex max-h-[82vh] w-full ${wide ? 'max-w-3xl' : 'max-w-xl'} flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-2xl`}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3"><h2 className="font-serif text-[17px]">{title}</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
const close = () => useStore.setState({ panel: null });
const goClose = (v: number) => { useStore.getState().go(v); close(); };

export function Navigator() {
  const [tab, setTab] = useState<'surah' | 'juz' | 'hizb' | 'page' | 'bookmarks'>('surah'); const [q, setQ] = useState('');
  const pos = useStore((s) => s.pos), bookmarks = useStore((s) => s.bookmarks), toggle = useStore((s) => s.toggleBookmark);
  const cur = refOf(pos); const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const direct = useMemo(() => { const m = q.trim().match(/^(\d{1,3})\s*[:\s.]\s*(\d{1,3})$/); if (m && +m[1] >= 1 && +m[1] <= 114) return idxOf(+m[1], +m[2]); const p = q.trim().match(/^p(?:age)?\s*(\d{1,3})$/i); if (p && +p[1] >= 1 && +p[1] <= PAGES) return pageAnchorVerse(+p[1]); return -1; }, [q]);
  const nq = q.trim().toLowerCase(), aq = normalize(q);
  const list = SURAHS.filter((s) => !nq || String(s.n) === nq || s.en.toLowerCase().replace(/[^a-z]/g, '').includes(nq.replace(/[^a-z]/g, '') || '\u0000') || s.tr.toLowerCase().includes(nq) || (aq && normalize(s.ar).includes(aq)));
  return (
    <Modal title="Go to" onClose={close}>
      <div className="sticky top-0 z-10 space-y-3 border-b border-line bg-card px-5 py-3">
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { if (direct >= 0) goClose(direct); else if (tab === 'surah' && list[0]) goClose(idxOf(list[0].n, 1)); } }}
          placeholder="Surah name or number · 2:255 · page 50" className="field w-full" />
        {direct >= 0 && <button className="chip !border-accent text-accent" onClick={() => goClose(direct)}>Go to {SURAHS[refOf(direct).s - 1].en} {keyOf(direct)} · page {pageOf(direct)} ↵</button>}
        <div className="flex gap-1">{(['surah', 'juz', 'hizb', 'page', 'bookmarks'] as const).map((t) => <button key={t} className={`seg capitalize ${tab === t ? 'seg-on' : ''}`} onClick={() => setTab(t)}>{t}{t === 'bookmarks' && bookmarks.length ? ` ${bookmarks.length}` : ''}</button>)}</div>
      </div>
      <div className="p-2">
        {tab === 'surah' && list.map((s) => (
          <button key={s.n} onClick={() => goClose(idxOf(s.n, 1))} className={`row ${cur.s === s.n ? 'row-on' : ''}`}>
            <span className="w-8 text-right tabular-nums text-muted">{s.n}</span>
            <span className="flex-1 text-left"><span className="font-medium">{s.en}</span><span className="ml-2 text-[12px] text-muted">{s.tr} · {s.ayahs} ayahs · p. {s.page}</span></span>
            <span className="ar text-[20px]">{s.ar}</span>
          </button>
        ))}
        {tab === 'juz' && <div className="grid grid-cols-5 gap-2 p-3 sm:grid-cols-6">{M.juzStart.map((v, i) => <button key={i} onClick={() => goClose(v)} className={`tile ${juzOf(pos) === i + 1 ? 'tile-on' : ''}`}><b>{i + 1}</b><span>{keyOf(v)}</span></button>)}</div>}
        {tab === 'hizb' && <div className="grid grid-cols-5 gap-2 p-3 sm:grid-cols-6">{Array.from({ length: 60 }, (_, i) => { const v = M.rubStart[i * 4]; return <button key={i} onClick={() => goClose(v)} className={`tile ${hizbOf(pos).hizb === i + 1 ? 'tile-on' : ''}`}><b>{i + 1}</b><span>{keyOf(v)}</span></button>; })}</div>}
        {tab === 'page' && <PageJump />}
        {tab === 'bookmarks' && (bookmarks.length ? bookmarks.map((b) => (
          <div key={b.v} className="row"><button className="flex flex-1 items-center gap-3 text-left" onClick={() => goClose(b.v)}><span className="text-accent"><Icon name="bookmark" size={15} fill /></span><span className="font-medium">{SURAHS[refOf(b.v).s - 1].en} {keyOf(b.v)}</span><span className="text-[12px] text-muted">page {pageOf(b.v)} · {new Date(b.t).toLocaleDateString()}</span></button><button className="icon-btn" aria-label="Remove bookmark" onClick={() => toggle(b.v)}><Icon name="x" size={14} /></button></div>
        )) : <p className="p-6 text-center text-muted">No bookmarks yet. Press <kbd>B</kbd> on any ayah.</p>)}
      </div>
    </Modal>
  );
}
function PageJump() {
  const pos = useStore((s) => s.pos); const [p, setP] = useState(String(pageOf(pos)));
  const n = Math.max(1, Math.min(PAGES, parseInt(p) || 1));
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-3"><input className="field w-28" type="number" min={1} max={PAGES} value={p} onChange={(e) => setP(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && goClose(pageAnchorVerse(n))} /><span className="text-muted">of {PAGES}</span><button className="btn" onClick={() => goClose(pageAnchorVerse(n))}>Open page {n}</button></div>
      <input type="range" min={1} max={PAGES} value={n} onChange={(e) => setP(e.target.value)} className="w-full accent-[var(--accent)]" />
      <p className="text-[13px] text-muted">Page {n} begins at {SURAHS[refOf(pageAnchorVerse(n)).s - 1].en} {keyOf(pageAnchorVerse(n))} · Juz {juzOf(pageAnchorVerse(n))}</p>
    </div>
  );
}

export function SearchPanel() {
  const [q, setQ] = useState(''); const [res, setRes] = useState<{ hits: Hit[]; total: number; arabic: boolean } | null>(null); const [show, setShow] = useState(60);
  const edition = useStore((s) => s.edition); const tr = useData(data.pickthall); const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => { if (q.trim().length < 2) { setRes(null); return; } let on = true; const t = setTimeout(() => search(q).then((r) => { if (on) { setRes(r); setShow(60); } }), 160); return () => { on = false; clearTimeout(t); }; }, [q]);
  const marks = (h: Hit) => { const vw = verseWords(edition, h.v); if (!vw) return undefined; return vw.words.map((w) => { const a = normalize(w).replace(/ /g, ''), b = normalize(w, 'ا').replace(/ /g, ''); for (const x of h.words) if (x && (a.includes(x) || b.includes(x))) return true; return false; }); };
  return (
    <Modal title="Search" wide onClose={close}>
      <div className="sticky top-0 z-10 border-b border-line bg-card px-5 py-3">
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} dir="auto" placeholder="ابحث بدون تشكيل… or search the English translation" className="field w-full text-[16px]" data-testid="search-input" />
        <p className="mt-2 text-[12px] text-muted">{res ? `${res.total} ayah${res.total === 1 ? '' : 's'}${res.arabic ? ' · diacritics and letter variants ignored' : ' · Pickthall translation'}` : 'Arabic search ignores tashkeel, hamza/alef forms and Uthmani spelling marks.'}</p>
      </div>
      <div className="p-2" data-testid="search-results">
        {res?.hits.slice(0, show).map((h) => (
          <button key={h.v} className="row !items-start !py-3" onClick={() => goClose(h.v)}>
            <span className="w-16 shrink-0 pt-1 text-left text-[12px] tabular-nums text-muted">{keyOf(h.v)}<br />{SURAHS[refOf(h.v).s - 1].en}</span>
            <span className="flex-1"><span className="block text-right text-[22px] leading-[2]" dir="rtl"><AyahText v={h.v} edition={edition} mark={res.arabic ? marks(h) : undefined} /></span>{tr && <span className="mt-1 block text-left text-[13px] text-muted">{tr[h.v]}</span>}</span>
          </button>
        ))}
        {res && res.hits.length > show && <button className="btn mx-auto my-3 block" onClick={() => setShow((s) => s + 100)}>Show more</button>}
        {res && !res.total && <p className="p-8 text-center text-muted">No ayah matches “{q}”.</p>}
      </div>
    </Modal>
  );
}

const Toggle = ({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex cursor-pointer items-center justify-between gap-4 py-2"><span><span className="block">{label}</span>{hint && <span className="block text-[12px] text-muted">{hint}</span>}</span>
    <button role="switch" aria-checked={value} onClick={() => onChange(!value)} className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${value ? 'bg-accent' : 'bg-line'}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${value ? 'left-[18px]' : 'left-0.5'}`} /></button></label>
);
const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="border-b border-line px-5 py-4 last:border-0"><h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{title}</h3>{children}</section>;

export function SettingsPanel() {
  const s = useStore(); const [integrity, setIntegrity] = useState(''); const [cacheMsg, setCacheMsg] = useState(''); const stop = useRef({ stop: false });
  const themes: { id: Theme; bg: string; fg: string }[] = [{ id: 'light', bg: '#F6F0E3', fg: '#2A2018' }, { id: 'sepia', bg: '#E9DCC3', fg: '#3A2A1A' }, { id: 'dark', bg: '#1B1815', fg: '#E9DFCE' }, { id: 'black', bg: '#000', fg: '#D9D0C1' }];
  const verify = async () => {
    setIntegrity('Checking…'); const [q, u] = await Promise.all([data.qpc(), data.uthmani()]);
    const [a, b] = await Promise.all([sha256Hex(q.t.join('\n')), sha256Hex(u.u.join('\n'))]);
    setIntegrity(a === M.sha256.qpc && b === M.sha256.uthmani ? `✓ All ${TOTAL} ayahs match the source checksums recorded at build (${M.built}).` : '✗ Text does not match the recorded checksums.');
  };
  return (
    <Modal title="Settings" onClose={close}>
      <Section title="Appearance">
        <div className="flex gap-2">{themes.map((t) => <button key={t.id} onClick={() => s.set({ theme: t.id })} className={`flex-1 rounded-xl border px-3 py-3 text-[13px] capitalize ${s.theme === t.id ? 'border-accent ring-1 ring-[var(--accent)]' : 'border-line'}`} style={{ background: t.bg, color: t.fg }}>{t.id}</button>)}</div>
        <div className="mt-3 flex items-center gap-3"><span className="w-28 shrink-0">Ayah size</span><input type="range" min={0.6} max={1.8} step={0.05} value={s.fontScale} onChange={(e) => s.set({ fontScale: +e.target.value })} className="flex-1 accent-[var(--accent)]" /><span className="w-12 text-right tabular-nums text-muted">{Math.round(s.fontScale * 100)}%</span></div>
        <div className="mt-1 flex items-center gap-3"><span className="w-28 shrink-0">Book zoom</span><input type="range" min={1} max={2.5} step={0.05} value={s.bookZoom} onChange={(e) => s.set({ bookZoom: +e.target.value })} className="flex-1 accent-[var(--accent)]" /><span className="w-12 text-right tabular-nums text-muted">{Math.round(s.bookZoom * 100)}%</span></div>
      </Section>
      <Section title="Text">
        <div className="flex items-center justify-between py-2"><span>Script &amp; font<span className="block text-[12px] text-muted">{EDITIONS[s.edition].source} · riwayah: Hafs</span></span>
          <select className="field" value={s.edition} onChange={(e) => s.set({ edition: e.target.value as EditionId })}>{Object.values(EDITIONS).map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select></div>
        <Toggle label="Translation" hint="Pickthall (English)" value={s.showTranslation} onChange={(v) => s.set({ showTranslation: v })} />
        <Toggle label="Tajweed colours" hint="Reels reader and study panel" value={s.tajweed} onChange={(v) => s.set({ tajweed: v })} />
        {s.tajweed && <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">{Object.values(TAJWEED).filter((x, i, a) => a.findIndex((y) => y.c === x.c) === i).map((r) => <span key={r.label}><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: r.c }} />{r.label}</span>)}</div>}
        <Toggle label="Waqf (pause) marks" hint="Hide to practise without stop signs — display only" value={s.waqf} onChange={(v) => s.set({ waqf: v })} />
        <Toggle label="Word meaning on hover" value={s.wbwHover} onChange={(v) => s.set({ wbwHover: v })} />
      </Section>
      <Section title="Offline & integrity">
        <p className="text-[13px] text-muted">Text, layout, translation, tafsir and core fonts are inside the app. Mushaf page fonts this session: {fontStats.bundled} bundled, {fontStats.cached} from offline cache, {fontStats.cdn} fetched, {fontStats.missing} unavailable.</p>
        <div className="mt-3 flex flex-wrap gap-2"><button className="btn" onClick={verify}>Verify Quran text</button>
          <button className="btn" onClick={async () => { if (cacheMsg.startsWith('Caching')) { stop.current.stop = true; return; } stop.current = { stop: false }; setCacheMsg('Caching 0 / 603…'); const r = await cacheAllPageFonts((d, ok) => setCacheMsg(`Caching ${d} / 603… (${ok} ok)`), stop.current); setCacheMsg(`${r.ok} of ${PAGES - 1} page fonts available offline.`); }}>{cacheMsg.startsWith('Caching') ? 'Stop' : 'Keep all 604 page fonts offline'}</button></div>
        {integrity && <p className="mt-2 text-[13px]" data-testid="integrity">{integrity}</p>}{cacheMsg && <p className="mt-2 text-[13px] text-muted">{cacheMsg}</p>}
      </Section>
      <Section title="Sources & licences">
        <ul className="space-y-1 text-[12.5px] leading-relaxed text-muted">
          <li>Quran text, Mushaf layout, word-by-word, tajweed markup, word timings — Quran.com / Quran Foundation API (text © King Fahd Glorious Quran Printing Complex, distributed unmodified).</li>
          <li>Fonts — KFGQPC Uthmanic Hafs and QCF page fonts (KFGQPC, free to use unmodified); Amiri Quran (SIL OFL 1.1).</li>
          <li>Translation — M. M. Pickthall (public domain), via Tanzil.net. Tafsir — al-Jalalayn (public domain) and al-Muyassar (KFGQPC), via Tanzil.net.</li>
          <li>Audio — streamed from Quran.com and EveryAyah.com. Similar-verse matching is computed on device.</li>
        </ul>
      </Section>
    </Modal>
  );
}

export function ShortcutsPanel() {
  const rows: [string, string][] = [['↓ / Space / J', 'Next ayah (Reels) · next page (Book)'], ['↑ / ⇧Space / K', 'Previous ayah · previous page'], ['← / →', 'Book: next / previous page (right-to-left)'], ['1 / 2', 'Reels reader / Book reader'], ['D', 'Book: cycle auto / 1-page / 2-page'], ['G or ⌘K', 'Go to surah, ayah, juz, hizb, page'], ['/ or ⌘F', 'Search'], ['B', 'Bookmark this ayah'], ['T', 'Translation on/off'], ['S', 'Study panel (reading · translation · tafsir · similar)'], ['P', 'Play / pause recitation'], ['M', 'Memorization mode'], ['→ / Enter', 'Memorization: reveal next word'], ['R', 'Recitation check'], ['+ / −', 'Larger / smaller text (zoom in Book)'], ['F', 'Fullscreen'], [', ', 'Settings'], ['Esc', 'Close panel']];
  return <Modal title="Keyboard shortcuts" onClose={close}><div className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 p-5 text-[14px]">{rows.map(([k, d]) => <div key={k} className="contents"><span className="whitespace-nowrap">{k.split(' / ').map((x, i) => <span key={i}>{i > 0 && <span className="mx-1 text-muted">/</span>}<kbd>{x}</kbd></span>)}</span><span className="text-muted">{d}</span></div>)}</div></Modal>;
}

export function ProgressPanel() {
  const read = useStore((s) => s.read), last = useStore((s) => s.lastRead), reset = useStore((s) => s.resetProgress), pos = useStore((s) => s.pos);
  const total = useMemo(() => countRead(read), [read]);
  const juz = useMemo(() => M.juzStart.map((a, i) => { const b = (M.juzStart[i + 1] ?? TOTAL) - 1; return { n: i + 1, a, done: countRead(read, a, b), size: b - a + 1 }; }), [read]);
  const sur = refOf(pos); const sa = idxOf(sur.s, 1); const sDone = countRead(read, sa, sa + SURAHS[sur.s - 1].ayahs - 1);
  return (
    <Modal title="Reading progress" onClose={close}>
      <div className="space-y-5 p-5">
        <div><div className="flex items-baseline justify-between"><span className="font-serif text-3xl tabular-nums">{total.toLocaleString()}<span className="text-base text-muted"> of {TOTAL.toLocaleString()} ayahs read</span></span><span className="tabular-nums text-muted">{((total / TOTAL) * 100).toFixed(1)}%</span></div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-soft"><div className="h-full rounded-full bg-accent" style={{ width: `${(total / TOTAL) * 100}%` }} /></div>
          <p className="mt-2 text-[13px] text-muted">{SURAHS[sur.s - 1].en}: {sDone} of {SURAHS[sur.s - 1].ayahs} ayahs{last ? ` · last read ${new Date(last).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</p></div>
        <div><h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">By juz</h3>
          <div className="grid grid-cols-5 gap-2 sm:grid-cols-6">{juz.map((j) => <button key={j.n} title={`Juz ${j.n}: ${j.done}/${j.size}`} onClick={() => goClose(j.a)} className="rounded-lg border border-line p-2 text-left hover:bg-soft"><div className="flex justify-between text-[12px]"><b>{j.n}</b><span className="tabular-nums text-muted">{Math.round((j.done / j.size) * 100)}%</span></div><div className="mt-1.5 h-1 overflow-hidden rounded-full bg-soft"><div className="h-full bg-accent" style={{ width: `${(j.done / j.size) * 100}%` }} /></div></button>)}</div></div>
        <div className="flex items-center justify-between text-[13px] text-muted"><span>An ayah counts as read after a moment on screen. No streaks, no targets — stored only on this device.</span><button className="btn shrink-0" onClick={() => confirm('Clear reading progress?') && reset()}>Reset</button></div>
      </div>
    </Modal>
  );
}
