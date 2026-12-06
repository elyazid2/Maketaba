import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { clampVerse, TOTAL, type EditionId } from './quran';

export type Mode = 'reels' | 'book';
export type Theme = 'light' | 'sepia' | 'dark' | 'black';
export type Panel = null | 'nav' | 'search' | 'settings' | 'shortcuts' | 'progress' | 'recite';
export type StudyTab = 'reading' | 'translation' | 'tafsir' | 'similar';
export interface AudioState { playing: boolean; loading: boolean; verse: number; word: number; error: string }

interface State {
  // shared reading position (verse index 0..6235) — both readers read and write this
  pos: number; mode: Mode;
  theme: Theme; fontScale: number; bookZoom: number; spread: 'auto' | 1 | 2;
  showTranslation: boolean; tajweed: boolean; waqf: boolean; wbwHover: boolean; edition: EditionId;
  bookmarks: { v: number; t: number }[];
  read: number[]; lastRead: number;
  reciter: string; speed: number; repeat: number; follow: boolean; tafsir: 'jalalayn' | 'muyassar';
  asrModel: string; customModels: string[];
  // transient
  panel: Panel; study: boolean; studyTab: StudyTab; memorize: boolean; audioBar: boolean; audio: AudioState;
  set: (p: Partial<State>) => void;
  go: (v: number) => void;
  toggleBookmark: (v?: number) => void;
  markRead: (from: number, to?: number) => void;
  resetProgress: () => void;
}

export const useStore = create<State>()(persist((set, get) => ({
  pos: 0, mode: 'reels',
  theme: 'light', fontScale: 1, bookZoom: 1, spread: 'auto',
  showTranslation: true, tajweed: false, waqf: true, wbwHover: true, edition: 'qpc',
  bookmarks: [], read: new Array(Math.ceil(TOTAL / 32)).fill(0), lastRead: 0,
  reciter: 'alafasy', speed: 1, repeat: 1, follow: true, tafsir: 'muyassar',
  asrModel: 'Rayen0/whisper-base-ar-quran-onnx', customModels: [],
  panel: null, study: false, studyTab: 'reading', memorize: false, audioBar: false,
  audio: { playing: false, loading: false, verse: -1, word: -1, error: '' },
  set: (p) => set(p),
  go: (v) => { v = clampVerse(v); if (v !== get().pos) set({ pos: v }); },
  toggleBookmark: (v) => {
    const i = v ?? get().pos; const b = get().bookmarks;
    set({ bookmarks: b.some((x) => x.v === i) ? b.filter((x) => x.v !== i) : [...b, { v: i, t: Date.now() }].sort((a, c) => a.v - c.v) });
  },
  markRead: (from, to = from) => {
    const r = get().read; let next: number[] | null = null;
    for (let v = from; v <= to; v++) { const w = v >> 5, bit = 1 << (v & 31); if (!((next ?? r)[w] & bit)) { next ??= r.slice(); next[w] |= bit; } }
    if (next) set({ read: next, lastRead: Date.now() });
  },
  resetProgress: () => set({ read: new Array(Math.ceil(TOTAL / 32)).fill(0), lastRead: 0 }),
}), {
  name: 'quran-reader-v1',
  partialize: (s) => {
    const { panel, study, studyTab, memorize, audio, audioBar, set: _s, go, toggleBookmark, markRead, resetProgress, ...keep } = s;
    void panel; void study; void studyTab; void memorize; void audio; void audioBar; void _s; void go; void toggleBookmark; void markRead; void resetProgress;
    return keep as State;
  },
}));

export const isRead = (read: number[], v: number) => ((read[v >> 5] >>> (v & 31)) & 1) === 1;
export function countRead(read: number[], from = 0, to = TOTAL - 1) { let n = 0; for (let v = from; v <= to; v++) if (isRead(read, v)) n++; return n; }

// tiny event bus so global shortcuts can drive whichever reader is mounted
type Ev = 'next' | 'prev' | 'zoomIn' | 'zoomOut' | 'reveal';
const listeners = new Map<Ev, Set<() => void>>();
export const bus = {
  emit(e: Ev) { listeners.get(e)?.forEach((f) => f()); },
  on(e: Ev, f: () => void) { if (!listeners.has(e)) listeners.set(e, new Set()); listeners.get(e)!.add(f); return () => { listeners.get(e)!.delete(f); }; },
};
