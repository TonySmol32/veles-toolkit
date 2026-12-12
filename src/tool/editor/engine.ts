import * as THREE from 'three';
import { World, installFogPatch } from '../game/world';
import { enableTutorialMap, ZONES } from '../game/defs';
import { Post } from '../game/post';
import { Sky } from '../game/air';
import { settings, updateSettings, pixelRatioFor, msaaFor, type Quality } from '../game/settings';
import { SNOW_U, TREE_U } from '../game/fx';
import { lookU } from '../game/look';
import { fogU } from '../game/fog';
import { snowCover } from '../game/snow';
import { clamp, lerp, smooth } from '../game/util';
import { VegRemover, DEFAULT_VEG, ALL_VEG, type VegCat, type Removal } from '../game/vegEdit';
import { scanBase } from './baseItems';
import { UserDecor, DECOR, WATER_LEVEL, tintFamily, type TintFamily, type DecorItem, type DecorFile } from '../game/userDecor';

export type MapId = 'main' | 'tutorial';
export type Tool = 'select' | 'place' | 'brush' | 'erase' | 'veg';
export type VegMode = 'remove' | 'restore' | 'convert';
export const MAP_W = 160, MAP_H = 110;

export interface Opts {
  /** базовый размер (1 = как в игре) */
  size: number;
  /** случайный разброс размера, 0…0.6 */
  sizeJitter: number;
  randRot: boolean;
  /** угол при выключенном случайном повороте, градусы */
  rot: number;
  /** радиус кисти / ластика */
  radius: number;
  /** сколько предметов за один мазок кисти */
  count: number;
  /** минимальное расстояние между предметами кисти (в долях их размера) */
  spacing: number;
  /** ластик стирает только выбранные типы */
  onlyType: boolean;
  /** привязка к сетке 0.5 при ручной установке */
  snap: boolean;
  /** оттенок травы для каждого семейства: номер в GRASS_TINTS или -1 — «авто» (как в игре, по seed) */
  tints: Record<TintFamily, number>;
}
const DEFAULT_OPTS: Opts = { size: 1, sizeJitter: 0.2, randRot: true, rot: 0, radius: 6, count: 8, spacing: 0.9, onlyType: false, snap: false, tints: { fescue: -1, spike: -1, red: -1 } };

const KEY_ITEMS = (m: MapId) => `veles-decor-items-${m}`;
const KEY_REM = (m: MapId) => `veles-decor-remove-${m}`;
const KEY_MAP = 'veles-editor-map';
const KEY_PREFS = 'veles-editor-prefs';
export const storedMap = (): MapId => (localStorage.getItem(KEY_MAP) === 'tutorial' ? 'tutorial' : 'main');
export const setStoredMap = (m: MapId) => localStorage.setItem(KEY_MAP, m);

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** предметы в «чистом» виде для файла */
export function cleanItems(items: DecorItem[]): DecorItem[] {
  return items.filter(i => DECOR[i.type]).map(i => {
    const o: DecorItem = { type: i.type, x: r2(i.x), z: r2(i.z) };
    if (i.rot) o.rot = r3(i.rot);
    if (i.scale !== undefined && Math.abs(i.scale - 1) > 0.001) o.scale = r2(i.scale);
    if (i.seed !== undefined) o.seed = i.seed;
    if (i.dy) o.dy = r2(i.dy);
    if (i.tint !== undefined && i.tint >= 0 && tintFamily(i.type)) o.tint = Math.floor(i.tint);
    return o;
  });
}
export function loadStoredItems(m: MapId): DecorItem[] {
  try { const a = JSON.parse(localStorage.getItem(KEY_ITEMS(m)) || '[]'); return Array.isArray(a) ? a.filter((i: DecorItem) => DECOR[i.type]) : []; } catch { return []; }
}
/** зоны удаления в «чистом» виде для файла */
export function cleanRemovals(list: Removal[]): Removal[] {
  const okCat = (k: string) => (ALL_VEG as string[]).includes(k);
  return (Array.isArray(list) ? list : []).filter(q => q && isFinite(q.x) && isFinite(q.z) && q.r > 0).map(q => {
    const o: Removal = { x: r2(q.x), z: r2(q.z), r: r2(Math.max(0.05, q.r)) };
    const k = (q.k ?? []).filter(okCat) as VegCat[];
    o.k = k.length ? k : [...DEFAULT_VEG];
    return o;
  });
}
export function loadStoredRemovals(m: MapId): Removal[] {
  try { return cleanRemovals(JSON.parse(localStorage.getItem(KEY_REM(m)) || '[]')); } catch { return []; }
}
export function buildFile(main: DecorItem[], tutorial: DecorItem[], remMain: Removal[] = [], remTut: Removal[] = []): DecorFile {
  return {
    format: 'veles-decor', version: 2,
    readme: 'Файл редактора декораций «Велеса». maps.<карта>.items — предметы (загрузчик userDecor.ts, UserDecor.setItems); maps.<карта>.remove — зоны удаления РОДНОЙ растительности игры (загрузчик vegEdit.ts: World.removals). Инструкция: INSTRUCTION.md. Координаты x∈[0..160], z∈[0..110] как в World.heightAt; rot — радианы; scale — множитель размера; seed — зерно вида; remove: круг (x, z, r) + категории k.',
    world: { width: MAP_W, height: MAP_H },
    maps: { main: { items: cleanItems(main), remove: cleanRemovals(remMain) }, tutorial: { items: cleanItems(tutorial), remove: cleanRemovals(remTut) } },
  };
}

