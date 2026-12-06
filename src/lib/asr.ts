// Local speech recognition for recitation checking.
// Engine: Transformers.js (ONNX Runtime Web, WASM) running a Quran fine-tuned Whisper entirely on-device.
// The engine + model are a one-time download (too large to bundle); afterwards they are served from browser caches.
// Engines are pluggable: anything implementing `transcribe(Float32Array @16kHz) -> text` can be registered.
export interface AsrModel { id: string; label: string; size: string; dtype?: string; quran: boolean; license: string }
export const BUILTIN_MODELS: AsrModel[] = [
  { id: 'Rayen0/whisper-base-ar-quran-onnx', label: 'Whisper-base · Quran fine-tune (Tarteel), int8', size: '≈ 76 MB', dtype: 'q8', quran: true, license: 'Apache-2.0' },
  { id: 'yaltaieh/whisper-base-ar-quran-onnx', label: 'Whisper-base · Quran fine-tune (Tarteel), q8 alt. export', size: '≈ 76 MB', dtype: 'q8', quran: true, license: 'Apache-2.0' },
  { id: 'Xenova/whisper-tiny', label: 'Whisper-tiny multilingual (baseline, not Quran-tuned)', size: '≈ 40 MB', dtype: 'q8', quran: false, license: 'MIT' },
];
const RUNTIME_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3';
const HF_CACHE = 'transformers-cache';
let runtime: Promise<any> | undefined;
const pipes = new Map<string, Promise<any>>();
export type Progress = { stage: string; pct?: number };

export async function loadModel(m: AsrModel, onProgress?: (p: Progress) => void) {
  onProgress?.({ stage: 'Loading speech engine…' });
  runtime ??= import(/* @vite-ignore */ RUNTIME_URL);
  let tf: any;
  try { tf = await runtime; } catch (e) { runtime = undefined; throw new Error('Speech engine could not be loaded (first use needs a connection).'); }
  tf.env.allowLocalModels = false;
  let p = pipes.get(m.id);
  if (!p) {
    const files = new Map<string, number>();
    p = tf.pipeline('automatic-speech-recognition', m.id, {
      dtype: m.dtype || 'q8', device: 'wasm',
      progress_callback: (e: any) => {
        if (e.status === 'progress' && e.file) { files.set(e.file, e.progress || 0); const big = Math.min(...[...files.entries()].filter(([f]) => f.endsWith('.onnx')).map(([, v]) => v), 100); onProgress?.({ stage: 'Downloading model…', pct: isFinite(big) ? big : undefined }); }
        else if (e.status === 'ready') onProgress?.({ stage: 'Model ready', pct: 100 });
      },
    });
    pipes.set(m.id, p!); p!.catch(() => pipes.delete(m.id));
  }
  return p!;
}
export async function transcribe(m: AsrModel, pcm16k: Float32Array, onProgress?: (p: Progress) => void): Promise<string> {
  const pipe = await loadModel(m, onProgress);
  onProgress?.({ stage: 'Transcribing on this device…' });
  await new Promise((r) => setTimeout(r, 30));
  const out = await pipe(pcm16k, { language: 'arabic', task: 'transcribe', chunk_length_s: 30 });
  return String(Array.isArray(out) ? out.map((o: any) => o.text).join(' ') : out.text || '').trim();
}
export async function installedModels(): Promise<Set<string>> {
  const s = new Set<string>();
  try { const c = await caches.open(HF_CACHE); for (const k of await c.keys()) { const m = k.url.match(/huggingface\.co\/([^/]+\/[^/]+)\/resolve/); if (m && k.url.endsWith('.onnx')) s.add(decodeURIComponent(m[1])); } } catch { /* none */ }
  return s;
}
export async function removeModel(id: string) {
  pipes.delete(id);
  try { const c = await caches.open(HF_CACHE); for (const k of await c.keys()) if (k.url.includes(`huggingface.co/${id}/`)) await c.delete(k); } catch { /* none */ }
}

/** Microphone capture -> 16 kHz mono Float32 (what Whisper expects). */
export class Recorder {
  private rec?: MediaRecorder; private chunks: Blob[] = []; private stream?: MediaStream; private ctx?: AudioContext; private raf = 0;
  async start(onLevel?: (rms: number) => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    this.chunks = []; this.rec = new MediaRecorder(this.stream);
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);
    if (onLevel) {
      this.ctx = new AudioContext(); const an = this.ctx.createAnalyser(); an.fftSize = 512; this.ctx.createMediaStreamSource(this.stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      const loop = () => { an.getFloatTimeDomainData(buf); let s = 0; for (const x of buf) s += x * x; onLevel(Math.sqrt(s / buf.length)); this.raf = requestAnimationFrame(loop); };
      loop();
    }
  }
  async stop(): Promise<Float32Array> {
    cancelAnimationFrame(this.raf);
    const rec = this.rec; if (!rec) return new Float32Array();
    await new Promise<void>((res) => { rec.onstop = () => res(); rec.stop(); });
    this.stream?.getTracks().forEach((t) => t.stop()); this.ctx?.close();
    const blob = new Blob(this.chunks, { type: rec.mimeType });
    const ac = new AudioContext({ sampleRate: 16000 });
    try { const ab = await ac.decodeAudioData(await blob.arrayBuffer()); return ab.getChannelData(0).slice(); } finally { ac.close(); }
  }
  cancel() { cancelAnimationFrame(this.raf); try { this.rec?.stop(); } catch { /* */ } this.stream?.getTracks().forEach((t) => t.stop()); this.ctx?.close(); }
}
