/* =====================================================================
   userDecor.ts — слой пользовательских декораций «Велеса».

   Этот файл — и движок редактора декораций, и загрузчик для самой игры: один и тот же код рисует
   предметы в редакторе и в игре, поэтому картинка совпадает 1:1.

   Оттенки травы (tint): геометрия трав серая, цвет ей даёт оттенок колонии — см. GRASS_TINTS ниже.

   ВСТРАИВАНИЕ В ИГРУ (кратко, подробно — в INSTRUCTION.md из пакета редактора):
     1) положить этот файл в src/game/userDecor.ts;
     2) в src/game/flora.ts добавить `export` перед `const KINDS`, `function floraMat` и `interface KindDef`;
     3) положить veles-decor.json в src/game/ и в Game после `this.world = new World(this.scene)`:
          this.decor = new UserDecor(this.scene, this.world);
          this.decor.setItems(decorFile.maps[MAPCFG.tutorial ? 'tutorial' : 'main'].items);
          for (const b of decorBlockers(this.decor.items)) this.world.markBlock(b.x, b.z, b.r); // непроходимые камни/деревья
     4) в Game.visuals(): `if (this.decor.update(this.seasonF, performance.now() / 1000)) this.shForce = true;`

   Координаты: x ∈ [0..160], z ∈ [0..110] — те же, что у World.heightAt(x, z). Высота берётся с рельефа (+dy).
   ===================================================================== */
import * as THREE from 'three';
import type { World } from './world';
import { add, boxG, cylG, sphG, coneG, prismG, cm, M } from './models';
import { makeBush, makeStoneNode, rockClusterGeo, rockGeo, rockMat } from './nature';
import { KINDS, floraMat, type FloraKind } from './flora';
import { ROCK_DECOR } from './palette';
import { makeLadya, makeBarrel, makeSack } from './tutorialProps';
import { leafState } from './leaves';
import { clamp, lerp, rng, smooth } from './util';
import type { Species } from './trees';
import type { Removal } from './vegEdit';

/* ---------------------------------------------------------------- формат файла */
export interface DecorItem {
  /** тип из каталога (DECOR[type]) */
  type: string;
  x: number; z: number;
  /** поворот вокруг вертикали, радианы */
  rot?: number;
  /** множитель размера (1 — «обычный» размер предмета в игре) */
  scale?: number;
  /** зерно случайности: форма/оттенок/вариант предмета (одно и то же зерно — один и тот же вид) */
  seed?: number;
  /** сдвиг по высоте относительно земли */
  dy?: number;
  /** оттенок травы: номер в таблице оттенков семейства (см. GRASS_TINTS). Нет поля — «авто»: оттенок выбирается по seed с теми же весами, что и в игре */
  tint?: number;
  /** служебное: номер в редакторе (в файл не пишется) */
  uid?: number;
}
export interface DecorFile {
  format: 'veles-decor'; version: 1 | 2;
  readme?: string;
  world: { width: number; height: number };
  /** items — предметы редактора; remove — зоны удаления родной растительности игры (см. vegEdit.ts), версия файла 2 */
  maps: Record<'main' | 'tutorial', { items: DecorItem[]; remove?: Removal[] }>;
}

/* ---------------------------------------------------------------- каталог */
export type DecorCat = 'trees' | 'plants' | 'flowers' | 'rocks' | 'wood' | 'props' | 'ruins';
export const CATS: { id: DecorCat; name: string; icon: string }[] = [
  { id: 'trees', name: 'Деревья', icon: '🌲' },
  { id: 'plants', name: 'Кусты и трава', icon: '🌿' },
  { id: 'flowers', name: 'Цветы и грибы', icon: '🌼' },
  { id: 'rocks', name: 'Камни', icon: '🪨' },
  { id: 'wood', name: 'Доски и брёвна', icon: '🪵' },
  { id: 'props', name: 'Быт и лагерь', icon: '🛶' },
  { id: 'ruins', name: 'Капище и руны', icon: '🗿' },
];
export interface DecorDef {
  id: string; name: string; cat: DecorCat; icon: string;
  /** радиус «пятна» предмета при масштабе 1 (кольцо выделения, непроходимость) */
  r: number;
  /** мешает проходу (деревья, камни, постройки-реквизит) */
  solid: boolean;
  /** лежит на воде (ладья): высота = уровень воды, если там глубже */
  float?: boolean;
  /** рекомендуемый разброс размера для кисти */
  smin: number; smax: number;
  /** откуда в коде игры берётся этот предмет */
  src: string;
}
const D = (id: string, name: string, cat: DecorCat, icon: string, r: number, solid: boolean, src: string, smin = 0.8, smax = 1.25, float = false): DecorDef =>
  ({ id, name, cat, icon, r, solid, src, smin, smax, float });

