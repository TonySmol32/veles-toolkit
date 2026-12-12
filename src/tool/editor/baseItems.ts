/* Поиск «родной» растительности игры в круге — чтобы превратить её в обычные предметы редактора
   (их потом можно двигать, менять тип, размер, удалять). Применяется только в редакторе. */
import type { World } from '../game/world';
import type { DecorItem } from '../game/userDecor';
import { KINDS, type FloraKind } from '../game/flora';
import { rng } from '../game/util';
import { FLORA_CAT, type VegCat, type Removal } from '../game/vegEdit';

export interface BaseHit { item: DecorItem; rem: Removal }

const TREE_BASE: Record<string, number> = { elka: 0.95, bereza: 1.1, dub: 0.95, dead: 1 };
const r2 = (v: number) => Math.round(v * 100) / 100;
const clampS = (v: number) => Math.min(6, Math.max(0.1, v));

/** Родные объекты в круге (cx, cz, R) выбранных категорий, которые можно превратить в предметы редактора. */
export function scanBase(world: World, cats: VegCat[], cx: number, cz: number, R: number, seed: () => number): BaseHit[] {
  const want = new Set(cats), out: BaseHit[] = [], R2 = R * R;
  const inside = (x: number, z: number) => (x - cx) ** 2 + (z - cz) ** 2 <= R2;
  /** зерно, при котором дерево редактора получит ту же форму кроны (вариант), что и родное */
  const treeSeed = (vi: number) => { let sd = 1; for (let k = 0; k < 60; k++) { sd = 1 + Math.floor(seed() * 999999); if (Math.floor(rng(sd * 3 + 1)() * 3) % 3 === vi % 3) break; } return sd; };
  const push = (type: string, x: number, z: number, rot: number, scale: number, cat: VegCat, sd?: number) => {
    out.push({
      item: { type, x: r2(x), z: r2(z), rot: Math.round((((rot % 6.2832) + 6.2832) % 6.2832) * 1000) / 1000, scale: r2(clampS(scale)), seed: sd ?? 1 + Math.floor(seed() * 999999) },
      rem: { x: r2(x), z: r2(z), r: 0.06, k: [cat] },
    });
  };

  if (want.has('trees')) for (const t of world.trees) {
    if (!inside(t.x, t.z)) continue;
    if (t.scn ? world.fR[t.gi] <= 0 : t.amt <= 0) continue;
    push('tree_' + t.sp, t.x, t.z, t.rot, t.s / (TREE_BASE[t.sp] ?? 1), 'trees', t.sp === 'dead' ? undefined : treeSeed(t.vi ?? t.variant));
  }

  // трава, цветы, грибы, рогоз из flora.ts: вид, поворот и размер берутся из матрицы экземпляра
  for (const c of world.flora?.chunks ?? []) {
    const cat = FLORA_CAT[c.kind] ?? 'grass'; if (!want.has(cat)) continue;
    const a = c.mesh.instanceMatrix.array as Float32Array, n = c.mesh.instanceMatrix.count, def = KINDS[c.kind as FloraKind], mid = (def.scale[0] + def.scale[1]) / 2;
    for (let i = 0; i < n; i++) {
      const j = i * 16; if (a[j] === 0 && a[j + 5] === 0 && a[j + 10] === 0) continue;
      if (!inside(a[j + 12], a[j + 14])) continue;
      const sx = Math.hypot(a[j], a[j + 1], a[j + 2]);
      push('flora_' + c.kind, a[j + 12], a[j + 14], Math.atan2(-a[j + 2], a[j]), sx / mid, cat);
    }
  }

  // кусты, грибы, тростник (отдельные объекты)
  for (const g of world.deco) {
    if (!g.visible) continue;
    const v = g.userData.veg as string | undefined; if (!v || !inside(g.position.x, g.position.z)) continue;
    const s = g.scale.x, rot = g.rotation.y;
    if (v === 'bush' && want.has('bushes')) { const berry = !!g.userData.berry; push(berry ? 'bush_berry' : 'bush', g.position.x, g.position.z, rot, s / (berry ? 1.1 : 1), 'bushes'); }
    else if (v === 'mushroom' && want.has('mushrooms')) push(g.userData.glow ? 'glowshroom' : 'flora_agaric', g.position.x, g.position.z, rot, g.userData.glow ? s : s * 0.8, 'mushrooms');
    else if (v === 'reed' && want.has('reeds')) push('reed', g.position.x, g.position.z, rot, 1, 'reeds');
  }

  // россыпи камней
  if (want.has('rocks')) for (const rk of world.rocks) {
    if (!inside(rk.x, rk.z)) continue;
    const vi = Math.max(0, world.rockMeshes.indexOf(rk.m)), sx = Math.hypot(rk.mat[0], rk.mat[1], rk.mat[2]);
    push(['rock_a', 'rock_b', 'rock_c'][vi] ?? 'rock_a', rk.x, rk.z, Math.atan2(-rk.mat[2], rk.mat[0]), sx / 0.6, 'rocks');
  }
  return out;
}
