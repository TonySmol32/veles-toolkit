/* =====================================================================
   vegEdit.ts — удаление «родной» растительности мира «Велеса» (то, что игра создаёт сама).

   Этот файл — и движок редактора, и загрузчик для самой игры: один и тот же код убирает растения
   в редакторе и в игре, поэтому картинка совпадает 1:1.

   Что делает: по списку «зон удаления» (Removal) убирает из построенного World деревья, кусты,
   траву, папоротники, цветы, грибы, тростник и (по желанию) камни. Генератор мира при этом НЕ меняется:
   все случайные числа тратятся ровно так же, как раньше, поэтому остальная растительность остаётся на
   тех же местах, а сохранения игры (номера деревьев) не ломаются — убранное дерево получает amt = max = 0,
   как срубленное.

   Зона удаления: { x, z, r, k } — круг радиусом r вокруг (x, z); k — какие категории убирать
   (если k не задан — все, кроме камней).

   ВСТРАИВАНИЕ В ИГРУ — см. INSTRUCTION.md из пакета редактора (3 небольших правки в world.ts).
   ===================================================================== */
import * as THREE from 'three';
import type { World, Tree } from './world';

export type VegCat = 'trees' | 'bushes' | 'grass' | 'ferns' | 'flowers' | 'mushrooms' | 'reeds' | 'rocks';
export const VEG_CATS: { id: VegCat; name: string; icon: string; hint: string }[] = [
  { id: 'trees', name: 'Деревья', icon: '🌲', hint: 'ели, берёзы, дубы, сухие (и дальний лес за краем карты)' },
  { id: 'bushes', name: 'Кусты', icon: '🌿', hint: 'кусты и кусты с ягодами' },
  { id: 'grass', name: 'Трава', icon: '🌾', hint: 'травяные пучки, колоски, кочки' },
  { id: 'ferns', name: 'Папоротники', icon: '🍃', hint: 'папоротники и подлесок' },
  { id: 'flowers', name: 'Цветы', icon: '🌼', hint: 'ромашки, маки, колокольчики, лютики, иван-чай' },
  { id: 'mushrooms', name: 'Грибы', icon: '🍄', hint: 'грибы и светящиеся грибы' },
  { id: 'reeds', name: 'Тростник', icon: '🎋', hint: 'тростник и рогоз у воды' },
  { id: 'rocks', name: 'Камни', icon: '🪨', hint: 'россыпи камней, галька, плоские камушки, комки земли (не ресурсные жилы)' },
];
export const ALL_VEG: VegCat[] = ['trees', 'bushes', 'grass', 'ferns', 'flowers', 'mushrooms', 'reeds', 'rocks'];
/** по умолчанию (зона без поля k): вся растительность, но не камни */
export const DEFAULT_VEG: VegCat[] = ['trees', 'bushes', 'grass', 'ferns', 'flowers', 'mushrooms', 'reeds'];

export interface Removal { x: number; z: number; r: number; k?: VegCat[] }

/** к какой категории относится вид растения из flora.ts */
export const FLORA_CAT: Record<string, VegCat> = {
  fescueLow: 'grass', fescueTall: 'grass', fescueEars: 'grass', fescueArch: 'grass', fescueSprawl: 'grass', fescueMix: 'grass',
  spike: 'grass', spikeBent: 'grass', redtuft: 'grass', redArch: 'grass', cattail: 'reeds',
  daisy: 'flowers', poppy: 'flowers', bluebell: 'flowers', buttercup: 'flowers', fireweed: 'flowers',
  agaric: 'mushrooms', bolete: 'mushrooms', chanterelle: 'mushrooms',
};
const DECO_CAT: Record<string, VegCat> = { bush: 'bushes', mushroom: 'mushrooms', reed: 'reeds' };
const SCATTER_CAT: Record<string, VegCat> = { fern: 'ferns', shrub: 'ferns', pebble: 'rocks', flat: 'rocks', clod: 'rocks' };

interface Q { x: number; z: number; r2: number; k: Set<VegCat> }
const prep = (list: Removal[]): Q[] => list.filter(o => o && isFinite(o.x) && isFinite(o.z) && o.r > 0).map(o => ({ x: o.x, z: o.z, r2: o.r * o.r, k: new Set(o.k && o.k.length ? o.k : DEFAULT_VEG) }));
const hitAny = (qs: Q[], cat: VegCat, x: number, z: number) => {
  for (const q of qs) { if (!q.k.has(cat)) continue; const dx = x - q.x, dz = z - q.z; if (dx * dx + dz * dz <= q.r2) return true; }
  return false;
};

/** Деревья, которые будут убраны: нужно до paintForestFloor, чтобы под убранными деревьями земля не темнела. */
export function goneTrees(world: World, list: Removal[]): Set<Tree> {
  const qs = prep(list), out = new Set<Tree>();
  if (!qs.length) return out;
  for (const t of world.trees) if (hitAny(qs, 'trees', t.x, t.z)) out.add(t);
  return out;
}