const FL_NAMES: Record<FloraKind, [string, string]> = {
  fescueLow: ['Низкая сизая трава', '🌱'], fescueTall: ['Высокая трава', '🌾'], fescueEars: ['Трава с колосками', '🌾'], fescueArch: ['Ветреная трава', '🌿'],
  fescueSprawl: ['Стелющаяся трава', '🌱'], fescueMix: ['Луговая трава', '🌿'], spike: ['Золотистый колосняк', '🌾'], spikeBent: ['Склонённый колосняк', '🌾'],
  redtuft: ['Рыжая кочка', '🍂'], redArch: ['Багряная трава', '🍂'], cattail: ['Рогоз (камыш)', '🌿'],
  daisy: ['Ромашки', '🌼'], poppy: ['Маки', '🌺'], bluebell: ['Колокольчики', '🔔'], buttercup: ['Лютики', '🌻'], fireweed: ['Иван-чай', '🌸'],
  agaric: ['Мухомор', '🍄'], bolete: ['Боровик', '🍄'], chanterelle: ['Лисички', '🍄'],
};
const GRASS: FloraKind[] = ['fescueLow', 'fescueTall', 'fescueEars', 'fescueArch', 'fescueSprawl', 'fescueMix', 'spike', 'spikeBent', 'redtuft', 'redArch', 'cattail'];
const FLOWERS: FloraKind[] = ['daisy', 'poppy', 'bluebell', 'buttercup', 'fireweed'];
const MUSH: FloraKind[] = ['agaric', 'bolete', 'chanterelle'];

export const DECOR: Record<string, DecorDef> = {};
const reg = (d: DecorDef) => { DECOR[d.id] = d; };
// деревья (trees.ts → makeKits)
reg(D('tree_elka', 'Ель', 'trees', '🌲', 1.1, true, 'trees.ts: makeKits().elka (World.kits)', 0.75, 1.2));
reg(D('tree_bereza', 'Берёза', 'trees', '🌳', 0.8, true, 'trees.ts: makeKits().bereza', 0.8, 1.3));
reg(D('tree_dub', 'Дуб', 'trees', '🌳', 1.3, true, 'trees.ts: makeKits().dub', 0.75, 1.25));
reg(D('tree_dead', 'Сухое дерево', 'trees', '🪾', 0.8, true, 'trees.ts: makeKits().dead', 0.8, 1.2));
// кусты, трава
reg(D('bush', 'Куст', 'plants', '🌿', 0.7, false, 'nature.ts: makeBush(false)', 0.7, 1.3));
reg(D('bush_berry', 'Куст с ягодами', 'plants', '🫐', 0.7, false, 'nature.ts: makeBush(true)', 0.9, 1.4));
reg(D('reed', 'Тростник', 'plants', '🎋', 0.3, false, 'world.ts genDecor (тростник у воды)', 0.8, 1.4));
for (const k of GRASS) reg(D('flora_' + k, FL_NAMES[k][0], 'plants', FL_NAMES[k][1], 0.35, false, `flora.ts: KINDS.${k}`, 0.8, 1.3));
// цветы, грибы
for (const k of FLOWERS) reg(D('flora_' + k, FL_NAMES[k][0], 'flowers', FL_NAMES[k][1], 0.3, false, `flora.ts: KINDS.${k}`, 0.8, 1.3));
for (const k of MUSH) reg(D('flora_' + k, FL_NAMES[k][0], 'flowers', FL_NAMES[k][1], 0.3, false, `flora.ts: KINDS.${k}`, 0.8, 1.4));
reg(D('glowshroom', 'Светящийся гриб', 'flowers', '✨', 0.3, false, 'world.ts genDecor (синие грибы чащи)', 0.7, 1.5));
// камни
reg(D('rock_a', 'Россыпь камней A', 'rocks', '🪨', 1.0, true, 'nature.ts: rockClusterGeo(4) + rockMat', 0.7, 1.4));
reg(D('rock_b', 'Россыпь камней B', 'rocks', '🪨', 1.0, true, 'nature.ts: rockClusterGeo(15) + rockMat', 0.7, 1.4));
reg(D('rock_c', 'Россыпь камней C', 'rocks', '🪨', 1.0, true, 'nature.ts: rockClusterGeo(26) + rockMat', 0.7, 1.4));
reg(D('boulder', 'Валун', 'rocks', '⛰️', 1.1, true, 'nature.ts: rockGeo(seed) (как в логове волков)', 0.7, 1.5));
reg(D('node_stone', 'Каменная россыпь (ресурс)', 'rocks', '🧱', 2.2, true, 'nature.ts: makeStoneNode("stone")', 0.9, 1.15));
reg(D('node_iron', 'Железная жила (ресурс)', 'rocks', '⛏️', 2.2, true, 'nature.ts: makeStoneNode("iron")', 0.9, 1.15));
// дерево и доски
reg(D('plank_short', 'Доска короткая', 'wood', '🪵', 0.7, false, 'tutorialProps.ts: makePlank(≈1.2)', 0.8, 1.2));
reg(D('plank_long', 'Доска длинная', 'wood', '🪵', 1.5, false, 'tutorialProps.ts: makePlank(≈2.8)', 0.8, 1.2));
reg(D('planks_pile', 'Стопка досок', 'wood', '📚', 1.4, false, 'models.ts: M.plank, boxG', 0.85, 1.2));
reg(D('log', 'Бревно', 'wood', '🪵', 1.3, false, 'models.ts: M.log, cylG', 0.8, 1.3));
reg(D('log_pile', 'Поленница из брёвен', 'wood', '🪵', 1.5, false, 'tutorialProps.ts: makeCamp (стопка брёвен)', 0.85, 1.2));
reg(D('stump', 'Пень', 'wood', '🪓', 0.45, false, 'models.ts: M.log, cylG', 0.8, 1.4));
reg(D('crate', 'Ящик', 'wood', '📦', 0.6, true, 'models.ts: M.plank, boxG', 0.8, 1.2));
reg(D('fence', 'Плетень (секция)', 'wood', '🚧', 1.7, false, 'models.ts: M.log + M.plank', 0.9, 1.1));
reg(D('palisade', 'Частокол (секция)', 'wood', '🏕️', 1.2, true, 'world.ts genSpecials (лагерь разбойников)', 0.9, 1.1));
// быт
reg(D('barrel', 'Бочка', 'props', '🛢️', 0.4, true, 'tutorialProps.ts: makeBarrel()', 0.9, 1.15));
reg(D('sack', 'Мешок', 'props', '👝', 0.35, false, 'tutorialProps.ts: makeSack()', 0.85, 1.2));
reg(D('sacks', 'Мешки (груда)', 'props', '👝', 0.8, false, 'tutorialProps.ts: makeSack() ×3', 0.9, 1.15));
reg(D('hay', 'Стог сена', 'props', '🌾', 1.0, true, 'models.ts: M.hay', 0.8, 1.3));
reg(D('campfire', 'Костровище', 'props', '🔥', 1.1, false, 'tutorialProps.ts: makeCamp (кострище)', 0.9, 1.2));
reg(D('camp', 'Лагерь переселенцев', 'props', '⛺', 5.0, false, 'tutorialProps.ts: makeCamp()', 0.9, 1.1));
reg(D('tent', 'Шатёр', 'props', '🏕️', 2.0, true, 'world.ts genSpecials (лагерь разбойников)', 0.85, 1.2));
reg(D('ladya', 'Ладья', 'props', '🛶', 6.5, true, 'tutorialProps.ts: makeLadya()', 0.8, 1.2, true));
// капище
reg(D('stone_pillar', 'Каменный столб', 'ruins', '🗿', 0.6, true, 'world.ts genSpecials (капище)', 0.8, 1.3));
reg(D('rune_stone', 'Рунный камень', 'ruins', '🔷', 0.6, true, 'world.ts genSpecials (роща Хозяина)', 0.8, 1.3));
reg(D('altar', 'Алтарь с руной', 'ruins', '🔮', 3.0, true, 'world.ts genSpecials (капище, алтарь)', 0.85, 1.15));

