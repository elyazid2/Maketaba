import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { bus, useStore, type Mode } from './lib/store';
import { data, ensureCoreFonts, idxOf, juzOf, keyOf, pageOf, refOf, SURAHS } from './lib/quran';
import { toggleAudio } from './lib/audio';
import { renderPage, PAGE_THEMES } from './lib/pageRenderer';
import { diffRecitation, normalize, search, similarVerses } from './lib/arabic';
import ReelsReader from './components/ReelsReader';
import { Icon, Navigator, ProgressPanel, SearchPanel, SettingsPanel, ShortcutsPanel } from './components/Panels';
import { AudioBar, RecitePanel, StudyPanel } from './components/Study';

const BookReader = lazy(() => import('./components/BookReader'));

function toggleFullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); }

export default function App() {
  const [ready, setReady] = useState(false); const [fail, setFail] = useState('');
  const mode = useStore((s) => s.mode), theme = useStore((s) => s.theme), pos = useStore((s) => s.pos), panel = useStore((s) => s.panel), study = useStore((s) => s.study);
  const showTr = useStore((s) => s.showTranslation), memorize = useStore((s) => s.memorize), audioBar = useStore((s) => s.audioBar), playing = useStore((s) => s.audio.playing);
  const bookmarked = useStore((s) => s.bookmarks.some((b) => b.v === pos)); const set = useStore((s) => s.set);
  const [menu, setMenu] = useState(false); const menuRef = useRef<HTMLDivElement>(null);

  // Fonts and text are loaded before anything is displayed, so no reader ever renders without its font.
  useEffect(() => {
    (async () => {
      try {
        const fonts = await ensureCoreFonts(); const st = useStore.getState();
        if (!fonts.hafs && st.edition === 'qpc') st.set({ edition: 'uthmani' });
        await Promise.all([useStore.getState().edition === 'qpc' ? data.qpc() : data.uthmani(), data.layout()]);
        setReady(true);
      } catch (e: any) { setFail(e?.message || String(e)); }
    })();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('./sw.js').catch(() => {});
    (window as any).__quran = { store: useStore, data, renderPage, PAGE_THEMES, search, similarVerses, diffRecitation, normalize, bus };
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { if (!menu) return; const f = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); }; window.addEventListener('mousedown', f); return () => window.removeEventListener('mousedown', f); }, [menu]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState(); const t = e.target as HTMLElement; const typing = /INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'Escape') { if (s.panel) s.set({ panel: null }); else if (s.study) s.set({ study: false }); else if (s.memorize) s.set({ memorize: false }); return; }
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); s.set({ panel: 'nav' }); return; }
      if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); s.set({ panel: 'search' }); return; }
      if (mod && e.key === ',') { e.preventDefault(); s.set({ panel: 'settings' }); return; }
      if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); bus.emit('zoomIn'); return; }
      if (mod && e.key === '-') { e.preventDefault(); bus.emit('zoomOut'); return; }
      if (typing || mod || e.altKey || s.panel) return;
      const book = s.mode === 'book'; let used = true;
      switch (e.key) {
        case 'ArrowDown': case 'PageDown': case 'j': bus.emit('next'); break;
        case 'ArrowUp': case 'PageUp': case 'k': bus.emit('prev'); break;
        case ' ': bus.emit(e.shiftKey ? 'prev' : 'next'); break;
        case 'ArrowLeft': if (book) bus.emit('next'); else used = false; break;
        case 'ArrowRight': if (book) bus.emit('prev'); else if (s.memorize) bus.emit('reveal'); else used = false; break;
        case 'Enter': if (s.memorize) bus.emit('reveal'); else used = false; break;
        case 'Home': s.go(idxOf(refOf(s.pos).s, 1)); break;
        case 'End': s.go(idxOf(refOf(s.pos).s, 999)); break;
        case '1': s.set({ mode: 'reels' }); break;
        case '2': s.set({ mode: 'book', memorize: false }); break;
        case 'd': if (book) s.set({ spread: s.spread === 'auto' ? 1 : s.spread === 1 ? 2 : 'auto' }); break;
        case 'g': s.set({ panel: 'nav' }); break;
        case '/': s.set({ panel: 'search' }); break;
        case 'b': s.toggleBookmark(); break;
        case 't': s.set({ showTranslation: !s.showTranslation }); break;
        case 's': s.set({ study: !s.study }); break;
        case 'p': s.set({ audioBar: true }); toggleAudio(); break;
        case 'm': s.set({ memorize: !s.memorize, mode: 'reels' }); break;
        case 'r': s.set({ panel: 'recite' }); break;
        case 'f': toggleFullscreen(); break;
        case ',': s.set({ panel: 'settings' }); break;
        case '?': s.set({ panel: 'shortcuts' }); break;
        case '+': case '=': bus.emit('zoomIn'); break;
        case '-': bus.emit('zoomOut'); break;
        default: used = false;
      }
      if (used) e.preventDefault();
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);

  const ref = refOf(pos), su = SURAHS[ref.s - 1];
  const setMode = (m: Mode) => set(m === 'book' ? { mode: m, memorize: false } : { mode: m });
  if (fail) return <div className="grid h-full place-items-center p-8 text-center text-muted">Could not start: {fail}</div>;
  return (
    <div className="flex h-full flex-col bg-bg text-ink">
      <header className="relative z-30 flex h-12 shrink-0 items-center gap-2 px-3">
        <button className="group flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 hover:bg-soft" onClick={() => set({ panel: 'nav' })} title="Go to… (G)" data-testid="position">
          <span className="ar text-[19px] leading-none" style={{ transform: 'translateY(-0.22em)' }}>{su.ar}</span>
          <span className="truncate font-serif text-[15px]">{su.en}</span>
          <span className="tabular-nums text-[13px] text-muted">{keyOf(pos)}</span>
          <span className="text-[12px] text-muted max-md:hidden">· Juz {juzOf(pos)} · p. {pageOf(pos)}</span>
        </button>
        <div className="absolute left-1/2 flex -translate-x-1/2 gap-0.5 rounded-full border border-line bg-card p-0.5 text-[13px] max-sm:static max-sm:translate-x-0" role="tablist" aria-label="Reader">
          {(['reels', 'book'] as const).map((m) => <button key={m} role="tab" aria-selected={mode === m} className={`seg flex items-center gap-1.5 ${mode === m ? 'seg-on' : ''}`} onClick={() => setMode(m)} data-testid={`mode-${m}`}><Icon name={m} size={14} />{m === 'reels' ? 'Ayah' : 'Mushaf'}</button>)}
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          {mode === 'reels' && <button className={`icon-btn ${showTr ? 'on' : ''}`} title="Translation (T)" aria-label="Toggle translation" aria-pressed={showTr} onClick={() => set({ showTranslation: !showTr })}><Icon name="translate" /></button>}
          <button className={`icon-btn ${bookmarked ? 'on' : ''}`} title="Bookmark (B)" aria-label="Bookmark" aria-pressed={bookmarked} onClick={() => useStore.getState().toggleBookmark()}><Icon name="bookmark" fill={bookmarked} /></button>
          <button className={`icon-btn ${audioBar || playing ? 'on' : ''}`} title="Recitation (P)" aria-label="Recitation audio" onClick={() => set({ audioBar: !audioBar })}><Icon name="audio" /></button>
          <button className={`icon-btn ${study ? 'on' : ''}`} title="Study panel (S)" aria-label="Study panel" onClick={() => set({ study: !study })}><Icon name="panel" /></button>
          <button className="icon-btn" title="Search (/)" aria-label="Search" onClick={() => set({ panel: 'search' })}><Icon name="search" /></button>
          <div className="relative" ref={menuRef}>
            <button className="icon-btn" aria-label="More" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="more" /></button>
            {menu && (
              <div className="absolute right-0 top-10 w-56 rounded-xl border border-line bg-card p-1 text-[14px] shadow-xl" onClick={() => setMenu(false)}>
                {([['eyeoff', memorize ? 'Leave memorization' : 'Memorization mode', 'M', () => set({ memorize: !memorize, mode: 'reels' })], ['mic', 'Recitation check', 'R', () => set({ panel: 'recite' })], ['chart', 'Reading progress', '', () => set({ panel: 'progress' })], ['list', 'Go to…', 'G', () => set({ panel: 'nav' })], ['expand', 'Fullscreen', 'F', toggleFullscreen], ['keyboard', 'Keyboard shortcuts', '?', () => set({ panel: 'shortcuts' })], ['sliders', 'Settings', ',', () => set({ panel: 'settings' })]] as [string, string, string, () => void][]).map(([ic, l, k, f]) => (
                  <button key={l} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-soft" onClick={f}><span className="text-muted"><Icon name={ic} size={16} /></span><span className="flex-1">{l}</span>{k && <kbd>{k}</kbd>}</button>))}
              </div>
            )}
          </div>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <main className="relative min-w-0 flex-1">
          {!ready ? <div className="grid h-full place-items-center text-muted"><div className="h-6 w-6 animate-spin rounded-full border-2 border-line border-t-[var(--accent)]" /></div>
            : mode === 'reels' ? <ReelsReader /> : <Suspense fallback={null}><BookReader /></Suspense>}
          {memorize && mode === 'reels' && <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded-full border border-line bg-card px-3 py-1 text-[12px] text-muted">Memorization — recite, then reveal to check</div>}
        </main>
        {study && ready && <StudyPanel />}
      </div>
      {audioBar && <AudioBar />}
      {panel === 'nav' && <Navigator />}{panel === 'search' && <SearchPanel />}{panel === 'settings' && <SettingsPanel />}{panel === 'shortcuts' && <ShortcutsPanel />}{panel === 'progress' && <ProgressPanel />}{panel === 'recite' && <RecitePanel />}
    </div>
  );
}