/** кольцо на земле, повторяющее рельеф */
class GroundRing {
  mesh: THREE.Mesh; private pos: Float32Array; private seg: number;
  constructor(color: number, seg = 72, opacity = 0.95) {
    this.seg = seg; this.pos = new Float32Array((seg + 1) * 2 * 3);
    const idx: number[] = [];
    for (let i = 0; i < seg; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setIndex(idx);
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1000; this.mesh.visible = false;
  }
  set(world: World, x: number, z: number, r: number, w: number) {
    const p = this.pos;
    for (let i = 0; i <= this.seg; i++) {
      const a = (i / this.seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      for (let k = 0; k < 2; k++) {
        const rr = r + (k ? w : -w) * 0.5, px = x + c * rr, pz = z + s * rr, o = (i * 2 + k) * 3;
        p[o] = px; p[o + 1] = Math.max(world.heightAt(px, pz), WATER_LEVEL) + 0.12; p[o + 2] = pz;
      }
    }
    (this.mesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.visible = true;
  }
}

const LIGHT_TINT = [[1.0, 1.0, 0.98], [1.03, 1.0, 0.92], [1.06, 0.95, 0.85], [0.92, 0.99, 1.1]];
const GHOST_UID = 1e9;
interface Snap { items: DecorItem[]; rem: Removal[] }

export class EditorEngine {
  // ---- состояние, видимое интерфейсу ----
  mapId: MapId;
  items: DecorItem[] = [];
  selected = new Set<number>();
  tool: Tool = 'place';
  types: string[] = ['tree_elka'];
  opts: Opts = { ...DEFAULT_OPTS };
  hour = 13;
  seasonF = 1.45;
  quality: Quality = settings.quality;
  shadows = true;
  cursor: { x: number; z: number; h: number; zone: string } | null = null;
  fps = 0;
  version = 0;
  canUndo = false; canRedo = false;
  ready = false;
  worldStats = { trees: 0 };
  /** зоны удаления родной растительности (на этой карте) */
  removals: Removal[] = [];
  vegMode: VegMode = 'remove';
  vegCats: VegCat[] = [...DEFAULT_VEG];
  vegStats: Record<VegCat, number> = { trees: 0, bushes: 0, grass: 0, ferns: 0, flowers: 0, mushrooms: 0, reeds: 0, rocks: 0 };
  private remover!: VegRemover;

  // ---- three ----
  container: HTMLElement;
  renderer!: THREE.WebGLRenderer; scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 1, 0.25, 420);
  post!: Post; world!: World; sky!: Sky; decor!: UserDecor;
  sun!: THREE.DirectionalLight; hemi!: THREE.HemisphereLight;
  cam = { x: 40, z: 62, tx: 40, tz: 62, yaw: 0.55, ty: 0.55, pitch: 0.84, tp: 0.84, dist: 33, td: 33 };

  private listeners = new Set<() => void>();
  private raf = 0; private disposed = false;
  private clock = new THREE.Clock(); private t = 0;
  private keys = new Set<string>();
  private ghost: DecorItem | null = null;
  private list: DecorItem[] = [];
  private brushRing = new GroundRing(0xffe08a, 72, 0.9);
  private selRings: GroundRing[] = [];
  private hoverRing = new GroundRing(0x8ff0ff, 40, 0.9);
  private marqueeEl: HTMLDivElement;
  private ptr = { x: 0, y: 0, inside: false };
  private drag: null | { kind: 'rotate' | 'pan' | 'move' | 'marquee' | 'brush' | 'erase' | 'veg'; sx: number; sy: number; gx: number; gz: number; orig?: Map<number, [number, number]>; moved: boolean; lastX: number; lastZ: number; additive?: boolean } = null;
  private undoStack: Snap[] = []; private redoStack: Snap[] = [];
  private lastCk = { key: '', t: 0 };
  private saveTimer = 0;
  private emitTimer = 0;
  private seasonKey = -1; private shAcc = 0; private shForce = true; private shQx = 0; private shQy = 0; private shDir = new THREE.Vector3();
  private fpsAcc = 0; private fpsN = 0;
  private uidN = 0;
  private rngState = (Math.random() * 2 ** 31) | 0;
  private ro: ResizeObserver;
  private rsW = 0; private rsH = 0;
  private ray = new THREE.Raycaster();
  private _v = new THREE.Vector3();
  private _dayDir = new THREE.Vector3(); private _dir = new THREE.Vector3(); private _col = new THREE.Color(); private _hz = new THREE.Color();
  private _right = new THREE.Vector3(); private _up = new THREE.Vector3(); private _tg = new THREE.Vector3();
  private _moonDir = new THREE.Vector3(-0.45, 0.85, 0.35).normalize(); private _moonCol = new THREE.Color(0x8fb0ff);

  constructor(container: HTMLElement, mapId: MapId) {
    this.container = container; this.mapId = mapId;
    try { const p = JSON.parse(localStorage.getItem(KEY_PREFS) || '{}'); if (typeof p.hour === 'number') this.hour = p.hour; if (typeof p.seasonF === 'number') this.seasonF = p.seasonF; if (p.quality) this.quality = p.quality; if (typeof p.shadows === 'boolean') this.shadows = p.shadows; } catch { /* ignore */ }
    if (this.mapId === 'tutorial') { enableTutorialMap(); this.cam.x = this.cam.tx = 80; this.cam.z = this.cam.tz = 56; }
    installFogPatch();
    settings.quality = this.quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: this.quality === 'low', powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(pixelRatioFor(this.quality));
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;outline:none;touch-action:none';
    container.appendChild(this.renderer.domElement);
    this.marqueeEl = document.createElement('div');
    this.marqueeEl.style.cssText = 'position:absolute;border:1px solid #7dd3fc;background:rgba(125,211,252,.15);pointer-events:none;display:none;z-index:5';
    container.appendChild(this.marqueeEl);

    this.scene.background = new THREE.Color(0x070b10);
    this.scene.fog = new THREE.FogExp2(0x9fb4c4, 0.0055);
    this.post = new Post(this.renderer, this.scene, this.camera, msaaFor(this.quality) || 2);
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera; sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55; sc.near = 1; sc.far = 260;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.06; this.sun.shadow.radius = 3.6; this.sun.shadow.autoUpdate = false;
    this.hemi = new THREE.HemisphereLight(0xbfe0ff, 0x6a7a4a, 1.0);
    this.scene.add(this.sun, this.sun.target, this.hemi);

    World.removals = loadStoredRemovals(mapId); World.vegKeep = true; World.noBatch = true; // убранная растительность и видна, и возвращается в редакторе
    this.removals = World.removals.map(q => ({ ...q }));
    this.world = new World(this.scene);
    this.remover = this.world.vegRemover!;
    this.sky = new Sky(this.scene);
    this.decor = new UserDecor(this.scene, this.world);
    this.scene.add(this.brushRing.mesh, this.hoverRing.mesh);

    this.items = loadStoredItems(mapId);
    for (const it of this.items) it.uid = ++this.uidN;
    this.syncDecor(true);
    this.worldStats.trees = this.world.trees.length;

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown); el.addEventListener('pointermove', this.onMove); el.addEventListener('pointerup', this.onUp); el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('pointerleave', this.onLeave); el.addEventListener('wheel', this.onWheel, { passive: false }); el.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('keydown', this.onKeyDown); window.addEventListener('keyup', this.onKeyUp); window.addEventListener('blur', this.onBlur);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(container);
    this.applyQuality();
    this.resize();
    this.clock.start();
    this.ready = true;
    this.loop();
    this.emit();
  }

  /* ------------------------------------------------------------ подписка для React */
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;
  emit() { this.version++; this.listeners.forEach(f => f()); }
  private emitSoon() { if (this.emitTimer) return; this.emitTimer = window.setTimeout(() => { this.emitTimer = 0; this.emit(); }, 90); }

  /* ------------------------------------------------------------ случайность и предметы */
  private rand() { let t = (this.rngState += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  private newSeed() { return 1 + Math.floor(this.rand() * 999999); }
  private pickType() { return this.types[Math.floor(this.rand() * this.types.length)] ?? 'tree_elka'; }
  private makeItem(type: string, x: number, z: number, o: { jitter?: boolean } = {}): DecorItem {
    const op = this.opts, d = DECOR[type];
    const j = 1 + (this.rand() * 2 - 1) * op.sizeJitter;
    let sx = x, sz = z;
    if (op.snap && !o.jitter) { sx = Math.round(x * 2) / 2; sz = Math.round(z * 2) / 2; }
    void d;
    const fam = tintFamily(type), tn = fam ? op.tints[fam] : -1;
    return { type, x: r2(sx), z: r2(sz), ...(tn >= 0 ? { tint: tn } : {}), rot: r3(op.randRot ? this.rand() * Math.PI * 2 : (op.rot * Math.PI) / 180), scale: r2(clamp(op.size * j, 0.1, 6)), seed: this.newSeed(), uid: ++this.uidN };
  }
  private syncDecor(force = false) {
    void force;
    this.list = this.ghost ? [...this.items, this.ghost] : this.items;
    this.decor.setItems(this.list);
  }
  private refreshGhost() {
    if (this.tool === 'place' && this.cursor && this.types.length) {
      const prevType = this.ghost?.type;
      if (!this.ghost || !this.types.includes(prevType!)) {
        const g = this.makeItem(this.pickType(), this.cursor.x, this.cursor.z); g.uid = GHOST_UID; this.ghost = g;
      } else { this.ghost.x = this.cursor.x; this.ghost.z = this.cursor.z; if (this.opts.snap) { this.ghost.x = Math.round(this.ghost.x * 2) / 2; this.ghost.z = Math.round(this.ghost.z * 2) / 2; } }
      this.syncDecor();
    } else if (this.ghost) { this.ghost = null; this.syncDecor(); }
  }
  /** сбросить заготовку-призрак (новый вид после установки или смены настроек) */
  resetGhost() { this.ghost = null; this.refreshGhost(); }

  /* ------------------------------------------------------------ история и сохранение */
  private snapshot(): Snap { return { items: this.items.map(i => ({ ...i })), rem: this.removals.map(q => ({ ...q, k: q.k ? [...q.k] : undefined })) }; }
  checkpoint(key = '') {
    const now = performance.now();
    if (key && key === this.lastCk.key && now - this.lastCk.t < 900) { this.lastCk.t = now; return; }
    this.lastCk = { key, t: now };
    this.undoStack.push(this.snapshot()); if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = []; this.canUndo = true; this.canRedo = false;
  }
  private restore(s: Snap) {
    const remChanged = JSON.stringify(s.rem) !== JSON.stringify(this.removals);
    this.removals = s.rem; if (remChanged) this.vegApply();
    this.items = s.items.map(i => ({ ...i })); this.selected = new Set([...this.selected].filter(u => this.items.some(i => i.uid === u)));
    this.syncDecor(true); this.changed();
  }
  undo() { const s = this.undoStack.pop(); if (!s) return; this.redoStack.push(this.snapshot()); this.restore(s); this.canUndo = this.undoStack.length > 0; this.canRedo = true; this.emit(); }
  redo() { const s = this.redoStack.pop(); if (!s) return; this.undoStack.push(this.snapshot()); this.restore(s); this.canUndo = true; this.canRedo = this.redoStack.length > 0; this.emit(); }
  /** вызывается после любого изменения списка предметов */
  changed() {
    this.decor.markDirty(); this.shForce = true;
    window.clearTimeout(this.saveTimer); this.saveTimer = window.setTimeout(() => this.flushSave(), 500);
    this.emitSoon();
  }
  flushSave() {
    window.clearTimeout(this.saveTimer);
    try { localStorage.setItem(KEY_ITEMS(this.mapId), JSON.stringify(cleanItems(this.items))); localStorage.setItem(KEY_REM(this.mapId), JSON.stringify(cleanRemovals(this.removals))); } catch (e) { console.warn('save failed', e); }
  }
  savePrefs() { try { localStorage.setItem(KEY_PREFS, JSON.stringify({ hour: this.hour, seasonF: this.seasonF, quality: this.quality, shadows: this.shadows })); } catch { /* ignore */ } }

  /** загрузить файл карты (обе карты); текущая заменяется сразу, вторая — в хранилище */
  importFile(text: string): string {
    let data: any; try { data = JSON.parse(text); } catch { return 'Файл не похож на JSON.'; }
    const norm = (a: any): DecorItem[] => (Array.isArray(a) ? a : []).filter((i: any) => i && DECOR[i.type] && isFinite(i.x) && isFinite(i.z)).map((i: any) => ({ type: i.type, x: +i.x, z: +i.z, rot: i.rot ?? 0, scale: i.scale ?? 1, seed: i.seed ?? this.newSeed(), dy: i.dy ?? 0, ...(Number.isInteger(i.tint) && i.tint >= 0 ? { tint: i.tint } : {}) }));
    let main: DecorItem[] | null = null, tut: DecorItem[] | null = null, remMain: Removal[] | null = null, remTut: Removal[] | null = null;
    if (data?.maps) { main = norm(data.maps.main?.items); tut = norm(data.maps.tutorial?.items); remMain = cleanRemovals(data.maps.main?.remove ?? []); remTut = cleanRemovals(data.maps.tutorial?.remove ?? []); }
    else if (Array.isArray(data?.items)) { if (this.mapId === 'main') { main = norm(data.items); remMain = cleanRemovals(data.remove ?? []); } else { tut = norm(data.items); remTut = cleanRemovals(data.remove ?? []); } }
    else return 'В файле нет списка предметов.';
    const other: MapId = this.mapId === 'main' ? 'tutorial' : 'main', mine = this.mapId === 'main' ? main : tut, oth = this.mapId === 'main' ? tut : main;
    const remMine = this.mapId === 'main' ? remMain : remTut, remOth = this.mapId === 'main' ? remTut : remMain;
    if (oth) localStorage.setItem(KEY_ITEMS(other), JSON.stringify(cleanItems(oth)));
    if (remOth) localStorage.setItem(KEY_REM(other), JSON.stringify(remOth));
    if (mine || remMine) {
      this.checkpoint();
      if (mine) { this.items = mine.map(i => ({ ...i, uid: ++this.uidN })); this.selected.clear(); this.syncDecor(true); }
      if (remMine) { this.removals = remMine; this.vegApply(); }
      this.changed(); this.flushSave();
    }
    const nr = (m: Removal[] | null) => (m ? m.length : '—');
    return `Загружено: основная карта — ${main?.length ?? '—'} предм., ${nr(remMain)} зон удаления; обучающая — ${tut?.length ?? '—'} предм., ${nr(remTut)} зон удаления.`;
  }
  /** оба списка для экспорта: текущая карта из памяти, вторая из хранилища */
  exportFile(): DecorFile {
    this.flushSave();
    const m = this.mapId === 'main';
    const main = m ? this.items : loadStoredItems('main'), tut = !m ? this.items : loadStoredItems('tutorial');
    return buildFile(main, tut, m ? this.removals : loadStoredRemovals('main'), !m ? this.removals : loadStoredRemovals('tutorial'));
  }
  clearAll() { if (!this.items.length) return; this.checkpoint(); this.items = []; this.selected.clear(); this.syncDecor(true); this.changed(); this.emit(); }

  /* ------------------------------------------------------------ родная растительность игры */
  /** полный пересчёт убранной растительности (после отмены, возврата, загрузки файла) */
  vegApply() {
    this.remover.apply(this.removals, this.seasonF % 4);
    this.vegStats = { ...this.remover.stats }; this.shForce = true;
  }
  setVegMode(m: VegMode) { this.vegMode = m; this.emit(); }
  toggleVegCat(c: VegCat) {
    const has = this.vegCats.includes(c);
    this.vegCats = has ? (this.vegCats.length > 1 ? this.vegCats.filter(x => x !== c) : this.vegCats) : [...this.vegCats, c];
    this.emit();
  }
  setVegCats(cats: VegCat[]) { this.vegCats = cats.length ? cats : this.vegCats; this.emit(); }
  clearRemovals() { if (!this.removals.length) return; this.checkpoint(); this.removals = []; this.vegApply(); this.changed(); this.emit(); }
  /** убрать с карты всю растительность выбранных категорий (одной зоной на всю карту) */
  removeEverywhere(cats: VegCat[]) {
    this.checkpoint(); this.addRemoval({ x: MAP_W / 2, z: MAP_H / 2, r: Math.hypot(MAP_W, MAP_H) / 2 + 40, k: [...cats] }, false);
    this.remover.apply(this.removals, this.seasonF % 4); this.vegStats = { ...this.remover.stats }; this.shForce = true; this.changed(); this.emit();
  }
  private addRemoval(q: Removal, merge = true) {
    const k = q.k ?? [];
    if (merge) for (const o of this.removals) { // уже перекрыто большей зоной с теми же категориями
      if (o.r >= q.r + Math.hypot(o.x - q.x, o.z - q.z) && k.every(c => o.k?.includes(c))) return;
    }
    this.removals.push({ x: r2(q.x), z: r2(q.z), r: r2(q.r), k: [...k] });
  }
  private vegPaint(cx: number, cz: number, first: boolean) {
    const R = this.opts.radius, cats = this.vegCats;
    if (first || !this.lastCk.key.startsWith('veg') || performance.now() - this.lastCk.t > 1500) this.checkpoint('veg' + Math.floor(performance.now() / 2000)); else this.lastCk.t = performance.now();
    if (this.vegMode === 'remove') {
      const q: Removal = { x: cx, z: cz, r: R, k: [...cats] };
      this.addRemoval(q);
      this.remover.apply([q], this.seasonF % 4, true);
      this.shForce = true; this.changed();
    } else if (this.vegMode === 'restore') {
      let ch = false; const next: Removal[] = [];
      for (const q of this.removals) {
        const near = Math.hypot(q.x - cx, q.z - cz) <= R + q.r * 0.25, kk = (q.k ?? []).filter(c => !cats.includes(c));
        if (near && kk.length !== (q.k ?? []).length) { ch = true; if (kk.length) next.push({ ...q, k: kk }); } else next.push(q);
      }
      if (ch) { this.removals = next; this.vegApply(); this.changed(); }
    } else {
      const hits = scanBase(this.world, cats, cx, cz, R, () => this.rand());
      if (!hits.length) return;
      for (const h of hits) { this.items.push({ ...h.item, uid: ++this.uidN }); this.addRemoval(h.rem, false); }
      this.remover.apply(hits.map(h => h.rem), this.seasonF % 4, true);
      this.syncDecor(true); this.changed();
    }
    this.vegStats = { ...this.remover.stats }; this.emitSoon();
  }
  /** заменить тип у выбранных предметов (размер, поворот и место остаются) */
  replaceSelectedWith(type: string) {
    const s = this.selectedItems(); if (!s.length || !DECOR[type]) return; this.checkpoint();
    for (const i of s) { i.type = type; i.seed = this.newSeed(); if (!tintFamily(type)) delete i.tint; }
    this.syncDecor(true); this.changed(); this.updateRings(); this.emit();
  }

  /* ------------------------------------------------------------ управление из интерфейса */
  setTool(t: Tool) { this.tool = t; if (t !== 'select') this.selected.clear(); this.refreshGhost(); this.updateRings(); this.emit(); }
  setTypes(types: string[]) { this.types = types; this.ghost = null; this.refreshGhost(); this.emit(); }
  setOpts(p: Partial<Opts>) {
    this.opts = { ...this.opts, ...p };
    if (this.ghost && ('size' in p || 'sizeJitter' in p || 'randRot' in p || 'rot' in p || 'tints' in p)) { this.ghost = null; this.refreshGhost(); }
    this.emit();
  }
  setHour(h: number) { this.hour = h; this.shForce = true; this.savePrefs(); this.emit(); }
  setSeason(s: number) { this.seasonF = clamp(s, 0, 3.999); this.savePrefs(); this.emit(); }
  setQuality(q: Quality) { this.quality = q; updateSettings({ quality: q }); this.applyQuality(); this.savePrefs(); this.emit(); }
  setShadows(on: boolean) { this.shadows = on; this.applyQuality(); this.savePrefs(); this.emit(); }
  applyQuality() {
    const q = this.quality;
    this.renderer.setPixelRatio(pixelRatioFor(q));
    this.post.setSamples(msaaFor(q) || 2);
    this.sun.castShadow = this.shadows && q !== 'low';
    this.post.setAO(q === 'high');
    this.world.setGrassQuality(q);
    this.sun.shadow.radius = q === 'high' ? 3.4 : 2.4;
    const sz = q === 'high' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== sz) { this.sun.shadow.mapSize.set(sz, sz); this.sun.shadow.map?.dispose(); (this.sun.shadow as any).map = null; }
    this.shForce = true; this.rsW = 0; this.resize();
  }
  focusOn(x: number, z: number) { this.cam.tx = x; this.cam.tz = z; }
  focusSelection() {
    const s = this.items.filter(i => this.selected.has(i.uid!)); if (!s.length) return;
    this.cam.tx = s.reduce((a, i) => a + i.x, 0) / s.length; this.cam.tz = s.reduce((a, i) => a + i.z, 0) / s.length;
  }
  selectedItems() { return this.items.filter(i => this.selected.has(i.uid!)); }
  select(uids: number[]) { this.selected = new Set(uids); this.updateRings(); this.emit(); }
  deleteSelected() {
    if (!this.selected.size) return; this.checkpoint();
    this.items = this.items.filter(i => !this.selected.has(i.uid!)); this.selected.clear(); this.syncDecor(true); this.changed(); this.updateRings(); this.emit();
  }
  duplicateSelected() {
    const s = this.selectedItems(); if (!s.length) return; this.checkpoint();
    const copies = s.map(i => ({ ...i, x: r2(clamp(i.x + 1.5, 0.5, MAP_W - 0.5)), z: r2(clamp(i.z + 1.5, 0.5, MAP_H - 0.5)), seed: this.newSeed(), uid: ++this.uidN }));
    this.items.push(...copies); this.selected = new Set(copies.map(c => c.uid!)); this.syncDecor(true); this.changed(); this.updateRings(); this.emit();
  }
  rotateSelected(deg: number) {
    const s = this.selectedItems(); if (!s.length) return; this.checkpoint('rot');
    for (const i of s) i.rot = r3(((i.rot ?? 0) + (deg * Math.PI) / 180) % (Math.PI * 2));
    this.changed(); this.emit();
  }
  /** множитель размера для всех выбранных */
  scaleSelected(k: number) { const s = this.selectedItems(); if (!s.length) return; this.checkpoint('scale'); for (const i of s) i.scale = r2(clamp((i.scale ?? 1) * k, 0.1, 8)); this.changed(); this.emit(); }
  setScaleSelected(v: number) { const s = this.selectedItems(); if (!s.length) return; this.checkpoint('scale'); for (const i of s) i.scale = r2(clamp(v, 0.1, 8)); this.changed(); this.emit(); }
  setRotSelected(deg: number) { const s = this.selectedItems(); if (!s.length) return; this.checkpoint('rot'); for (const i of s) i.rot = r3((deg * Math.PI) / 180); this.changed(); this.emit(); }
  /** оттенок травы для выбранных предметов данного семейства (-1 — вернуть «авто») */
  setTintSelected(fam: TintFamily, v: number) { const s = this.selectedItems().filter(i => tintFamily(i.type) === fam); if (!s.length) return; this.checkpoint(); for (const i of s) { if (v < 0) delete i.tint; else i.tint = v; } this.changed(); this.emit(); }
  setDySelected(v: number) { const s = this.selectedItems(); if (!s.length) return; this.checkpoint('dy'); for (const i of s) i.dy = r2(clamp(v, -3, 6)); this.changed(); this.emit(); }
  reseedSelected() { const s = this.selectedItems(); if (!s.length) return; this.checkpoint(); for (const i of s) i.seed = this.newSeed(); this.changed(); this.emit(); }
  selectAllOfType(type: string) { this.selected = new Set(this.items.filter(i => i.type === type).map(i => i.uid!)); this.tool = 'select'; this.refreshGhost(); this.updateRings(); this.emit(); }
  countByType() { const m: Record<string, number> = {}; for (const i of this.items) m[i.type] = (m[i.type] ?? 0) + 1; return m; }

  /* ------------------------------------------------------------ ввод */
  private canvasXY(e: PointerEvent | WheelEvent) { const r = this.renderer.domElement.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; }
  /** точка на земле (или на воде) под курсором — марш по лучу */
  pickGround(px: number, py: number, w: number, h: number) {
    this.ray.setFromCamera(new THREE.Vector2((px / w) * 2 - 1, -(py / h) * 2 + 1), this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction, W = MAP_W, H = MAP_H;
    const surf = (x: number, z: number) => Math.max(this.world.heightAt(x, z), WATER_LEVEL);
    let prev = 0, t = 0, hit = false;
    for (; t < 400; ) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y < surf(x, z)) { hit = true; break; }
      prev = t; t += clamp(t * 0.012, 0.35, 2.5);
    }
    if (!hit) return null;
    let a = prev, b = t;
    for (let i = 0; i < 16; i++) { const m = (a + b) / 2, x = o.x + d.x * m, y = o.y + d.y * m, z = o.z + d.z * m; if (y < surf(x, z)) b = m; else a = m; }
    const x = o.x + d.x * b, z = o.z + d.z * b;
    if (x < 0 || z < 0 || x > W || z > H) return null;
    return { x, z };
  }
  private updateCursor(e: PointerEvent) {
    const p = this.canvasXY(e); this.ptr = { x: p.x, y: p.y, inside: true };
    const g = this.pickGround(p.x, p.y, p.w, p.h);
    if (g) { const h = this.world.heightAt(g.x, g.z); this.cursor = { x: g.x, z: g.z, h, zone: ZONES[this.world.zoneAt(g.x, g.z)]?.name ?? '' }; } else this.cursor = null;
    return g;
  }
  private onDown = (e: PointerEvent) => {
    this.renderer.domElement.focus?.();
    const p = this.canvasXY(e), g = this.updateCursor(e);
    if (e.button === 2) { this.drag = { kind: 'rotate', sx: e.clientX, sy: e.clientY, gx: 0, gz: 0, moved: false, lastX: 0, lastZ: 0 }; this.capture(e); return; }
    if (e.button === 1 || (e.button === 0 && this.keys.has('Space'))) { this.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, gx: 0, gz: 0, moved: false, lastX: 0, lastZ: 0 }; this.capture(e); e.preventDefault(); return; }
    if (e.button !== 0) return;
    this.capture(e);
    if (this.tool === 'place') { if (g && this.ghost) this.commitPlace(); return; }
    if (this.tool === 'brush') { if (g) { this.drag = { kind: 'brush', sx: e.clientX, sy: e.clientY, gx: g.x, gz: g.z, moved: false, lastX: g.x, lastZ: g.z }; this.stamp(g.x, g.z); } return; }
    if (this.tool === 'erase') { if (g) { this.drag = { kind: 'erase', sx: e.clientX, sy: e.clientY, gx: g.x, gz: g.z, moved: false, lastX: g.x, lastZ: g.z }; this.eraseAt(g.x, g.z, true); } return; }
    if (this.tool === 'veg') { if (g) { this.drag = { kind: 'veg', sx: e.clientX, sy: e.clientY, gx: g.x, gz: g.z, moved: false, lastX: g.x, lastZ: g.z }; this.vegPaint(g.x, g.z, true); } return; }
    // select
    const hit = this.itemAtScreen(p.x, p.y, p.w, p.h);
    if (hit) {
      if (e.shiftKey) { if (this.selected.has(hit.uid!)) this.selected.delete(hit.uid!); else this.selected.add(hit.uid!); }
      else if (!this.selected.has(hit.uid!)) this.selected = new Set([hit.uid!]);
      this.updateRings(); this.emit();
      if (g && this.selected.has(hit.uid!)) {
        const orig = new Map<number, [number, number]>(); for (const i of this.selectedItems()) orig.set(i.uid!, [i.x, i.z]);
        this.drag = { kind: 'move', sx: e.clientX, sy: e.clientY, gx: g.x, gz: g.z, orig, moved: false, lastX: 0, lastZ: 0 };
      }
    } else {
      this.drag = { kind: 'marquee', sx: p.x, sy: p.y, gx: 0, gz: 0, moved: false, lastX: 0, lastZ: 0, additive: e.shiftKey };
      if (!e.shiftKey && this.selected.size) { this.selected.clear(); this.updateRings(); this.emit(); }
    }
  };
  private capture(e: PointerEvent) { try { this.renderer.domElement.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
  private onMove = (e: PointerEvent) => {
    const g = this.updateCursor(e), d = this.drag;
    if (d) {
      if (d.kind === 'rotate') {
        const dx = e.clientX - d.sx, dy = e.clientY - d.sy; d.sx = e.clientX; d.sy = e.clientY;
        this.cam.ty -= dx * 0.0055; this.cam.yaw = this.cam.ty; this.cam.tp = clamp(this.cam.tp + dy * 0.0045, 0.18, 1.52); this.cam.pitch = this.cam.tp;
      } else if (d.kind === 'pan') {
        const dx = e.clientX - d.sx, dy = e.clientY - d.sy; d.sx = e.clientX; d.sy = e.clientY;
        const wpp = (2 * this.cam.dist * Math.tan((42 / 2) * Math.PI / 180)) / (this.rsH || 800);
        const sy = Math.sin(this.cam.yaw), cy = Math.cos(this.cam.yaw), k = wpp / Math.max(0.35, Math.sin(this.cam.pitch));
        this.cam.tx += -dx * cy * wpp - dy * sy * k;
        this.cam.tz += dx * sy * wpp - dy * cy * k;
        this.cam.x = this.cam.tx; this.cam.z = this.cam.tz;
      } else if (d.kind === 'move' && g && d.orig) {
        const mx = g.x - d.gx, mz = g.z - d.gz;
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4) { d.moved = true; this.checkpoint(); }
        if (d.moved) {
          for (const i of this.items) { const o = d.orig.get(i.uid!); if (o) { i.x = r2(clamp(o[0] + mx, 0.3, MAP_W - 0.3)); i.z = r2(clamp(o[1] + mz, 0.3, MAP_H - 0.3)); } }
          this.decor.markDirty(); this.shForce = true; this.changed();
        }
      } else if (d.kind === 'brush' && g) {
        if (Math.hypot(g.x - d.lastX, g.z - d.lastZ) > Math.max(1.2, this.opts.radius * 0.55)) { d.lastX = g.x; d.lastZ = g.z; this.stamp(g.x, g.z); }
      } else if (d.kind === 'erase' && g) {
        this.eraseAt(g.x, g.z, false);
      } else if (d.kind === 'veg' && g) {
        if (Math.hypot(g.x - d.lastX, g.z - d.lastZ) > Math.max(0.35, this.opts.radius * 0.4)) { d.lastX = g.x; d.lastZ = g.z; this.vegPaint(g.x, g.z, false); }
      } else if (d.kind === 'marquee') {
        const p = this.canvasXY(e); d.moved = true;
        const x0 = Math.min(d.sx, p.x), y0 = Math.min(d.sy, p.y), x1 = Math.max(d.sx, p.x), y1 = Math.max(d.sy, p.y);
        Object.assign(this.marqueeEl.style, { display: 'block', left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
      }
    }
    this.refreshGhost(); this.emitSoon();
  };
  private onUp = (e: PointerEvent) => {
    const d = this.drag; this.drag = null;
    try { this.renderer.domElement.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (!d) return;
    if (d.kind === 'marquee') {
      this.marqueeEl.style.display = 'none';
      const p = this.canvasXY(e);
      if (Math.hypot(p.x - d.sx, p.y - d.sy) > 5) {
        const x0 = Math.min(d.sx, p.x), y0 = Math.min(d.sy, p.y), x1 = Math.max(d.sx, p.x), y1 = Math.max(d.sy, p.y);
        const sel = new Set(d.additive ? this.selected : []);
        for (const i of this.items) { const s = this.project(i, p.w, p.h); if (s && s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1) sel.add(i.uid!); }
        this.selected = sel; this.updateRings(); this.emit();
      }
    }
    if (d.kind === 'move' && d.moved) { this.changed(); this.emit(); }
  };
  private onLeave = () => { this.ptr.inside = false; this.cursor = null; this.refreshGhost(); this.emit(); };
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    this.cam.td = clamp(this.cam.td * Math.exp(dy * 0.0011), 5, 150);
  };
  private isTyping(e: KeyboardEvent) { const t = e.target as HTMLElement | null; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
  private onKeyDown = (e: KeyboardEvent) => {
    if (this.isTyping(e)) return;
    const k = e.code;
    if (k === 'Space') e.preventDefault();
    this.keys.add(k);
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && k === 'KeyZ') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
    if (ctrl && k === 'KeyY') { e.preventDefault(); this.redo(); return; }
    if (ctrl && k === 'KeyD') { e.preventDefault(); this.duplicateSelected(); return; }
    if (ctrl && k === 'KeyA') { e.preventDefault(); this.selected = new Set(this.items.map(i => i.uid!)); this.tool = 'select'; this.refreshGhost(); this.updateRings(); this.emit(); return; }
    if (ctrl) return;
    if (k === 'Delete' || k === 'Backspace') { this.deleteSelected(); return; }
    if (k === 'KeyV') this.setTool('select'); else if (k === 'KeyB') this.setTool('place'); else if (k === 'KeyG') this.setTool('brush'); else if (k === 'KeyX') this.setTool('erase'); else if (k === 'KeyT') this.setTool('veg');
    else if (k === 'Escape') { if (this.selected.size) { this.selected.clear(); this.updateRings(); this.emit(); } else this.setTool('select'); }
    else if (k === 'KeyR') { if (this.selected.size) this.rotateSelected(e.shiftKey ? -15 : 15); else if (this.tool === 'place') { this.opts.randRot = false; this.opts.rot = (this.opts.rot + (e.shiftKey ? -15 : 15) + 360) % 360; this.ghost = null; this.refreshGhost(); this.emit(); } }
    else if (k === 'BracketLeft') { this.tool === 'select' ? this.scaleSelected(1 / 1.1) : this.setOpts({ radius: clamp(this.opts.radius - 1, 1, 30) }); }
    else if (k === 'BracketRight') { this.tool === 'select' ? this.scaleSelected(1.1) : this.setOpts({ radius: clamp(this.opts.radius + 1, 1, 30) }); }
    else if (k === 'KeyF') this.focusSelection();
  };
  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.code); };
  private onBlur = () => { this.keys.clear(); };

  /* ------------------------------------------------------------ действия инструментов */
  private commitPlace() {
    const g = this.ghost!; this.checkpoint();
    const it = { ...g, uid: ++this.uidN }; this.items.push(it);
    this.ghost = null; this.refreshGhost(); this.syncDecor(true); this.changed(); this.emit();
  }
  private stamp(cx: number, cz: number) {
    if (!this.types.length) return; this.checkpoint();
    const op = this.opts, tries = op.count * 4; let made = 0;
    const R = op.radius;
    for (let n = 0; n < tries && made < op.count; n++) {
      const a = this.rand() * Math.PI * 2, rr = Math.sqrt(this.rand()) * R, x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      if (x < 0.5 || z < 0.5 || x > MAP_W - 0.5 || z > MAP_H - 0.5) continue;
      const type = this.pickType(), d = DECOR[type]; if (!d) continue;
      const h = this.world.heightAt(x, z);
      if (!d.float && h < 0.04 && type !== 'reed' && type !== 'flora_cattail') continue;
      const it = this.makeItem(type, x, z, { jitter: true });
      const minD = d.r * (it.scale ?? 1) * op.spacing * (d.cat === 'trees' || d.cat === 'rocks' ? 1.2 : 0.7);
      let ok = true;
      for (const o of this.items) { const od = DECOR[o.type]; const lim = Math.min(minD, (od ? od.r * (o.scale ?? 1) : 0.5) * 0.5 + minD * 0.5); if (Math.abs(o.x - x) < lim && Math.abs(o.z - z) < lim && Math.hypot(o.x - x, o.z - z) < lim) { ok = false; break; } }
      if (!ok) continue;
      this.items.push(it); made++;
    }
    if (made) { this.syncDecor(true); this.changed(); }
  }
  private eraseAt(cx: number, cz: number, first: boolean) {
    const R = this.opts.radius, only = this.opts.onlyType ? new Set(this.types) : null;
    const keep: DecorItem[] = []; let n = 0;
    for (const i of this.items) {
      const d = DECOR[i.type], rr = R + (d ? d.r * (i.scale ?? 1) * 0.3 : 0);
      if (Math.hypot(i.x - cx, i.z - cz) < rr && (!only || only.has(i.type))) n++; else keep.push(i);
    }
    if (!n) return;
    if (first || !this.lastCk.key.startsWith('erase') || performance.now() - this.lastCk.t > 1500) this.checkpoint('erase' + Math.floor(performance.now() / 2000)); else this.lastCk.t = performance.now();
    this.items = keep; this.syncDecor(true); this.changed();
  }
  private project(it: DecorItem, w: number, h: number) {
    const d = DECOR[it.type]; const v = this._v.set(it.x, this.decor.groundY(it) + (d ? Math.min(2.5, d.r * (it.scale ?? 1) * 0.8) : 0.5), it.z).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, z: v.z };
  }
  private itemAtScreen(px: number, py: number, w: number, h: number): DecorItem | null {
    let best: DecorItem | null = null, bd = Infinity;
    for (const i of this.items) {
      const s = this.project(i, w, h); if (!s) continue;
      const d = DECOR[i.type]; const pr = Math.max(14, Math.min(90, ((d?.r ?? 0.5) * (i.scale ?? 1) * 0.9 * h) / (2 * Math.tan((42 / 2) * Math.PI / 180) * Math.max(1, this.camDistTo(i)))));
      const dist = Math.hypot(s.x - px, s.y - py);
      if (dist < pr && dist < bd) { bd = dist; best = i; }
    }
    return best;
  }
  private camDistTo(i: DecorItem) { return Math.hypot(this.camera.position.x - i.x, this.camera.position.z - i.z, this.camera.position.y - this.world.heightAt(i.x, i.z)); }