export const DECOR_LIST = Object.values(DECOR);

/* ---------------------------------------------------------------- оттенки травы
   В игре геометрия травы СЕРАЯ (только яркость), а цвет ей даёт оттенок колонии — множитель instanceColor
   (flora.ts: FESCUE_TINTS / SPIKE_TINTS / RED_TINTS). Если оттенок не задать, трава остаётся серо-белой.
   Таблицы продублированы здесь (с теми же цветами и весами), чтобы userDecor.ts не требовал правок flora.ts. */
export type TintFamily = 'fescue' | 'spike' | 'red';
export interface GrassTint { hex: string; name: string; w: number }
export const GRASS_TINTS: Record<TintFamily, { name: string; list: GrassTint[] }> = {
  fescue: { name: 'Сизая трава', list: [
    { hex: '#8fb2a6', name: 'Сизо-серый', w: 4 }, { hex: '#7ea8a4', name: 'Голубоватый', w: 2 }, { hex: '#9db27a', name: 'Травяной зелёный', w: 3 },
    { hex: '#b1b886', name: 'Светло-оливковый', w: 1.2 }, { hex: '#a6a65a', name: 'Жёлто-зелёный', w: 1.4 },
  ] },
  spike: { name: 'Колосняк', list: [
    { hex: '#d8b050', name: 'Золотистый', w: 4.5 }, { hex: '#cfc07a', name: 'Соломенный', w: 2.5 }, { hex: '#9fb050', name: 'Зелёный', w: 2.5 },
    { hex: '#cfd2a8', name: 'Бледный', w: 1 }, { hex: '#c0683a', name: 'Рыжеватый', w: 0.7 },
  ] },
  red: { name: 'Багряная трава', list: [
    { hex: '#c4501e', name: 'Рыжий', w: 3.5 }, { hex: '#8a2030', name: 'Бордовый', w: 2.5 }, { hex: '#d8782a', name: 'Оранжевый', w: 2.5 },
    { hex: '#c9a03a', name: 'Охристый', w: 1.5 }, { hex: '#b04058', name: 'Малиновый', w: 0.7 },
  ] },
};
/** к какому семейству оттенков относится тип предмета (null — окраска не нужна: цветы, грибы, рогоз — цвет в самой геометрии) */
export function tintFamily(type: string): TintFamily | null {
  switch (type) {
    case 'flora_fescueLow': case 'flora_fescueTall': case 'flora_fescueEars': case 'flora_fescueArch': case 'flora_fescueSprawl': case 'flora_fescueMix': return 'fescue';
    case 'flora_spike': case 'flora_spikeBent': return 'spike';
    case 'flora_redtuft': case 'flora_redArch': return 'red';
    default: return null;
  }
}
const _tc = new THREE.Color();
/** цвет оттенка в линейном пространстве (как hexC во flora.ts) */
const tintRGB = (hex: string): [number, number, number] => { _tc.set(hex); return [_tc.r, _tc.g, _tc.b]; };
const TINT_RGB: Record<TintFamily, [number, number, number][]> = {
  fescue: GRASS_TINTS.fescue.list.map(t => tintRGB(t.hex)), spike: GRASS_TINTS.spike.list.map(t => tintRGB(t.hex)), red: GRASS_TINTS.red.list.map(t => tintRGB(t.hex)),
};
/** номер оттенка для предмета: заданный вручную или «авто» (взвешенный выбор по seed — как в игре) */
export function resolveTint(it: DecorItem, fam: TintFamily): number {
  const list = GRASS_TINTS[fam].list;
  if (it.tint !== undefined && it.tint >= 0 && it.tint < list.length) return Math.floor(it.tint);
  const r = rng((it.seed ?? 1) * 17 + 9); let t = r() * list.reduce((s, e) => s + e.w, 0);
  for (let i = 0; i < list.length; i++) { if (t < list[i].w) return i; t -= list[i].w; }
  return 0;
}

