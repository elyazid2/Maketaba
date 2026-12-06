import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore, type StudyTab } from '../lib/store';
import { data, EDITIONS, keyOf, refOf, SURAHS, TOTAL, useData, verseWords } from '../lib/quran';
import { diffRecitation, similarVerses, type DiffResult, type Similar } from '../lib/arabic';
import { RECITERS, playVerse, reciterOf, stopAudio, toggleAudio } from '../lib/audio';
import { BUILTIN_MODELS, installedModels, loadModel, Recorder, removeModel, transcribe, type AsrModel } from '../lib/asr';
import { AyahText } from './ReelsReader';
import { Icon, Modal } from './Panels';

export function StudyPanel() {
  const pos = useStore((s) => s.pos), tab = useStore((s) => s.studyTab), set = useStore((s) => s.set), edition = useStore((s) => s.edition);
  const tajweed = useStore((s) => s.tajweed), waqf = useStore((s) => s.waqf), tafsirId = useStore((s) => s.tafsir), go = useStore((s) => s.go);
  const audioWord = useStore((s) => (s.audio.verse === pos ? s.audio.word : -1));
  const text = useData(edition === 'qpc' ? (data.qpc as any) : (data.uthmani as any)); useData(data.tajweed, tajweed);
  const wbw = useData(data.wbw, tab === 'reading'), tr = useData(data.pickthall, tab === 'translation' || tab === 'similar');
  const taf = useData(tafsirId === 'jalalayn' ? data.jalalayn : data.muyassar, tab === 'tafsir');
  const [sim, setSim] = useState<{ v: number; list: Similar[]; own: boolean[] } | null>(null);
  useEffect(() => { if (tab !== 'similar') return; let on = true; setSim(null); data.uthmani().then(() => similarVerses(pos)).then((r) => on && setSim({ v: pos, ...r })); return () => { on = false; }; }, [pos, tab]);
  const ref = refOf(pos), vw = text ? verseWords(edition, pos) : undefined;
  const tabs: [StudyTab, string][] = [['reading', 'Reading'], ['translation', 'Translation'], ['tafsir', 'Tafsir'], ['similar', 'Similar']];
  return (
    <aside className="flex h-full w-[min(400px,92vw)] shrink-0 flex-col border-l border-line bg-card" data-testid="study">
      <div className="flex items-center justify-between px-4 pt-3"><div><div className="font-serif text-[16px]">{SURAHS[ref.s - 1].en} <span className="tabular-nums text-muted">{ref.s}:{ref.a}</span></div></div>
        <div className="flex items-center gap-1"><button className="icon-btn" aria-label="Previous ayah" onClick={() => go(pos - 1)}><Icon name="prev" size={14} /></button><button className="icon-btn" aria-label="Next ayah" onClick={() => go(pos + 1)}><Icon name="next" size={14} /></button><button className="icon-btn" aria-label="Close study panel" onClick={() => set({ study: false })}><Icon name="x" /></button></div></div>
      <div className="flex gap-1 border-b border-line px-3 py-2" role="tablist">{tabs.map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} className={`seg ${tab === t ? 'seg-on' : ''}`} onClick={() => set({ studyTab: t })}>{l}</button>)}</div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab !== 'similar' && <p className="mb-4 text-right text-[26px] leading-[2.1]" dir="rtl">{!!text && <AyahText v={pos} edition={edition} tajweed={tajweed} waqf={waqf} activeWord={audioWord} />}</p>}
        {tab === 'reading' && (
          <div className="grid grid-cols-2 gap-2" dir="rtl">
            {vw && wbw ? vw.words.map((w, i) => (
              <div key={i} className={`rounded-xl border p-2.5 text-center ${i === audioWord ? 'border-accent bg-soft' : 'border-line'}`}>
                <div className="text-[24px] leading-[1.9]" style={{ fontFamily: `"${EDITIONS[edition].font}", AmiriQuran` }}>{w}</div>
                <div className="text-[12px] italic text-muted" dir="ltr">{wbw.l[pos].split('|')[i]}</div><div className="text-[13px]" dir="ltr">{wbw.t[pos].split('|')[i]}</div>
              </div>)) : <p className="col-span-2 text-muted" dir="ltr">Loading…</p>}
          </div>
        )}
        {tab === 'translation' && <div><p className="font-serif text-[17px] leading-relaxed">{tr ? tr[pos] : 'Loading…'}</p><p className="mt-3 text-[12px] text-muted">Mohammed Marmaduke Pickthall, 1930 · public domain · via Tanzil.net</p></div>}
        {tab === 'tafsir' && (
          <div><div className="mb-3 flex gap-1">{([['muyassar', 'الميسر'], ['jalalayn', 'الجلالين']] as const).map(([id, l]) => <button key={id} className={`seg ar ${tafsirId === id ? 'seg-on' : ''}`} onClick={() => set({ tafsir: id })}>{l}</button>)}</div>
            <p className="ar text-right text-[19px] leading-[2]" dir="rtl">{taf ? taf[pos] : '…'}</p>
            <p className="mt-3 text-[12px] text-muted">{tafsirId === 'muyassar' ? 'Al-Tafsir al-Muyassar — King Fahd Complex' : 'Tafsir al-Jalalayn — al-Mahalli & al-Suyuti'} · Arabic · via Tanzil.net</p></div>
        )}
        {tab === 'similar' && (
          <div>
            <p className="mb-3 text-right text-[24px] leading-[2.1]" dir="rtl">{!!text && <AyahText v={pos} edition={edition} waqf={waqf} mark={sim?.v === pos ? sim.own : undefined} />}</p>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Mutashabihat · shared phrases{sim ? ` (${sim.list.length})` : ''}</h3>
            {!sim ? <p className="text-muted">Comparing with all {TOTAL} ayahs…</p> : !sim.list.length ? <p className="text-muted">No other ayah shares a phrase of three or more words with this one.</p> : sim.list.map((s) => (
              <button key={s.v} onClick={() => go(s.v)} className="mb-2 block w-full rounded-xl border border-line p-3 text-left hover:bg-soft">
                <div className="flex justify-between text-[12px] text-muted"><span>{SURAHS[refOf(s.v).s - 1].en} {keyOf(s.v)}</span><span>{s.run} words in a row</span></div>
                <div className="mt-1 text-right text-[20px] leading-[2]" dir="rtl"><AyahText v={s.v} edition={edition} waqf={waqf} mark={s.shared} /></div>
                {tr && <div className="mt-1 line-clamp-2 text-[12.5px] text-muted">{tr[s.v]}</div>}
              </button>))}
          </div>
        )}
      </div>
    </aside>
  );
}