  private updateRings() {
    const sel = this.selectedItems().slice(0, 160);
    while (this.selRings.length < sel.length) { const r = new GroundRing(0xffd24a, 40, 0.95); this.selRings.push(r); this.scene.add(r.mesh); }
    this.selRings.forEach((r, i) => {
      const it = sel[i];
      if (!it) { r.mesh.visible = false; return; }
      const d = DECOR[it.type]; const rad = Math.max(0.5, (d?.r ?? 0.5) * (it.scale ?? 1) * (d && d.cat === 'trees' ? 0.9 : 1.15));
      r.set(this.world, it.x, it.z, rad, Math.max(0.12, rad * 0.07));
    });
  }

  /* ------------------------------------------------------------ кадр */
  resize = () => {
    const w = this.container.clientWidth || window.innerWidth, h = this.container.clientHeight || window.innerHeight, pr = this.renderer.getPixelRatio();
    if (w === this.rsW && h === this.rsH && pr === this.rsPR) return;
    this.rsW = w; this.rsH = h; this.rsPR = pr;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.post.setSize(w, h);
  };
  private rsPR = 0;

  private updateCamera(dt: number) {
    const c = this.cam, k = Math.min(1, dt * 10);
    // клавиатура: WASD / стрелки — движение, Q/E — поворот
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2.6 : 1;
    let mx = 0, mz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1; if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1; if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (mx || mz) {
      const sp = c.dist * 0.9 * fast * dt, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
      c.tx += (mx * cy + mz * sy) * sp; c.tz += (-mx * sy + mz * cy) * sp;
    }
    if (this.keys.has('KeyQ')) c.ty += dt * 1.6; if (this.keys.has('KeyE')) c.ty -= dt * 1.6;
    c.tx = clamp(c.tx, -10, MAP_W + 10); c.tz = clamp(c.tz, -10, MAP_H + 10);
    c.x += (c.tx - c.x) * k; c.z += (c.tz - c.z) * k; c.dist += (c.td - c.dist) * k; c.yaw += (c.ty - c.yaw) * k; c.pitch += (c.tp - c.pitch) * k;
    const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    const gy = Math.max(0.3, this.world.heightAt(c.x, c.z));
    this.camera.position.set(c.x + Math.sin(c.yaw) * cp * c.dist, gy + sp * c.dist, c.z + Math.cos(c.yaw) * cp * c.dist);
    this.camera.lookAt(c.x, gy, c.z);
    const ext = clamp(c.dist * 0.85 + 10, 34, 72), shc = this.sun.shadow.camera;
    if (Math.abs(shc.right - ext) > 0.75) { shc.left = -ext; shc.right = ext; shc.top = ext; shc.bottom = -ext; shc.updateProjectionMatrix(); this.shForce = true; }
  }