/* ---------------------------------------------------------------- сборка предметов-групп */
type Maker = (r: () => number, seed: number) => THREE.Object3D;
const plank = (len: number, r: () => number) => {
  const g = new THREE.Group(); add(g, boxG(len, 0.09, 0.2 + r() * 0.12), M.plank, 0, 0.07, 0, (r() - 0.5) * 0.12, 0, (r() - 0.5) * 0.08); return g;
};
const stoneCache = new Map<string, THREE.Object3D>();
const boulderGeoCache = new Map<number, THREE.BufferGeometry>();
const campfireParts = (g: THREE.Group, withLight: boolean) => {
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; add(g, sphG(0.26, 0), cm(0x7a7d84, 0.95), Math.cos(a) * 0.95, 0.15, Math.sin(a) * 0.95).scale.set(1, 0.7, 1); }
  for (let i = 0; i < 4; i++) { const a = i * 0.8 + 0.3; add(g, cylG(0.07, 0.08, 1.3, 5), M.dark, Math.cos(a) * 0.2, 0.2, Math.sin(a) * 0.2, 0, a, Math.PI / 2 - 0.25); }
  const fl: THREE.Mesh[] = [];
  for (const [s, h, x] of [[0.34, 0.9, 0], [0.24, 0.6, 0.15], [0.22, 0.65, -0.15]] as [number, number, number][]) {
    const f = add(g, coneG(s, h, 6), M.fire, x, 0.55, 0); f.castShadow = false; fl.push(f);
  }
  g.userData.flames = fl;
  if (withLight) { const light = new THREE.PointLight(0xff9a40, 1.4, 14, 1.6); light.position.set(0, 1.1, 0); g.add(light); g.userData.light = light; }
};
function stoneNode(kind: 'stone' | 'iron', seed: number): THREE.Object3D {
  const key = kind + (seed % 4); let t = stoneCache.get(key);
  if (!t) stoneCache.set(key, t = makeStoneNode(kind, ((seed % 4) + 1) * 13));
  return t.clone(true);
}
const MAKERS: Record<string, Maker> = {
  bush: () => makeBush(false),
  bush_berry: () => makeBush(true),
  reed: r => {
    const m = new THREE.Group();
    for (let q = 0; q < 3; q++) add(m, coneG(0.04, 1.0, 3), cm('#9aa65a'), (q - 1) * 0.12, 0.5, r() * 0.1, (r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3);
    m.userData.noShadow = true; return m;
  },
  glowshroom: () => {
    const m = new THREE.Group(); add(m, cylG(0.06, 0.08, 0.3, 5), M.white, 0, 0.15, 0); add(m, coneG(0.22, 0.2, 6), cm(0x4ad8ff, 0.5, 0x1a98d0, 1.0), 0, 0.38, 0); m.userData.noShadow = true; return m;
  },
  boulder: (_r, seed) => {
    const v = seed % 6; let geo = boulderGeoCache.get(v); if (!geo) boulderGeoCache.set(v, geo = rockGeo(v * 7 + 3));
    const g = new THREE.Group(); const m = add(g, geo, cm(0x6a6a70), 0, 0.45, 0, v, v * 2, 0); m.scale.set(1.0, 0.85, 1.0); return g;
  },
  node_stone: (_r, seed) => stoneNode('stone', seed),
  node_iron: (_r, seed) => stoneNode('iron', seed),
  plank_short: r => plank(0.9 + r() * 0.6, r),
  plank_long: r => plank(2.2 + r() * 1.2, r),
  planks_pile: r => {
    const g = new THREE.Group();
    for (let i = 0; i < 6; i++) add(g, boxG(2.4 + r() * 0.3, 0.09, 0.26 + r() * 0.06), M.plank, (r() - 0.5) * 0.12, 0.06 + i * 0.095, -0.15 + (r() - 0.5) * 0.08, 0, (r() - 0.5) * 0.1, 0);
    for (let i = 0; i < 6; i++) add(g, boxG(2.5, 0.09, 0.3), M.plank, 0, 0.06 + i * 0.095, 0.2 + (r() - 0.5) * 0.05, 0, (r() - 0.5) * 0.06, 0);
    return g;
  },
  log: r => { const g = new THREE.Group(); add(g, cylG(0.2, 0.22, 2.4 + r() * 0.5, 7), M.log, 0, 0.2, 0, 0, 0, Math.PI / 2); return g; },
  log_pile: () => {
    const g = new THREE.Group();
    for (let i = 0; i < 6; i++) add(g, cylG(0.18, 0.18, 2.4, 7), M.log, 0, 0.2 + Math.floor(i / 3) * 0.32, -0.38 + (i % 3) * 0.38 + Math.floor(i / 3) * 0.19, Math.PI / 2, 0.2, 0);
    return g;
  },
  stump: () => { const g = new THREE.Group(); add(g, cylG(0.34, 0.42, 0.5, 8), M.log, 0, 0.25, 0); add(g, cylG(0.3, 0.3, 0.03, 8), M.wood, 0, 0.5, 0); return g; },
  crate: () => { const g = new THREE.Group(); add(g, boxG(0.9, 0.8, 0.9), M.plank, 0, 0.4, 0); return g; },
  fence: () => {
    const g = new THREE.Group();
    for (const x of [-1.5, 0, 1.5]) add(g, cylG(0.09, 0.12, 1.4, 6), M.log, x, 0.7, 0);
    add(g, boxG(3.3, 0.12, 0.08), M.plank, 0, 0.5, 0.1); add(g, boxG(3.3, 0.12, 0.08), M.plank, 0, 1.0, 0.1);
    return g;
  },
  palisade: () => {
    const g = new THREE.Group();
    for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.46, h = 2.2 + (i % 2) * 0.25; add(g, cylG(0.2, 0.22, h, 6), M.log, x, h / 2, 0); add(g, coneG(0.2, 0.4, 6), M.log, x, h + 0.2, 0); }
    return g;
  },
  barrel: () => makeBarrel(),
  sack: () => { const s = makeSack(); s.position.y = 0.27; const g = new THREE.Group(); g.add(s); return g; },
  sacks: r => {
    const g = new THREE.Group();
    for (const [x, z] of [[0, 0], [0.55, 0.35], [0.2, 0.75]]) { const s = makeSack(); s.position.set(x, 0.27, z); s.rotation.y = r() * 6; g.add(s); }
    return g;
  },
  hay: () => {
    const g = new THREE.Group(); const a = add(g, sphG(0.9, 1), M.hay, 0, 0.62, 0); a.scale.set(1, 0.8, 1);
    add(g, coneG(0.35, 0.5, 6), M.hay, 0, 1.25, 0); return g;
  },
  campfire: () => { const g = new THREE.Group(); campfireParts(g, false); return g; },
  camp: () => {
    const g = new THREE.Group(); campfireParts(g, true);
    add(g, boxG(1.2, 0.9, 1.0), M.plank, 3.4, 0.45, -1.2, 0, 0.35, 0); add(g, boxG(1.0, 0.8, 0.9), M.plank, 4.4, 0.4, -0.2, 0, -0.2, 0); add(g, boxG(0.9, 0.7, 0.9), M.plank, 3.9, 1.2, -0.7, 0, 0.7, 0);
    for (const [x, z] of [[2.6, 1.8], [3.2, 2.4], [-3.4, 1.6], [-3.9, 2.1]]) { const s = new THREE.Mesh(sphG(0.34, 1), cm(0xb9a67a, 0.95)); s.scale.set(1, 0.85, 0.9); s.position.set(x, 0.28, z); s.castShadow = true; g.add(s); }
    for (let i = 0; i < 6; i++) add(g, cylG(0.18, 0.18, 2.4, 7), M.log, -3.5, 0.2 + Math.floor(i / 3) * 0.32, -2.2 + (i % 3) * 0.38 - Math.floor(i / 3) * 0.19, Math.PI / 2, 0.2, 0);
    add(g, cylG(0.08, 0.1, 2.2, 6), M.dark, -3.2, 1.1, 4.2); add(g, cylG(0.08, 0.1, 1.8, 6), M.dark, -0.8, 0.9, 4.4);
    const tarp = add(g, boxG(3.0, 0.06, 2.4), cm(0x9a8a62, 0.95), -2.0, 1.85, 3.4, 0.42, 0.05, 0.0); tarp.rotation.x = 0.35;
    return g;
  },
  tent: (_r, seed) => {
    const g = new THREE.Group(); const col = [0x6a4a34, 0x5a3a2a, 0x7a2a22][seed % 3];
    add(g, prismG(3.2, 2.2, 3.6), cm(col, 0.95), 0, 0, 0); add(g, boxG(1.0, 1.4, 0.08), cm(0x1a1208), 0, 0.7, 1.8, 0, 0, 0); return g;
  },
  ladya: () => { const g = new THREE.Group(); const b = makeLadya(); b.position.y = -0.56; g.add(b); return g; },
  stone_pillar: r => { const h = 2.4 + r() * 1.4, g = new THREE.Group(); add(g, cylG(0.5, 0.58, h, 6), cm(0x8f9890), 0, h / 2, 0); return g; },
  rune_stone: r => {
    const h = 1.4 + r() * 0.8, g = new THREE.Group(); add(g, boxG(0.7, h, 0.5), cm(0x9aa49a), 0, h / 2, 0, 0, 0, (r() - 0.5) * 0.1);
    add(g, boxG(0.3, 0.08, 0.1), M.rune, 0, h * 0.7, 0.26, 0, 0, 0); return g;
  },
  altar: () => {
    const g = new THREE.Group();
    add(g, cylG(2.6, 3.0, 0.4, 9), cm(0x80898a), 0, 0.2, 0); add(g, boxG(2.2, 1.2, 1.2), cm(0x6a7476), 0, 1.0, 0); add(g, boxG(2.4, 0.2, 1.4), cm(0x8a9496), 0, 1.7, 0);
    const orb = add(g, sphG(0.35, 1), M.rune, 0, 2.5, 0); const ring = add(g, new THREE.TorusGeometry(1.2, 0.05, 4, 24), M.rune, 0, 2.5, 0, Math.PI / 2, 0, 0);
    g.userData.anim = (t: number) => { orb.position.y = 2.5 + Math.sin(t * 1.8) * 0.2; ring.rotation.z = t; };
    return g;
  },
};
/** множитель размера «обычного» вида и сдвиг вниз (как в игре) */
const OBJ_BASE: Record<string, { s: number; sink?: number }> = {
  node_stone: { s: 1.2, sink: 0.1 }, node_iron: { s: 1.2, sink: 0.1 }, bush_berry: { s: 1.1 },
};