export function AudioBar() {
  const a = useStore((s) => s.audio), reciter = useStore((s) => s.reciter), speed = useStore((s) => s.speed), repeat = useStore((s) => s.repeat), follow = useStore((s) => s.follow);
  const pos = useStore((s) => s.pos), set = useStore((s) => s.set); const r = reciterOf(reciter);
  const cur = a.verse >= 0 ? a.verse : pos;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line bg-card px-3 py-1.5 text-[13px]" data-testid="audiobar">
      <div className="flex items-center gap-1">
        <button className="icon-btn" aria-label="Previous ayah" onClick={() => playVerse(Math.max(0, cur - 1))}><Icon name="prev" size={15} /></button>
        <button className="grid h-9 w-9 place-items-center rounded-full bg-accent text-white" aria-label={a.playing ? 'Pause' : 'Play'} onClick={toggleAudio}>{a.loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Icon name={a.playing ? 'pause' : 'play'} size={16} fill={!a.playing} />}</button>
        <button className="icon-btn" aria-label="Next ayah" onClick={() => playVerse(Math.min(TOTAL - 1, cur + 1))}><Icon name="next" size={15} /></button>
      </div>
      <span className="min-w-[7rem] tabular-nums">{SURAHS[refOf(cur).s - 1].en} {keyOf(cur)}</span>
      <select className="field !h-8" value={reciter} onChange={(e) => set({ reciter: e.target.value })} aria-label="Reciter">{RECITERS.map((x) => <option key={x.id} value={x.id}>{x.name}{x.wordSync ? ' · word-synced' : ''}</option>)}</select>
      <select className="field !h-8" value={speed} onChange={(e) => set({ speed: +e.target.value })} aria-label="Speed">{[0.5, 0.75, 1, 1.25, 1.5, 2].map((x) => <option key={x} value={x}>{x}×</option>)}</select>
      <select className="field !h-8" value={repeat} onChange={(e) => set({ repeat: +e.target.value })} aria-label="Repeat each ayah">{[[1, 'No repeat'], [2, 'Each ayah ×2'], [3, 'Each ayah ×3'], [5, 'Each ayah ×5'], [0, 'Loop ayah']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <label className="flex cursor-pointer items-center gap-1.5 text-muted"><input type="checkbox" className="accent-[var(--accent)]" checked={follow} onChange={(e) => set({ follow: e.target.checked })} />Follow along</label>
      <span className="flex-1 truncate text-right text-[12px] text-muted">{a.error || `${r.source}${r.wordSync ? ' · highlights each word' : ' · highlights each ayah'} · streamed`}</span>
      <button className="icon-btn" aria-label="Close audio" onClick={() => { stopAudio(); set({ audioBar: false }); }}><Icon name="x" size={15} /></button>
    </div>
  );
}

export function RecitePanel() {
  const pos = useStore((s) => s.pos), edition = useStore((s) => s.edition), modelId = useStore((s) => s.asrModel), custom = useStore((s) => s.customModels), set = useStore((s) => s.set);
  const text = useData(edition === 'qpc' ? (data.qpc as any) : (data.uthmani as any));
  const [count, setCount] = useState(1); const [installed, setInstalled] = useState<Set<string>>(new Set()); const [status, setStatus] = useState(''); const [pct, setPct] = useState<number | undefined>();
  const [rec, setRec] = useState<'idle' | 'recording' | 'working'>('idle'); const [level, setLevel] = useState(0); const [heard, setHeard] = useState(''); const [typed, setTyped] = useState(''); const [res, setRes] = useState<DiffResult | null>(null); const [newId, setNewId] = useState('');
  const recorder = useRef<Recorder | null>(null);
  const models: AsrModel[] = useMemo(() => [...BUILTIN_MODELS, ...custom.map((id) => ({ id, label: id, size: 'custom', quran: true, license: 'see model card' }))], [custom]);
  const model = models.find((m) => m.id === modelId) ?? models[0];
  const refresh = () => installedModels().then(setInstalled);
  useEffect(() => { refresh(); return () => recorder.current?.cancel(); }, []);
  const ref = refOf(pos); const last = Math.min(pos + count - 1, pos + SURAHS[ref.s - 1].ayahs - ref.a);
  const expected = useMemo(() => { const out: { w: string; v: number }[] = []; if (!text) return out; for (let v = pos; v <= last; v++) verseWords(edition, v)?.words.forEach((w) => out.push({ w, v })); return out; }, [text, pos, last, edition]);
  const check = (t: string) => { setHeard(t); setRes(diffRecitation(expected.map((x) => x.w), t)); };
  const prog = (p: { stage: string; pct?: number }) => { setStatus(p.stage); setPct(p.pct); };
  const download = async (m: AsrModel) => { try { await loadModel(m, prog); setStatus(`${m.label} is ready on this device.`); } catch (e: any) { setStatus(e?.message || 'Download failed.'); } setPct(undefined); refresh(); };
  const toggleRec = async () => {
    if (rec === 'recording') {
      setRec('working');
      try { const pcm = await recorder.current!.stop(); if (pcm.length < 8000) throw new Error('Recording too short.'); const t = await transcribe(model, pcm, prog); setStatus(t ? 'Done.' : 'Nothing was recognised.'); check(t); }
      catch (e: any) { setStatus(e?.message || 'Transcription failed.'); }
      setPct(undefined); setRec('idle'); refresh(); return;
    }
    try { setRes(null); setHeard(''); recorder.current = new Recorder(); await recorder.current.start(setLevel); setRec('recording'); setStatus('Listening… recite, then press stop.'); }
    catch { setStatus('Microphone access was not granted.'); }
  };
  const cls: Record<string, string> = { ok: '', close: 'rc-close', wrong: 'rc-wrong', missed: 'rc-missed' };
  return (
    <Modal title="Recitation check" wide onClose={() => set({ panel: null })}>
      <div className="grid gap-0 md:grid-cols-[1fr_260px]">
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center gap-3 text-[13px]"><span className="font-medium">{SURAHS[ref.s - 1].en} {keyOf(pos)}{last > pos ? `–${refOf(last).a}` : ''}</span>
            <label className="flex items-center gap-2 text-muted">Ayahs<select className="field !h-8" value={count} onChange={(e) => { setCount(+e.target.value); setRes(null); }}>{[1, 2, 3, 5, 7, 10].map((n) => <option key={n}>{n}</option>)}</select></label></div>
          <div className="rounded-xl border border-line bg-bg p-4 text-right text-[26px] leading-[2.2]" dir="rtl" style={{ fontFamily: `"${EDITIONS[edition].font}", AmiriQuran` }} data-testid="recite-result">
            {expected.map((x, i) => { const d = res?.words[i]; const ex = res?.extra.filter((e) => e.after === i) ?? [];
              return <span key={i}><span className={`rc ${d ? cls[d.status] : res ? '' : 'opacity-80'}`} title={d?.heard ? `Heard: ${d.heard}` : d?.status === 'missed' ? 'Not heard' : undefined}>{x.w}{d?.heard && <span className="rc-heard">{d.heard}</span>}</span>{ex.map((e, k) => <span key={k} className="rc rc-extra" title="Extra word heard">+{e.heard}</span>)}{expected[i + 1]?.v !== x.v && <span className="mx-1 text-accent">{verseWords(edition, x.v)?.end}</span>} </span>; })}
          </div>
          {res && <div className="text-[13px]"><p><b className="tabular-nums">{res.words.filter((w) => w.status === 'ok').length}</b> of {res.words.length} words matched · <span className="rc-legend rc-close">close</span> <span className="rc-legend rc-wrong">different</span> <span className="rc-legend rc-missed">missed</span> <span className="rc-legend rc-extra">extra</span></p>{heard && <p className="mt-1 text-muted" dir="rtl">سُمِع: {heard}</p>}<p className="mt-1 text-[12px] text-muted">Comparison is at letter level; vowel marks (tashkeel) and tajweed are not judged.</p></div>}
          <div className="flex items-center gap-3">
            <button onClick={toggleRec} disabled={rec === 'working'} className={`flex h-11 items-center gap-2 rounded-full px-5 font-medium text-white ${rec === 'recording' ? 'bg-red-600' : 'bg-accent'} disabled:opacity-50`}><Icon name={rec === 'recording' ? 'stop' : 'mic'} size={17} />{rec === 'recording' ? 'Stop & check' : rec === 'working' ? 'Working…' : 'Record'}</button>
            {rec === 'recording' && <div className="h-2 w-28 overflow-hidden rounded-full bg-soft"><div className="h-full bg-accent transition-[width] duration-75" style={{ width: `${Math.min(100, level * 500)}%` }} /></div>}
            <span className="text-[13px] text-muted">{status}{pct !== undefined ? ` ${Math.round(pct)}%` : ''}</span>
          </div>
          <details className="text-[13px]"><summary className="cursor-pointer text-muted">Check typed or pasted Arabic instead</summary>
            <div className="mt-2 flex gap-2"><textarea dir="rtl" value={typed} onChange={(e) => setTyped(e.target.value)} rows={2} className="field ar !h-auto flex-1 py-2 text-[17px]" placeholder="اكتب ما تلوته…" data-testid="recite-typed" /><button className="btn self-start" onClick={() => check(typed)}>Check</button></div></details>
        </div>
        <div className="space-y-3 border-t border-line p-5 text-[13px] md:border-l md:border-t-0">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Speech models (on device)</h3>
          {models.map((m) => (
            <div key={m.id} className={`rounded-xl border p-2.5 ${m.id === model.id ? 'border-accent' : 'border-line'}`}>
              <label className="flex cursor-pointer gap-2"><input type="radio" className="mt-1 accent-[var(--accent)]" checked={m.id === model.id} onChange={() => set({ asrModel: m.id })} /><span><span className="block font-medium leading-snug">{m.label}</span><span className="block break-all text-[11.5px] text-muted">{m.id} · {m.size} · {m.license}</span></span></label>
              <div className="mt-2 flex items-center gap-2 pl-5">{installed.has(m.id) ? <><span className="text-[12px] text-accent">Installed</span><button className="text-[12px] text-muted underline" onClick={() => removeModel(m.id).then(refresh)}>Remove</button></> : <button className="text-[12px] underline" onClick={() => download(m)}>Download</button>}
                {custom.includes(m.id) && <button className="text-[12px] text-muted underline" onClick={() => set({ customModels: custom.filter((c) => c !== m.id) })}>Forget</button>}</div>
            </div>))}
          <div className="flex gap-2"><input className="field min-w-0 flex-1" placeholder="owner/onnx-model" value={newId} onChange={(e) => setNewId(e.target.value)} /><button className="btn" onClick={() => { const id = newId.trim(); if (/^[\w.-]+\/[\w.-]+$/.test(id) && !models.some((m) => m.id === id)) { set({ customModels: [...custom, id], asrModel: id }); setNewId(''); } }}>Add</button></div>
          <p className="text-[12px] leading-relaxed text-muted">Audio never leaves this device. The speech engine and a model are downloaded once from jsDelivr / Hugging Face, then reused from the browser cache.</p>
        </div>
      </div>
    </Modal>
  );
}