/** Применяет зоны удаления к построенному миру. keep = true (редактор) — запоминает исходное состояние, чтобы можно было вернуть. */
export class VegRemover {
  private orig = new Map<THREE.InstancedMesh, Float32Array>();
  private treeOrig = new Map<Tree, { amt: number; max: number; fR: number }>();
  private allRocks: World['rocks'];
  private allDeco: THREE.Object3D[];
  private meshes: { m: THREE.InstancedMesh; cat: VegCat }[] = [];
  /** сколько объектов убрано последним apply (для интерфейса) */
  stats: Record<VegCat, number> = { trees: 0, bushes: 0, grass: 0, ferns: 0, flowers: 0, mushrooms: 0, reeds: 0, rocks: 0 };

  constructor(private world: World, private keep: boolean) {
    this.allRocks = world.rocks.slice();
    this.allDeco = world.deco.slice();
    for (const c of world.grassChunks) this.meshes.push({ m: c.mesh, cat: 'grass' });
    for (const c of world.flora?.chunks ?? []) this.meshes.push({ m: c.mesh, cat: FLORA_CAT[c.kind] ?? 'grass' });
    for (const c of world.scatter) this.meshes.push({ m: c.mesh, cat: SCATTER_CAT[c.kind] ?? 'ferns' });
    if (keep) for (const e of this.meshes) this.orig.set(e.m, (e.m.instanceMatrix.array as Float32Array).slice());
  }

  /** Полный пересчёт: сначала всё возвращается как было (в режиме keep), потом убирается по списку.
   *  onlyAdd — только дополнительно убрать по списку (быстро, ничего не возвращает; для мазка кистью). */
  apply(list: Removal[], season = 0, onlyAdd = false) {
    const w = this.world, qs = prep(list);
    if (!onlyAdd) for (const k of ALL_VEG) this.stats[k] = 0;

    /* ---- инстанс-меши: трава, цветы, грибы, папоротники, галька ---- */
    for (const e of this.meshes) {
      const m = e.m, a = m.instanceMatrix.array as Float32Array, n = m.instanceMatrix.count, o = this.orig.get(m);
      let ch = false;
      if (o && !onlyAdd) { a.set(o); ch = true; }
      if (qs.length) for (let i = 0; i < n; i++) {
        const j = i * 16; if (a[j] === 0 && a[j + 5] === 0 && a[j + 10] === 0) continue;
        if (hitAny(qs, e.cat, a[j + 12], a[j + 14])) { a.fill(0, j, j + 16); ch = true; this.stats[e.cat]++; }
      }
      if (ch) m.instanceMatrix.needsUpdate = true;
    }

    /* ---- россыпи камней ---- */
    w.rocks = (onlyAdd ? w.rocks : this.allRocks).filter(r => { const gone = qs.length > 0 && hitAny(qs, 'rocks', r.x, r.z); if (gone) this.stats.rocks++; return !gone; });

    /* ---- кусты, грибы, тростник (отдельные объекты до склейки batchDecor) ---- */
    const keepDeco: THREE.Object3D[] = [];
    for (const g of this.allDeco) {
      const cat = DECO_CAT[g.userData.veg as string];
      const gone = !!cat && qs.length > 0 && hitAny(qs, cat, g.position.x, g.position.z);
      if (gone) this.stats[cat]++;
      if (this.keep) { if (gone) g.visible = false; else if (!onlyAdd) g.visible = true; }
      else if (gone) { w.props.remove(g); continue; }
      keepDeco.push(g);
    }
    if (!this.keep) {
      w.deco = keepDeco;
      // крестьяне не должны ходить за ягодами к убранным кустам
      const dead = this.allDeco.filter(g => g.userData.veg === 'bush' && !keepDeco.includes(g));
      w.berrySpots = w.berrySpots.filter(s => !dead.some(g => g.position.x === s.x && g.position.z === s.z));
    }

    /* ---- деревья ---- */
    for (const t of w.trees) {
      const gone = qs.length > 0 && hitAny(qs, 'trees', t.x, t.z), o = this.treeOrig.get(t);
      if (gone) {
        if (t.scn) { // картинный лес за краем карты: просто нулевой радиус отсечения
          if (!o) { this.treeOrig.set(t, { amt: t.amt, max: t.max, fR: w.fR[t.gi] }); this.stats.trees++; }
          w.fR[t.gi] = 0;
        } else if (t.amt > 0 || t.max > 0) {
          this.stats.trees++;
          if (!o) this.treeOrig.set(t, { amt: t.amt, max: t.max, fR: 0 });
          t.amt = 0; t.max = 0; w.updateTree(t, season);
        }
      } else if (o && !onlyAdd) {
        if (t.scn) w.fR[t.gi] = o.fR; else { t.amt = o.amt; t.max = o.max; w.updateTree(t, season); }
        this.treeOrig.delete(t);
      }
    }
    w.forestDirty = true;
  }
}