/* ---------------------------------------------------------------- пулы instancing */
const TREES: Record<string, { sp: Species; base: number }> = {
  tree_elka: { sp: 'elka', base: 0.95 }, tree_bereza: { sp: 'bereza', base: 1.1 }, tree_dub: { sp: 'dub', base: 0.95 }, tree_dead: { sp: 'dead', base: 1 },
};
const ROCKS: Record<string, number> = { rock_a: 0, rock_b: 1, rock_c: 2 };
interface Pool { meshes: THREE.InstancedMesh[]; cap: number; grow?: { value: number }; sp?: Species; trunk?: THREE.InstancedMesh; fol?: THREE.InstancedMesh }
const _d = new THREE.Object3D();
const treeVariant = (it: DecorItem, sp: Species) => sp === 'dead' ? 0 : Math.floor(rng((it.seed ?? 1) * 3 + 1)() * 3) % 3;

/** Непроходимые предметы: x, z, радиус — передать в World.markBlock */
export function decorBlockers(items: DecorItem[]) {
  const out: { x: number; z: number; r: number }[] = [];
  for (const it of items) { const d = DECOR[it.type]; if (d?.solid) out.push({ x: it.x, z: it.z, r: d.r * (it.scale ?? 1) * (d.cat === 'trees' ? 0.55 : 0.8) }); }
  return out;
}
export const WATER_LEVEL = 0.23;