  private updateLighting() {
    const h = this.hour, d = h < 4 ? 0 : h < 6 ? smooth(4, 6, h) : h < 18 ? 1 : h < 20 ? 1 - smooth(18, 20, h) : 0;
    const night = 1 - d, t = clamp((h - 5) / 14, 0, 1), elev = Math.sin(Math.PI * t) * 0.85 + 0.15, az = (t - 0.5) * Math.PI * 1.1;
    const _dayDir = this._dayDir, _dir = this._dir, _col = this._col, _hz = this._hz;
    _dayDir.set(Math.sin(az), 0.3 + elev * 0.42, 0.75 - Math.cos(az) * 0.25).normalize();
    _dir.copy(_dayDir).lerp(this._moonDir, night).normalize();
    const f = this.seasonF % 4, sIdx = Math.floor(f), nx = (sIdx + 1) % 4, sf = smooth(0.8, 1, f - sIdx);
    const ta = LIGHT_TINT[sIdx], tb = LIGHT_TINT[nx];
    _col.setRGB(1, (0.6 + 0.4 * Math.min(1, elev * 1.4)) * 0.97, (0.34 + 0.66 * Math.min(1, elev * 1.6)) * 0.86).lerp(this._moonCol, night);
    _col.r *= lerp(ta[0], tb[0], sf); _col.g *= lerp(ta[1], tb[1], sf); _col.b *= lerp(ta[2], tb[2], sf);
    this.sun.color.copy(_col);
    this.sun.intensity = lerp(1.0, 2.9 * (0.5 + 0.5 * Math.min(1, elev * 1.5)), d);
    const sc = this.sun.shadow.camera, texel = (2 * sc.right) / this.sun.shadow.mapSize.x;
    this._right.set(0, 1, 0).cross(_dir).normalize(); this._up.crossVectors(_dir, this._right);
    const px = this.cam.x, pz = this.cam.z, tx = px * this._right.x + pz * this._right.z, ty = px * this._up.x + pz * this._up.z;
    const qx = Math.round(tx / texel) * texel, qy = Math.round(ty / texel) * texel;
    this._tg.set(px, 0, pz).addScaledVector(this._right, qx - tx).addScaledVector(this._up, qy - ty);
    this.sun.target.position.copy(this._tg); this.sun.position.copy(this._tg).addScaledVector(_dir, 110);
    if (qx !== this.shQx || qy !== this.shQy || _dir.distanceToSquared(this.shDir) > 4e-6) { this.shQx = qx; this.shQy = qy; this.shDir.copy(_dir); this.shForce = true; }
    this.hemi.color.setRGB(lerp(0.34, 0.62, d), lerp(0.46, 0.8, d), lerp(0.78, 1.0, d));
    this.hemi.groundColor.setRGB(lerp(0.17, 0.52, d), lerp(0.19, 0.45, d), lerp(0.24, 0.23, d));
    const season = Math.floor(f) % 4;
    this.hemi.intensity = lerp(0.85, 0.84, d) * (season === 3 ? 1.08 : 1);
    this.renderer.toneMappingExposure = lerp(1.15, 1.0, d);
    const dusk = Math.max(0, 1 - Math.abs(d * 2 - 1)) * (d > 0.001 && d < 0.999 ? 1 : 0);
    _hz.setRGB(lerp(0.03, 0.56, d) + dusk * 0.2, lerp(0.045, 0.68, d) + dusk * 0.07, lerp(0.1, 0.8, d) - dusk * 0.1);
    const fg = this.scene.fog as THREE.FogExp2, winter = season === 3 ? 1 : 0;
    fg.color.copy(_hz).lerp(_col.setRGB(0.7, 0.74, 0.8), winter * 0.35 * d); fg.density = lerp(0.0058, 0.0037, d) * (1 + winter * 0.18);
    (this.scene.background as THREE.Color).setRGB(0.011, 0.015, 0.032).multiplyScalar(lerp(0.42, 1, d));
    lookU.uRimCol.value.setRGB(lerp(0.045, 0.19, d), lerp(0.07, 0.27, d), lerp(0.16, 0.4, d));
    lookU.uSunW.value.copy(_dir); lookU.uSunC.value.copy(this.sun.color).multiplyScalar(0.35 + 0.65 * d);
    const ts = performance.now() / 1000;
    SNOW_U.value = snowCover(this.seasonF);
    TREE_U.uTime.value = ts % 1000; TREE_U.uSunDir.value.copy(_dir); TREE_U.uSunCol.value.copy(this.sun.color).multiplyScalar(Math.min(1, this.sun.intensity / 2.4));
    fogU.fogTime.value = ts % 4000; fogU.fogLum.value = lerp(0.42, 1, d);
    this.post.update(night, ts);
    return d;
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, this.clock.getDelta()); this.t += dt;
    this.fpsAcc += dt; this.fpsN++; if (this.fpsAcc > 0.5) { this.fps = Math.round(this.fpsN / this.fpsAcc); this.fpsAcc = 0; this.fpsN = 0; this.emitSoon(); }
    this.updateCamera(dt);
    const d = this.updateLighting();
    const cam = this.camera; cam.updateMatrixWorld();
    const sf = this.seasonF % 4;
    if (Math.abs(sf - this.seasonKey) > 0.004 || this.seasonKey < 0) { this.seasonKey = sf; this.world.applySeason(sf); this.shForce = true; }
    if (this.world.setLeaf(this.seasonF)) this.shForce = true;
    if (this.world.updateForestView(cam)) this.shForce = true;
    this.world.update(this.t);
    this.world.trampleUpdate(dt, [], this.cam.x, this.cam.z);
    if (this.decor.update(this.seasonF, this.t)) this.shForce = true;
    this.sky.update({ dt, camX: this.cam.x, camZ: this.cam.z, seasonF: this.seasonF, season: (Math.floor(this.seasonF) % 4) as 0 | 1 | 2 | 3, night: 1 - d, leafFall: this.world.leafFall, pixelRatio: this.renderer.getPixelRatio() });
    // кольца
    const showBrush = !!this.cursor && (this.tool === 'brush' || this.tool === 'erase' || this.tool === 'veg');
    this.brushRing.mesh.visible = showBrush;
    if (showBrush) {
      this.brushRing.set(this.world, this.cursor!.x, this.cursor!.z, this.opts.radius, 0.16);
      (this.brushRing.mesh.material as THREE.MeshBasicMaterial).color.set(this.tool === 'erase' ? 0xff7a6a : this.tool === 'veg' ? (this.vegMode === 'remove' ? 0xff4a3a : this.vegMode === 'restore' ? 0x6aff8a : 0x6ab8ff) : 0xffe08a);
    }
    if (this.tool === 'select' && this.cursor && !this.drag) {
      const hit = this.itemAtScreen(this.ptr.x, this.ptr.y, this.rsW, this.rsH);
      if (hit && !this.selected.has(hit.uid!)) { const dd = DECOR[hit.type]; this.hoverRing.set(this.world, hit.x, hit.z, Math.max(0.5, (dd?.r ?? 0.5) * (hit.scale ?? 1)), 0.12); } else this.hoverRing.mesh.visible = false;
    } else this.hoverRing.mesh.visible = false;
    if (this.selected.size && this.drag?.kind === 'move') this.updateRings();
    // тени
    this.shAcc += dt;
    if (this.sun.castShadow && (this.shForce || this.shAcc > 0.12)) { this.sun.shadow.needsUpdate = true; this.shAcc = 0; this.shForce = false; }
    this.renderer.info.reset();
    this.post.setShocks([]);
    this.post.render(dt);
  };

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); this.ro.disconnect(); this.flushSave();
    window.removeEventListener('keydown', this.onKeyDown); window.removeEventListener('keyup', this.onKeyUp); window.removeEventListener('blur', this.onBlur);
    this.post.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); this.marqueeEl.remove();
  }
}
