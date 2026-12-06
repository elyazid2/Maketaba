// Madinah Mushaf book: WebGL (three.js) scene with opaque, two-sided, bending pages hinged on the spine.
// RTL: the spine is at x = 0; pages are read right-to-left, a forward turn carries the left page over to the right.
import * as THREE from 'three';
import { useEffect, useRef, useState } from 'react';
import { bus, useStore } from '../lib/store';
import { PAGE_ASPECT, PAGE_THEMES, renderPage, type WordRect } from '../lib/pageRenderer';
import { PAGES, pageAnchorVerse, pageOf, pageVerses } from '../lib/quran';

const PW = 1, PH = PAGE_ASPECT, NX = 40, NY = 14, FOV = 12, LIFT = 0.0006, NS = 64;
const TAN = Math.tan((FOV * Math.PI) / 360);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const LIGHT = new THREE.Vector3(-0.38, 0, 0.92).normalize();
const shade = (d: number) => 0.6 + 0.4 * Math.max(0, Math.min(1.04, d / LIGHT.z));

interface Entry { tex: THREE.Texture | null; key: string; pendingKey?: string; pending?: Promise<void>; rects: WordRect[]; exact: boolean }
interface Turn { dir: 1 | -1; t: number; skew: number; front: number; back: number; left: number; right: number; commitTo: number; drag: boolean; grabS: number; anim?: { from: number; to: number; start: number; dur: number; ease: (x: number) => number } }
export interface BookState { pages: number[]; exact: boolean; two: boolean; canNext: boolean; canPrev: boolean; turning: boolean }

function angles(t: number, dir: number): [number, number] {
  const lead = 1 - Math.pow(1 - t, 1.6), lag = Math.pow(t, 1.6);
  return [Math.PI * (1 - (dir > 0 ? lag : lead)), Math.PI * (1 - (dir > 0 ? lead : lag))]; // [at spine, at free edge]
}

export class BookEngine {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(FOV, 1, 1, 30);
  two = true; anchor = 1; zoom = 1; panX = 0; panY = 0; pxW = 512; visW = 1; visH = 1; cx0 = 0;
  cache = new Map<number, Entry>(); blank!: THREE.Texture; turn: Turn | null = null; selVerse = -1;
  frames = 0; turnsDone = 0; // diagnostics
  private left!: THREE.Mesh; private right!: THREE.Mesh; private leafF!: THREE.Mesh; private leafB!: THREE.Mesh; private shadow!: THREE.Mesh;
  private coverL!: THREE.Mesh; private coverR!: THREE.Mesh; private spine!: THREE.Mesh; private stackL: THREE.Mesh[] = []; private stackR: THREE.Mesh[] = [];
  private leafPos!: THREE.BufferAttribute; private colF!: THREE.BufferAttribute; private colB!: THREE.BufferAttribute; private shCol!: THREE.BufferAttribute;
  private curveX = new Float32Array(NX + 1); private curveZ = new Float32Array(NX + 1);
  private raf = 0; private disposed = false; private selfSet = false; private unsub: () => void; private ro: ResizeObserver;
  private ptr: { id: number; sx: number; sy: number; w0: { x: number; y: number }; moved: boolean; lastT: number; lastTime: number; vel: number } | null = null;
  private wheel = { last: 0, acc: 0, stepped: false, lock: 0 }; private resTimer = 0; private readTimer = 0; private pendingTurn = 0;