export class UserDecor {
  group = new THREE.Group();
  items: DecorItem[] = [];
  private objs = new Map<number, THREE.Object3D>();
  private pools = new Map<string, Pool>();
  private dirty = true; private colorKey = '';
  private uidN = 0;

  constructor(private scene: THREE.Scene, private world: World) {
    this.group.name = 'user-decor';
    scene.add(this.group);
  }

  /** Заменить весь список предметов */
  setItems(items: DecorItem[]) {
    this.items = items;
    for (const it of items) if (it.uid === undefined) it.uid = ++this.uidN; else this.uidN = Math.max(this.uidN, it.uid);
    this.dirty = true;
  }
  /** Сообщить, что предметы изменились (список, позиции, размеры) */
  markDirty() { this.dirty = true; }
  nextUid() { return ++this.uidN; }

  groundY(it: DecorItem) {
    const d = DECOR[it.type], h = this.world.heightAt(it.x, it.z);
    return (d?.float ? Math.max(h, WATER_LEVEL) : h) + (it.dy ?? 0);
  }

  /** Каждый кадр. Возвращает true, если нужно пересчитать тени. */
  update(seasonF: number, time: number): boolean {
    let shadows = false;
    const key = seasonF.toFixed(2);
    if (this.dirty || key !== this.colorKey) { this.rebuild(seasonF); this.dirty = false; this.colorKey = key; shadows = true; }
    // листва: зимой лиственные без крон (как setLeaf в world.ts)
    const leaf = leafState(seasonF).leaf, bare = leaf < 0.02, cast = leaf > 0.55;
    for (const p of this.pools.values()) if (p.fol && p.sp !== 'elka') {
      const vis = !bare && p.fol.count > 0;
      if (p.fol.visible !== vis) { p.fol.visible = vis; shadows = true; }
      p.fol.castShadow = cast;
    }
    // огонь и руны
    for (const o of this.objs.values()) {
      const fl = o.userData.flames as THREE.Mesh[] | undefined;
      if (fl) fl.forEach((f, i) => { f.scale.set(1 + Math.sin(time * 9 + i * 2) * 0.1, 1 + Math.sin(time * 11 + i) * 0.16, 1 + Math.sin(time * 9 + i * 2) * 0.1); });
      const li = o.userData.light as THREE.PointLight | undefined; if (li) li.intensity = 1.4 * (0.88 + Math.sin(time * 13) * 0.07 + Math.sin(time * 7.3) * 0.05);
      const an = o.userData.anim as ((t: number) => void) | undefined; if (an) an(time);
    }
    return shadows;
  }

