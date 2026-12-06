// Audio playback (HTMLAudioElement). Sources are modular; one reciter has word-level timings bundled for follow-along.
import { useStore } from './store';
import { data, refOf, TOTAL } from './quran';

const pad = (n: number) => String(n).padStart(3, '0');
export interface Reciter { id: string; name: string; source: string; wordSync?: boolean; url: (s: number, a: number) => string }
const everyAyah = (id: string, name: string, dir: string): Reciter => ({ id, name, source: 'EveryAyah', url: (s, a) => `https://everyayah.com/data/${dir}/${pad(s)}${pad(a)}.mp3` });
export const RECITERS: Reciter[] = [
  { id: 'alafasy', name: 'Mishary Alafasy', source: 'Quran.com', wordSync: true, url: (s, a) => `https://verses.quran.com/Alafasy/mp3/${pad(s)}${pad(a)}.mp3` },
  everyAyah('husary', 'Mahmoud Al-Husary', 'Husary_128kbps'),
  everyAyah('husary-muallim', 'Al-Husary (teaching)', 'Husary_Muallim_128kbps'),
  everyAyah('abdulbasit', 'Abdul Basit (murattal)', 'Abdul_Basit_Murattal_192kbps'),
  everyAyah('minshawi', 'Al-Minshawi (murattal)', 'Minshawy_Murattal_128kbps'),
  everyAyah('sudais', 'Abdurrahman As-Sudais', 'Abdurrahmaan_As-Sudais_192kbps'),
];
export const reciterOf = (id: string) => RECITERS.find((r) => r.id === id) ?? RECITERS[0];

let el: HTMLAudioElement | null = null;
let cur = -1, plays = 0, raf = 0, segs: number[][] | undefined;
const setA = (p: Partial<ReturnType<typeof useStore.getState>['audio']>) => useStore.setState((s) => ({ audio: { ...s.audio, ...p } }));

function tick() {
  raf = requestAnimationFrame(tick);
  if (!el || el.paused) return;
  const st = useStore.getState();
  if (!reciterOf(st.reciter).wordSync || !segs || cur < 0) { if (st.audio.word !== -1) setA({ word: -1 }); return; }
  const s = segs[cur]; const t = el.currentTime * 1000; let w = -1;
  for (let i = 0; i < s.length; i += 3) if (t >= s[i + 1] && t < s[i + 2]) { w = s[i]; break; }
  if (w === -1) for (let i = s.length - 3; i >= 0; i -= 3) if (t >= s[i + 1]) { w = s[i]; break; }
  if (w !== st.audio.word) setA({ word: w });
}
function ensureEl() {
  if (el) return el;
  el = new Audio(); el.preload = 'auto';
  el.addEventListener('playing', () => { setA({ playing: true, loading: false, error: '' }); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); });
  el.addEventListener('pause', () => { setA({ playing: false }); cancelAnimationFrame(raf); });
  el.addEventListener('waiting', () => setA({ loading: true }));
  el.addEventListener('error', () => setA({ playing: false, loading: false, error: navigator.onLine === false ? 'Offline — recitation audio needs a connection.' : 'Could not load this recitation.' }));
  el.addEventListener('ended', () => {
    const st = useStore.getState(); plays++;
    if (st.repeat === 0 || plays < st.repeat) { el!.currentTime = 0; el!.play().catch(() => {}); }
    else if (cur < TOTAL - 1) playVerse(cur + 1); else stopAudio();
  });
  data.segments().then((s) => (segs = s));
  useStore.subscribe((s, p) => {
    if (s.speed !== p.speed && el) el.playbackRate = s.speed;
    if (s.reciter !== p.reciter && cur >= 0 && s.audio.playing) playVerse(cur);
    // manual navigation while following: recitation jumps with the reader
    if (s.pos !== p.pos && s.follow && cur >= 0 && s.pos !== cur && (s.audio.playing || s.audio.loading)) playVerse(s.pos);
  });
  return el;
}
export function playVerse(v: number) {
  const a = ensureEl(); const st = useStore.getState(); const r = refOf(v);
  cur = v; plays = 0;
  a.src = reciterOf(st.reciter).url(r.s, r.a); a.defaultPlaybackRate = st.speed; a.playbackRate = st.speed;
  setA({ verse: v, word: -1, loading: true, error: '' });
  if (st.follow) st.go(v);
  a.play().catch(() => { /* error event reports it */ });
}
export function toggleAudio() {
  const st = useStore.getState();
  if (!el || cur < 0) return playVerse(st.pos);
  if (el.paused) { if (st.pos !== cur) playVerse(st.pos); else el.play().catch(() => {}); } else el.pause();
}
export function stopAudio() {
  if (el) { el.pause(); el.removeAttribute('src'); }
  cur = -1; cancelAnimationFrame(raf); setA({ playing: false, loading: false, verse: -1, word: -1 });
}