  constructor(private host: HTMLElement, private onState: (s: BookState) => void) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    const cv = this.renderer.domElement; cv.style.cssText = 'width:100%;height:100%;display:block;touch-action:none;outline:none'; host.appendChild(cv);
    this.build();
    const s = useStore.getState(); this.zoom = s.bookZoom;
    this.applyTheme(); this.anchor = pageOf(s.pos);
    this.resize(true);
    this.unsub = useStore.subscribe((n, p) => {
      if (n.theme !== p.theme) { this.applyTheme(); this.refresh(true); }
      if (n.edition !== p.edition) this.refresh(true);
      if (n.spread !== p.spread) this.resize(true);
      if (n.bookZoom !== p.bookZoom) { this.zoom = n.bookZoom; this.fit(); this.kick(); }
      if (n.bookmarks !== p.bookmarks || n.audio.verse !== p.audio.verse || n.audio.word !== p.audio.word) this.refresh(false);
      if (n.pos !== p.pos && !this.selfSet) { this.selVerse = n.pos; this.navigate(pageOf(n.pos)); }
    });
    this.ro = new ResizeObserver(() => this.resize(false)); this.ro.observe(host);
    cv.addEventListener('pointerdown', this.onDown); cv.addEventListener('pointermove', this.onMove); cv.addEventListener('pointerup', this.onUp); cv.addEventListener('pointercancel', this.onUp);
    cv.addEventListener('wheel', this.onWheel, { passive: false }); cv.addEventListener('dblclick', () => useStore.setState({ study: true }));
  }

  // ---------- scene ----------
  private build() {
    const pageGeo = (side: number) => {
      const g = new THREE.PlaneGeometry(PW, PH, NX, 1); g.translate((side * PW) / 2, 0, 0);
      const p = g.attributes.position, c = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const d = Math.abs(p.getX(i)); const v = 1 - 0.2 * Math.exp(-d / 0.05); c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = v; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
    };
    const mat = (side: THREE.Side = THREE.FrontSide) => new THREE.MeshBasicMaterial({ vertexColors: true, side, toneMapped: false });
    this.left = new THREE.Mesh(pageGeo(-1), mat()); this.right = new THREE.Mesh(pageGeo(1), mat());
    // turning leaf: one grid of vertices, two opaque faces (front/back) with their own textures and lighting
    const n = (NX + 1) * (NY + 1); this.leafPos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    const uvF = new Float32Array(n * 2), uvB = new Float32Array(n * 2), idx: number[] = [];
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) { const k = j * (NX + 1) + i, s = i / NX; uvF[k * 2] = 1 - s; uvB[k * 2] = s; uvF[k * 2 + 1] = uvB[k * 2 + 1] = j / NY; }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const mk = (uv: Float32Array, side: THREE.Side) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', this.leafPos); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const col = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3); g.setAttribute('color', col); g.setIndex(idx);
      const m = new THREE.Mesh(g, mat(side)); m.frustumCulled = false; m.visible = false; return [m, col] as const;
    };
    [this.leafF, this.colF] = mk(uvF, THREE.FrontSide); [this.leafB, this.colB] = mk(uvB, THREE.BackSide);
    // soft contact shadow cast by the leaf on the pages below
    const sg = new THREE.PlaneGeometry(2 * PW, PH, NS, 1); this.shCol = new THREE.BufferAttribute(new Float32Array(sg.attributes.position.count * 4), 4); sg.setAttribute('color', this.shCol);
    this.shadow = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false })); this.shadow.position.z = 0.0003; this.shadow.visible = false;
    // cover + page-block edges (thickness)
    const flat = (w: number, h: number, x: number, y: number, z: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ toneMapped: false })); m.position.set(x, y, z); return m; };
    this.coverL = flat(PW + 0.045, PH + 0.07, -(PW + 0.045) / 2, 0, -0.03); this.coverR = flat(PW + 0.045, PH + 0.07, (PW + 0.045) / 2, 0, -0.03); this.spine = flat(0.07, PH + 0.07, 0, 0, -0.028);
    for (let k = 1; k <= 5; k++) for (const s of [-1, 1]) { const m = flat(PW + k * 0.0042, PH + k * 0.006, (s * (PW + k * 0.0042)) / 2, -k * 0.001, -k * 0.004); (s < 0 ? this.stackL : this.stackR).push(m); }
    this.scene.add(this.coverL, this.coverR, this.spine, ...this.stackL, ...this.stackR, this.left, this.right, this.shadow, this.leafF, this.leafB);
  }
  private applyTheme() {
    const th = useStore.getState().theme, c = PAGE_THEMES[th];
    const cv = document.createElement('canvas'); cv.width = 8; cv.height = 12; const x = cv.getContext('2d')!; x.fillStyle = c.paper; x.fillRect(0, 0, 8, 12);
    const old = this.blank; this.blank = new THREE.CanvasTexture(cv); this.blank.colorSpace = THREE.SRGBColorSpace;
    for (const m of [this.left, this.right, this.leafF, this.leafB]) { const mm = m.material as THREE.MeshBasicMaterial; if (!mm.map || mm.map === old) { mm.map = this.blank; mm.needsUpdate = true; } }
    old?.dispose();
    const cover = { light: '#6A4A30', sepia: '#5B4028', dark: '#120F0C', black: '#060606' }[th], paper = new THREE.Color(c.paper);
    for (const m of [this.coverL, this.coverR]) (m.material as THREE.MeshBasicMaterial).color.set(cover);
    (this.spine.material as THREE.MeshBasicMaterial).color.set(cover).multiplyScalar(0.8);
    [this.stackL, this.stackR].forEach((st) => st.forEach((m, k) => (m.material as THREE.MeshBasicMaterial).color.copy(paper).multiplyScalar(k % 2 ? 0.8 : 0.9)));
    this.kick();
  }

  // ---------- layout ----------
  private norm(p: number) { p = Math.max(1, Math.min(PAGES, p)); return this.two ? (p % 2 ? p : p - 1) : p; }
  visible() { return this.two ? [this.anchor, this.anchor + 1] : [this.anchor]; }
  resize(force: boolean) {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
    const sp = useStore.getState().spread; const two = sp === 'auto' ? w / h > 1.12 : sp === 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (two !== this.two || force) {
      const keep = this.turn ? this.turn.commitTo : this.visible().find((p) => { const [a, b] = pageVerses(p); const v = useStore.getState().pos; return v >= a && v <= b; }) ?? this.anchor;
      this.abortTurn(); this.two = two; this.anchor = this.norm(keep);
      
      this.fit(); this.showWhenReady();
    } else this.fit();
    this.kick();
  }
  private fit() {
    const w = this.host.clientWidth, h = this.host.clientHeight, aspect = w / h;
    const cw = (this.two ? 2 * PW : PW) + 0.2, ch = PH + 0.22;
    const D = Math.max(ch / (2 * TAN), cw / (2 * TAN * aspect)) / this.zoom;
    this.visH = 2 * D * TAN; this.visW = this.visH * aspect;
    const mxp = Math.max(0, (cw - this.visW) / 2), myp = Math.max(0, (ch - this.visH) / 2);
    this.panX = Math.max(-mxp, Math.min(mxp, this.panX)); this.panY = Math.max(-myp, Math.min(myp, this.panY));
    this.cx0 = this.two ? 0 : -PW / 2 + 0.02;
    this.camera.position.set(this.cx0 + this.panX, this.panY, D); this.camera.lookAt(this.cx0 + this.panX, this.panY, 0);
    this.camera.near = Math.max(0.1, D - 2.6); this.camera.far = D + 2; this.camera.updateProjectionMatrix();
    const fx = 0.5 - (this.cx0 + this.panX) / this.visW; // spine position across the canvas
    const mask = this.two ? '' : `linear-gradient(to right, #000 0, #000 ${((fx + 0.015) * 100).toFixed(2)}%, transparent ${((fx + 0.1) * 100).toFixed(2)}%)`;
    this.host.style.maskImage = mask; (this.host.style as any).webkitMaskImage = mask;
    const px = Math.max(384, Math.min(2048, Math.ceil(((h / this.visH) * PW * this.renderer.getPixelRatio()) / 64) * 64));
    if (px !== this.pxW) { this.pxW = px; clearTimeout(this.resTimer); this.resTimer = window.setTimeout(() => this.refresh(true), 160); }
  }
  /** Fraction of the viewport the book occupies (for overflow checks). */
  bounds() { const cw = (this.two ? 2 * PW : PW) + 0.09; return { w: cw / this.visW, h: (PH + 0.07) / this.visH, zoom: this.zoom }; }

  // ---------- textures ----------
  private want(page: number) {
    const s = useStore.getState(); const [a, b] = pageVerses(page);
    const hl = s.audio.verse >= a && s.audio.verse <= b ? `${s.audio.verse}:${s.audio.word}` : '';
    const sel = this.selVerse >= a && this.selVerse <= b ? this.selVerse : '';
    const bm = s.bookmarks.some((x) => x.v >= a && x.v <= b && pageOf(x.v) === page) ? 1 : 0;
    return `${this.pxW}|${s.theme}|${s.edition}|${hl}|${sel}|${bm}`;
  }
  ensure(page: number): Promise<void> {
    if (page < 1 || page > PAGES || this.disposed) return Promise.resolve();
    const key = this.want(page); let e = this.cache.get(page);
    if (e && e.key === key && e.tex) return Promise.resolve();
    if (e && e.pendingKey === key) return e.pending!;
    if (!e) { e = { tex: null, key: '', rects: [], exact: false }; this.cache.set(page, e); }
    const ent = e, s = useStore.getState(), [a, b] = pageVerses(page);
    ent.pendingKey = key;
    ent.pending = renderPage(page, {
      width: this.pxW, colors: PAGE_THEMES[s.theme], edition: s.edition,
      hlVerse: s.audio.verse >= a && s.audio.verse <= b ? s.audio.verse : undefined, hlWord: s.audio.word,
      selVerse: this.selVerse >= a && this.selVerse <= b ? this.selVerse : undefined, bookmarked: key.endsWith('|1'),
    }).then((r) => {
      if (this.disposed || ent.pendingKey !== key) return;
      const tex = new THREE.CanvasTexture(r.canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const old = ent.tex; ent.tex = tex; ent.key = key; ent.rects = r.rects; ent.exact = r.exact; ent.pendingKey = undefined;
      this.applyMaps(); old?.dispose();
    }).catch((err) => { ent.pendingKey = undefined; console.warn('page render failed', page, err); });
    return ent.pending;
  }
  private refresh(all: boolean) {
    const pages = new Set(this.visible()); if (this.turn) [this.turn.front, this.turn.back, this.turn.left, this.turn.right].forEach((p) => pages.add(p));
    if (all) for (const p of this.cache.keys()) pages.add(p);
    pages.forEach((p) => this.ensure(p));
  }
  private tex(p: number) { return (p >= 1 && p <= PAGES && this.cache.get(p)?.tex) || null; }
  private setMap(m: THREE.Mesh, t: THREE.Texture) { const mm = m.material as THREE.MeshBasicMaterial; if (mm.map !== t) { mm.map = t; mm.needsUpdate = true; } }
  /** Assigns textures. Static pages only switch when every visible page is ready, so nothing ever flashes blank. */
  private applyMaps() {
    const T = this.turn;
    if (T) {
      this.setMap(this.left, this.tex(T.left) ?? this.blank); this.setMap(this.right, this.tex(T.right) ?? this.blank);
      this.setMap(this.leafF, this.tex(T.front) ?? this.blank); this.setMap(this.leafB, this.tex(T.back) ?? this.blank);
    } else {
      const vis = this.visible(); const ts = vis.map((p) => this.tex(p));
      if (ts.every(Boolean)) { if (this.two) { this.setMap(this.right, ts[0]!); this.setMap(this.left, ts[1]!); } else { this.setMap(this.left, ts[0]!); this.setMap(this.right, this.blank); } }
    }
    this.emit(); this.kick();
  }
  private showWhenReady() { const a = this.anchor; Promise.all(this.visible().map((p) => this.ensure(p))).then(() => { if (this.anchor === a && !this.turn) { this.applyMaps(); this.settled(); } }); this.emit(); }
  private settled() {
    const a = this.anchor; const pre = this.two ? [a + 2, a + 3, a - 2, a - 1] : [a + 1, a - 1, a + 2];
    pre.forEach((p) => this.ensure(p));
    for (const [p, e] of this.cache) if (p < a - 5 || p > a + 6) { const used = [this.left, this.right].some((m) => (m.material as THREE.MeshBasicMaterial).map === e.tex); if (!used) { e.tex?.dispose(); this.cache.delete(p); } }
    const frac = (a - 1) / (PAGES - 1); this.stackR.forEach((m, k) => (m.visible = k < 1 + Math.round(4 * frac))); this.stackL.forEach((m, k) => (m.visible = k < 1 + Math.round(4 * (1 - frac))));
    clearTimeout(this.readTimer);
    this.readTimer = window.setTimeout(() => { if (this.anchor === a) for (const p of this.visible()) { const [x, y] = pageVerses(p); useStore.getState().markRead(x, y); } }, 6000);
    this.emit(); this.kick();
  }
  private emit() {
    const vis = this.turn ? (this.two ? [this.turn.commitTo, this.turn.commitTo + 1] : [this.turn.commitTo]) : this.visible();
    this.onState({ pages: vis, two: this.two, exact: vis.every((p) => this.cache.get(p)?.exact ?? true), turning: !!this.turn, canNext: this.anchor < (this.two ? PAGES - 1 : PAGES), canPrev: this.anchor > 1 });
  }

  // ---------- navigation ----------
  private navigate(page: number) {
    const target = this.norm(page), cur = this.turn ? this.turn.commitTo : this.anchor, step = this.two ? 2 : 1;
    if (target === cur) { this.refresh(false); return; }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!reduce && !this.turn && Math.abs(target - cur) === step) { this.startTurn(target > cur ? 1 : -1, false); return; }
    this.abortTurn(); this.anchor = target; this.showWhenReady();
  }
  next() { this.step(1); } prev() { this.step(-1); }
  private step(dir: 1 | -1) { if (this.turn && !this.turn.drag) this.finishTurn(this.turn.anim ? this.turn.anim.to === (this.turn.dir > 0 ? 1 : 0) : true); this.startTurn(dir, false); }
  private startTurn(dir: 1 | -1, drag: boolean): boolean {
    if (this.turn) return false;
    const a = this.anchor; let T: Turn; const base = { dir, skew: 0, drag, grabS: 1 };
    if (this.two) {
      if (dir > 0) { if (a >= PAGES - 1) return false; T = { ...base, t: 0, front: a + 1, back: a + 2, left: a + 3, right: a, commitTo: a + 2 }; }
      else { if (a <= 1) return false; T = { ...base, t: 1, front: a - 1, back: a, left: a + 1, right: a - 2, commitTo: a - 2 }; }
    } else if (dir > 0) { if (a >= PAGES) return false; T = { ...base, t: 0, front: a, back: 0, left: a + 1, right: 0, commitTo: a + 1 }; }
    else { if (a <= 1) return false; T = { ...base, t: 1, front: a - 1, back: 0, left: a, right: 0, commitTo: a - 1 }; }
    const need = [T.front, T.back, T.left, T.right].filter((p) => p >= 1 && p <= PAGES);
    const begin = () => {
      if (drag && !this.ptr) return; // released before textures were ready
      if (drag && this.ptr) T.grabS = this.two || dir > 0 ? Math.max(0.25, Math.min(1, Math.abs(this.ptr.w0.x))) : 1;
      this.turn = T; this.leafF.visible = this.leafB.visible = this.shadow.visible = true;
      if (!drag) T.anim = { from: T.t, to: dir > 0 ? 1 : 0, start: performance.now(), dur: 820, ease: easeInOut };
      this.updateLeaf(); this.applyMaps();
    };
    if (need.every((p) => this.tex(p))) { begin(); return true; }
    const token = ++this.pendingTurn; // wait for textures: the turn starts a moment later rather than showing a blank face
    Promise.all(need.map((p) => this.ensure(p))).then(() => { if (token === this.pendingTurn && !this.turn && this.anchor === a && !this.disposed) begin(); });
    return true;
  }
  private abortTurn() { this.pendingTurn++; if (this.turn) { this.turn = null; this.leafF.visible = this.leafB.visible = this.shadow.visible = false; } }
  private finishTurn(done: boolean) {
    const T = this.turn; if (!T) return;
    this.turn = null; this.leafF.visible = this.leafB.visible = this.shadow.visible = false;
    if (done) {
      this.anchor = T.commitTo; this.selVerse = -1; this.turnsDone++;
      const vis = this.visible(), pos = useStore.getState().pos;
      if (!vis.some((p) => { const [a, b] = pageVerses(p); return pos >= a && pos <= b; })) { this.selfSet = true; useStore.getState().go(pageAnchorVerse(vis[0])); this.selfSet = false; }
    }
    this.applyMaps(); this.showWhenReady(); this.settled();
  }

  // ---------- leaf deformation + lighting ----------
  private updateLeaf() {
    const T = this.turn!; const pos = this.leafPos.array as Float32Array, cf = this.colF.array as Float32Array, cb = this.colB.array as Float32Array, mid = NY >> 1, ds = PW / NX;
    for (let j = 0; j <= NY; j++) {
      const yn = (j / NY) * 2 - 1, te = clamp01(T.t + T.skew * yn * Math.sin(Math.PI * T.t) * 0.09);
      const [aS, aE] = angles(te, T.dir); let x = 0, z = LIFT;
      for (let i = 0; i <= NX; i++) {
        const s = i / NX, a = aS + (aE - aS) * s, k = (j * (NX + 1) + i) * 3;
        pos[k] = x; pos[k + 1] = (yn * PH) / 2; pos[k + 2] = z;
        const d = Math.sin(a) * LIGHT.x - Math.cos(a) * LIGHT.z, gut = 1 - 0.2 * Math.exp(-s / 0.05);
        cf[k] = cf[k + 1] = cf[k + 2] = shade(d) * gut; cb[k] = cb[k + 1] = cb[k + 2] = shade(-d) * gut;
        if (j === mid) { this.curveX[i] = x; this.curveZ[i] = z; }
        const am = aS + (aE - aS) * (s + 0.5 / NX); x += Math.cos(am) * ds; z += Math.sin(am) * ds;
      }
    }
    this.leafPos.needsUpdate = this.colF.needsUpdate = this.colB.needsUpdate = true;
    const sc = this.shCol.array as Float32Array;
    for (let c = 0; c <= NS; c++) {
      const x = -PW + (2 * PW * c) / NS; let a = 0;
      for (let i = 2; i <= NX; i += 2) {
        const zi = this.curveZ[i]; if (zi < 0.008) continue;
        const dd = (x - (this.curveX[i] + zi * 0.3)) / (0.05 + zi * 0.35); const v = (0.27 * Math.min(1, zi / 0.06)) / (1 + zi * 1.3) * Math.exp(-dd * dd); if (v > a) a = v;
      }
      sc[c * 4 + 3] = a; sc[(NS + 1 + c) * 4 + 3] = a;
    }
    this.shCol.needsUpdate = true;
  }
  private xAt(sg: number, t: number, dir: number) { const [aS, aE] = angles(t, dir); let x = 0; const n = 24; for (let i = 0; i < n; i++) x += Math.cos(aS + (aE - aS) * (((i + 0.5) / n) * sg)) * (sg / n) * PW; return x; }
  private solveT(sg: number, px: number, dir: number) { px = Math.max(-sg * PW, Math.min(sg * PW, px)); let lo = 0, hi = 1; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (this.xAt(sg, m, dir) < px) lo = m; else hi = m; } return (lo + hi) / 2; }

  // ---------- input ----------
  private world(e: { clientX: number; clientY: number }) { const r = this.renderer.domElement.getBoundingClientRect(); return { x: this.cx0 + this.panX + (((e.clientX - r.left) / r.width) * 2 - 1) * (this.visW / 2), y: this.panY - (((e.clientY - r.top) / r.height) * 2 - 1) * (this.visH / 2) }; }
  private onDown = (e: PointerEvent) => { if (e.button !== 0) return; this.ptr = { id: e.pointerId, sx: e.clientX, sy: e.clientY, w0: this.world(e), moved: false, lastT: 0, lastTime: performance.now(), vel: 0 }; this.renderer.domElement.setPointerCapture(e.pointerId); };
  private onMove = (e: PointerEvent) => {
    const P = this.ptr; if (!P) return;
    const dx = e.clientX - P.sx, dy = e.clientY - P.sy;
    if (!P.moved && Math.hypot(dx, dy) > 6) {
      P.moved = true;
      if (!this.turn) { const inside = Math.abs(P.w0.y) <= PH / 2 && P.w0.x >= -PW && P.w0.x <= (this.two ? PW : 0.05); if (inside) this.startTurn(this.two ? (P.w0.x < 0 ? 1 : -1) : dx > 0 ? 1 : -1, true); }
    }
    const T = this.turn; if (!T || !T.drag) return;
    const w = this.world(e); const px = this.two || T.dir > 0 ? w.x : PW + 2 * (w.x - P.w0.x);
    const t = this.solveT(T.grabS, px, T.dir), now = performance.now();
    if (now > P.lastTime) P.vel = P.vel * 0.5 + (0.5 * (t - T.t)) / (now - P.lastTime);
    P.lastTime = now; T.t = t; T.skew = Math.max(-1, Math.min(1, w.y / (PH / 2))); this.kick();
  };
  private onUp = (e: PointerEvent) => {
    const P = this.ptr; this.ptr = null; if (!P) return;
    try { this.renderer.domElement.releasePointerCapture(e.pointerId); } catch { /* */ }
    const T = this.turn;
    if (T && T.drag) { const goal = T.t + P.vel * 220 > 0.5 ? 1 : 0; T.drag = false; T.anim = { from: T.t, to: goal, start: performance.now(), dur: 200 + 460 * Math.abs(goal - T.t), ease: easeOut }; this.kick(); return; }
    if (P.moved) this.pendingTurn++; else this.click(P.w0);
  };
  private click(w: { x: number; y: number }) {
    if (Math.abs(w.y) > PH / 2 || this.turn) return;
    let page = 0, u = 0; if (w.x < 0 && w.x >= -PW) { page = this.two ? this.anchor + 1 : this.anchor; u = w.x + PW; } else if (this.two && w.x >= 0 && w.x <= PW) { page = this.anchor; u = w.x; }
    const e = this.cache.get(page); if (!e) return; const v = 0.5 - w.y / PH;
    const hit = e.rects.find((r) => u >= r.x && u <= r.x + r.w && v >= r.y && v <= r.y + r.h); if (!hit) return;
    this.selVerse = hit.verse; this.selfSet = true; useStore.getState().go(hit.verse); this.selfSet = false; this.refresh(false);
  }
  private onWheel = (e: WheelEvent) => {
    e.preventDefault(); const s = useStore.getState();
    if (e.ctrlKey) { s.set({ bookZoom: Math.max(1, Math.min(2.5, this.zoom * Math.exp(-e.deltaY * 0.01))) }); return; }
    if (this.zoom > 1.01) { this.panX += (e.deltaX * this.visW) / this.host.clientWidth; this.panY -= (e.deltaY * this.visH) / this.host.clientHeight; this.fit(); this.kick(); return; }
    const now = performance.now(), W = this.wheel; if (now - W.last > 160) { W.acc = 0; W.stepped = false; } W.last = now;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? -e.deltaX : e.deltaY;
    if (W.stepped && (now < W.lock || Math.abs(d) < 90)) return;
    W.acc += d; if (Math.abs(W.acc) >= 50) { if (W.acc > 0) this.next(); else this.prev(); W.acc = 0; W.stepped = true; W.lock = now + 650; }
  };

  // ---------- loop ----------
  kick() { if (!this.raf && !this.disposed) this.raf = requestAnimationFrame(this.frame); }
  private frame = (now: number) => {
    this.raf = 0; if (this.disposed) return; let again = false; const T = this.turn;
    if (T) {
      if (T.anim) { const x = clamp01((now - T.anim.start) / T.anim.dur); T.t = T.anim.from + (T.anim.to - T.anim.from) * T.anim.ease(x); if (x >= 1) this.finishTurn(T.anim.to === (T.dir > 0 ? 1 : 0)); else again = true; }
      if (this.turn) this.updateLeaf();
    }
    this.renderer.render(this.scene, this.camera); this.frames++;
    if (again) this.kick();
  };
  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); clearTimeout(this.resTimer); clearTimeout(this.readTimer); this.unsub(); this.ro.disconnect();
    for (const e of this.cache.values()) e.tex?.dispose(); this.blank?.dispose(); this.renderer.dispose(); this.renderer.domElement.remove();
  }
}