  private mkInst(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, shadow: boolean) {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = shadow; m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
    this.group.add(m); return m;
  }
  private pool(key: string, count: number, make: (cap: number) => Pool): Pool {
    let p = this.pools.get(key);
    if (p && p.cap >= count) return p;
    if (p) { for (const m of p.meshes) { this.group.remove(m); m.dispose(); } this.pools.delete(key); }
    const cap = Math.max(16, Math.ceil(count * 1.5));
    p = make(cap); p.cap = cap; this.pools.set(key, p);
    return p;
  }

  private rebuild(seasonF: number) {
    const buckets = new Map<string, DecorItem[]>();
    const wanted = new Set<number>();
    for (const it of this.items) {
      if (!DECOR[it.type]) continue;
      let key: string | null = null;
      if (TREES[it.type]) key = 'tree:' + it.type + ':' + treeVariant(it, TREES[it.type].sp);
      else if (it.type.startsWith('flora_')) key = it.type;
      else if (ROCKS[it.type] !== undefined) key = it.type;
      if (key) { let a = buckets.get(key); if (!a) buckets.set(key, a = []); a.push(it); continue; }
      wanted.add(it.uid!);
      this.placeObj(it);
    }
    for (const [uid, o] of this.objs) if (!wanted.has(uid)) { this.group.remove(o); this.objs.delete(uid); }
    for (const p of this.pools.values()) for (const m of p.meshes) { m.count = 0; m.visible = false; }
    const a = Math.floor(seasonF) % 4, nx = (a + 1) % 4, ff = smooth(0.8, 1, seasonF - Math.floor(seasonF));
    for (const [key, list] of buckets) {
      if (key.startsWith('tree:')) this.fillTrees(key, list, a, nx, ff, seasonF);
      else if (key.startsWith('flora_')) this.fillFlora(key, list, a, nx, ff);
      else this.fillRocks(key, list);
    }
  }