export default function BookReader() {
  const host = useRef<HTMLDivElement>(null), eng = useRef<BookEngine | null>(null);
  const [st, setSt] = useState<BookState>({ pages: [], exact: true, two: true, canNext: true, canPrev: false, turning: false });
  const [err, setErr] = useState('');
  const spread = useStore((s) => s.spread), zoom = useStore((s) => s.bookZoom), set = useStore((s) => s.set);
  useEffect(() => {
    let e: BookEngine;
    try { e = new BookEngine(host.current!, setSt); } catch (x) { setErr('WebGL is not available in this browser, so the 3D book cannot be shown. The Reels reader still works.'); return; }
    eng.current = e; (window as any).__book = e;
    const offs = [bus.on('next', () => e.next()), bus.on('prev', () => e.prev()),
      bus.on('zoomIn', () => set({ bookZoom: Math.min(2.5, +(useStore.getState().bookZoom + 0.15).toFixed(2)) })), bus.on('zoomOut', () => set({ bookZoom: Math.max(1, +(useStore.getState().bookZoom - 0.15).toFixed(2)) }))];
    return () => { offs.forEach((f) => f()); e.dispose(); eng.current = null; };
  }, [set]);
  const label = st.pages.length === 2 ? `${st.pages[0]}–${st.pages[1]}` : st.pages[0] ?? '';
  const I = ({ d }: { d: string }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
  return (
    <div className="absolute inset-0" data-testid="book">
      <div ref={host} className="absolute inset-x-0 top-0 bottom-12 cursor-grab active:cursor-grabbing" />
      {err && <div className="absolute inset-0 grid place-items-center p-8 text-center text-muted">{err}</div>}
      <div className="absolute inset-x-0 bottom-2 flex items-center justify-center gap-2 text-[13px]">
        <button className="round-btn" aria-label="Next page" title="Next page (←)" disabled={!st.canNext} onClick={() => eng.current?.next()}><I d="m15 18-6-6 6-6" /></button>
        <div className="pill min-w-[9.5rem] justify-center tabular-nums" data-testid="page-label">Page {label} <span className="text-muted">/ {PAGES}</span></div>
        <button className="round-btn" aria-label="Previous page" title="Previous page (→)" disabled={!st.canPrev} onClick={() => eng.current?.prev()}><I d="m9 18 6-6-6-6" /></button>
        <div className="pill ml-2 gap-1 !px-1">
          {(['auto', 1, 2] as const).map((m) => <button key={m} className={`seg ${spread === m ? 'seg-on' : ''}`} onClick={() => set({ spread: m })} title={m === 'auto' ? 'Fit pages to window' : `${m}-page view`}>{m === 'auto' ? 'Auto' : m === 1 ? '1 page' : '2 pages'}</button>)}
        </div>
        <div className="pill gap-1 !px-1 max-sm:hidden">
          <button className="seg" aria-label="Zoom out" onClick={() => bus.emit('zoomOut')}>−</button><span className="w-10 text-center tabular-nums text-muted">{Math.round(zoom * 100)}%</span><button className="seg" aria-label="Zoom in" onClick={() => bus.emit('zoomIn')}>+</button>
        </div>
        {!st.exact && <span className="pill text-muted" title="The per-page Mushaf font could not be loaded; lines keep the Mushaf layout in the Unicode Hafs font.">Unicode layout</span>}
      </div>
    </div>
  );
}