  private fillTrees(key: string, list: DecorItem[], a: number, nx: number, ff: number, seasonF: number) {
    const [, type, v] = key.split(':'), def = TREES[type], kit = this.world.kits[def.sp], vi = Math.min(+v, kit.vars.length - 1);
    const lod = kit.vars[vi][0];
    const p = this.pool(key, list.length, cap => {
      const trunk = this.mkInst(lod.trunk, kit.tMat, cap, true);
      const fol = lod.foliage && kit.fMat ? this.mkInst(lod.foliage, kit.fMat, cap, true) : undefined;
      return { meshes: fol ? [trunk, fol] : [trunk], cap, sp: def.sp, trunk, fol };
    });
    const tt = { x: 0, z: 0, variant: vi, hue: 0, val: 0, zone: 0 } as any;
    const col = new THREE.Color();
    list.forEach((it, i) => {
      const r = rng((it.seed ?? 1) * 7 + 5); r(); const hue = clamp((r() - 0.5) * 1.3, -1, 1), val = clamp((r() - 0.5) * 1.7, -1, 1);
      const sc = (it.scale ?? 1) * def.base, wv = 1 + val * 0.13 + hue * 0.05;
      _d.position.set(it.x, this.groundY(it) - 0.05, it.z); _d.rotation.set(0, it.rot ?? 0, 0); _d.scale.set(sc * wv, sc, sc * wv); _d.updateMatrix();
      p.trunk!.setMatrixAt(i, _d.matrix); p.fol?.setMatrixAt(i, _d.matrix);
      const k = 1 + val * 0.1; p.trunk!.setColorAt(i, col.setRGB(k, k * (1 + hue * 0.02), k * (1 - hue * 0.03)));
      if (p.fol) { tt.x = it.x; tt.z = it.z; tt.hue = hue; tt.val = val; const c = this.world.treeColor(tt, kit, a, nx, ff, seasonF); p.fol.setColorAt(i, col.copy(c)); }
    });
    for (const m of p.meshes) { m.count = list.length; m.visible = true; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }

  private fillFlora(key: string, list: DecorItem[], a: number, nx: number, ff: number) {
    const kind = key.slice(6) as FloraKind, def = KINDS[kind];
    const p = this.pool(key, list.length, cap => {
      const grow = { value: 1 };
      return { meshes: [this.mkInst(def.geo(), floraMat(grow, def.sway, def.thin, def.bend), cap, false)], cap, grow };
    });
    const m = p.meshes[0], S = def.season, A = S.tint[a], B = S.tint[nx];
    p.grow!.value = lerp(S.grow[a], S.grow[nx], ff);
    const col = new THREE.Color();
    const fam = tintFamily('flora_' + kind);
    list.forEach((it, i) => {
      const r = rng((it.seed ?? 1) * 5 + 2), s = lerp(def.scale[0], def.scale[1], r()) * (it.scale ?? 1), sy = 0.85 + r() * 0.35, j = 0.92 + r() * 0.16;
      // оттенок колонии (для серой травы) — иначе она выглядит белой; у цветов/грибов/рогоза цвет уже в геометрии
      const T = fam ? TINT_RGB[fam][resolveTint(it, fam)] : null, tj = T ? j : 1;
      _d.position.set(it.x, this.groundY(it) - 0.02, it.z); _d.rotation.set((r() - 0.5) * 0.12, it.rot ?? 0, (r() - 0.5) * 0.12);
      _d.scale.set(s * (0.85 + r() * 0.3), s * sy, s * (0.85 + r() * 0.3)); _d.updateMatrix();
      m.setMatrixAt(i, _d.matrix);
      const tr = T ? T[0] : 1, tg = T ? T[1] : 1, tb = T ? T[2] : 1;
      m.setColorAt(i, col.setRGB(tj * tr * lerp(A[0], B[0], ff), tj * tg * lerp(A[1], B[1], ff), tj * tb * lerp(A[2], B[2], ff)));
    });
    m.count = list.length; m.visible = p.grow!.value > 0.02; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true;
  }

  private fillRocks(key: string, list: DecorItem[]) {
    const v = ROCKS[key];
    const p = this.pool(key, list.length, cap => ({ meshes: [this.mkInst(rockClusterGeo(4 + v * 11), rockMat, cap, true)], cap }));
    const m = p.meshes[0];
    list.forEach((it, i) => {
      const r = rng((it.seed ?? 1) * 11 + 3), s = 0.6 * (it.scale ?? 1);
      _d.position.set(it.x, this.groundY(it) + s * 0.1, it.z); _d.rotation.set((r() - 0.5) * 0.4, it.rot ?? 0, (r() - 0.5) * 0.4);
      _d.scale.set(s, s * (0.8 + r() * 0.5), s); _d.updateMatrix(); m.setMatrixAt(i, _d.matrix);
      m.setColorAt(i, new THREE.Color(ROCK_DECOR[Math.floor(r() * ROCK_DECOR.length)]).multiplyScalar(0.85 + r() * 0.3));
    });
    m.count = list.length; m.visible = true; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true;
  }

  private placeObj(it: DecorItem) {
    const uid = it.uid!; let o = this.objs.get(uid);
    if (!o || o.userData.type !== it.type || o.userData.seed !== it.seed) {
      if (o) this.group.remove(o);
      const mk = MAKERS[it.type]; if (!mk) return;
      const seed = it.seed ?? 1; o = new THREE.Group();
      const inner = mk(rng(seed * 13 + 1), seed); o.add(inner);
      o.userData.type = it.type; o.userData.seed = it.seed;
      for (const k of ['flames', 'light', 'anim'] as const) if (inner.userData[k]) o.userData[k] = inner.userData[k];
      const noShadow = !!inner.userData.noShadow;
      o.traverse(c => { const m = c as THREE.Mesh; if (m.isMesh) { m.castShadow = !noShadow && !(m.material as any)?.isMeshBasicMaterial; m.receiveShadow = true; } });
      this.group.add(o); this.objs.set(uid, o);
    }
    const b = OBJ_BASE[it.type], s = (it.scale ?? 1) * (b?.s ?? 1);
    o.position.set(it.x, this.groundY(it) - (b?.sink ?? 0), it.z); o.rotation.set(0, it.rot ?? 0, 0); o.scale.setScalar(s);
  }

  /** Освободить ресурсы */
  dispose() { this.scene.remove(this.group); for (const p of this.pools.values()) for (const m of p.meshes) m.dispose(); this.pools.clear(); this.objs.clear(); }
}
