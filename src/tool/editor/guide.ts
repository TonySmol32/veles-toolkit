import JSZip from 'jszip';
import { DECOR_LIST, CATS, type DecorFile } from '../game/userDecor';

/** Короткий промпт, который достаточно вставить в чат с ИИ вместе с проектом и файлами из пакета */
export const SHORT_PROMPT = `Я прикладываю: (1) исходники моей игры «Велес» (React + three.js), (2) пакет из редактора декораций: veles-decor.json, userDecor.ts, vegEdit.ts, world-veg.patch и INSTRUCTION.md.

Задача — привести карту игры в точное соответствие с файлом veles-decor.json и ничего больше не менять:
 • maps.<карта>.items — добавить предметы (деревья, траву, камни, реквизит) ровно как в файле;
 • maps.<карта>.remove — УБРАТЬ из игры растительность, которая там уже есть (деревья, кусты, траву, папоротники, цветы, грибы, тростник, камни) в указанных кругах.
Строго следуй INSTRUCTION.md: userDecor.ts и vegEdit.ts копируются в src/game/ БЕЗ изменений; в flora.ts добавляются только три слова export; в world.ts применяется world-veg.patch (если не ложится — внеси те же правки вручную по описанию в INSTRUCTION.md); дальше — подключение в game.ts (World.removals ДО new World, UserDecor после него, вызов update в visuals, блокировка прохода через decorBlockers).
Для двух карт (main и tutorial) берутся разные списки. После правок запусти сборку и убедись, что она проходит без ошибок.`;

export function catalogTable() {
  const rows: string[] = ['| type | Название | Категория | Источник в коде игры | Непроходим |', '|---|---|---|---|---|'];
  for (const d of DECOR_LIST) rows.push(`| \`${d.id}\` | ${d.name} | ${CATS.find(c => c.id === d.cat)?.name} | ${d.src} | ${d.solid ? 'да' : 'нет'} |`);
  return rows.join('\n');
}

export function instructionMd(file: DecorFile) {
  const nMain = file.maps.main.items.length, nTut = file.maps.tutorial.items.length, rMain = file.maps.main.remove?.length ?? 0, rTut = file.maps.tutorial.remove?.length ?? 0;
  return `# Велес — как добавить расставленные декорации в игру

Этот пакет создан редактором декораций. Внутри:

| Файл | Что это |
|---|---|
| \`veles-decor.json\` | Сама карта: предметов — ${nMain} (основная) и ${nTut} (обучение); зон удаления родной растительности — ${rMain} (основная) и ${rTut} (обучение) |
| \`userDecor.ts\` | Готовый модуль-загрузчик предметов. Именно он рисовал их в редакторе, поэтому в игре всё выглядит 1:1 |
| \`vegEdit.ts\` | Готовый модуль, который убирает родную растительность игры по зонам удаления (тот же код, что в редакторе) |
| \`world-veg.patch\` | Маленькая правка \`src/game/world.ts\` (≈ 15 строк): точки подключения vegEdit.ts. Описана и словами — см. шаг 3 |
| \`INSTRUCTION.md\` | Этот файл |

## Для ИИ-помощника: что нужно сделать

Ничего не придумывай и не переделывай — загрузчик уже написан. Нужно только подключить его к проекту.

### 1. Скопировать загрузчик
Положить \`userDecor.ts\` в \`src/game/userDecor.ts\` **без изменений**.
Он использует то, что уже есть в проекте: \`models.ts\` (add, boxG, cylG, sphG, coneG, prismG, cm, M), \`nature.ts\` (makeBush, makeStoneNode, rockClusterGeo, rockGeo, rockMat), \`flora.ts\` (KINDS, floraMat), \`tutorialProps.ts\` (makeLadya, makeBarrel, makeSack), \`palette.ts\` (ROCK_DECOR), \`leaves.ts\` (leafState), \`util.ts\`, \`trees.ts\` (тип Species), а также \`World.kits\` и \`World.treeColor\`.

### 2. Открыть три имени в flora.ts
В \`src/game/flora.ts\` добавить слово \`export\` перед:
\`\`\`ts
interface KindDef { ... }          →  export interface KindDef { ... }
function floraMat(...) { ... }     →  export function floraMat(...) { ... }
const KINDS: Record<FloraKind, KindDef> = { ... }   →  export const KINDS: Record<FloraKind, KindDef> = { ... }
\`\`\`
Больше в flora.ts ничего не менять.

### 3. Правка world.ts (убирание родной растительности)
Положить \`vegEdit.ts\` в \`src/game/vegEdit.ts\` **без изменений**, затем применить \`world-veg.patch\` к \`src/game/world.ts\` (\`git apply world-veg.patch\`; если не ложится из-за других правок игры — внести те же изменения вручную). Суть правки:
1. Импорт: \`import { VegRemover, goneTrees, type Removal } from './vegEdit';\`
2. В класс \`World\` — поля: \`static removals: Removal[] = []; static vegKeep = false; static noBatch = false; vegRemover?: VegRemover; vegGone: Set<Tree> | null = null;\`
3. В конструкторе, **между** \`this.genTrees();\` и \`this.paintForestFloor();\`: \`this.vegGone = World.removals.length ? goneTrees(this, World.removals) : null;\` — и в \`paintForestFloor()\` в цикле по деревьям условие \`if (t.sp === 'dead')\` заменить на \`if (t.sp === 'dead' || this.vegGone?.has(t))\` (земля под убранными деревьями не темнеет).
4. В конструкторе, **между** \`this.flora = new Flora(this);\` и \`this.batchDecor();\`: \`if (World.vegKeep || World.removals.length) { this.vegRemover = new VegRemover(this, World.vegKeep); this.vegRemover.apply(World.removals); }\` и \`batchDecor()\` вызывать как \`if (!World.noBatch) this.batchDecor();\`.
5. В \`genDecor()\` пометить мелкий декор, чтобы vegEdit его узнавал: у кустов (оба цикла) \`b.userData.veg = 'bush';\` (в цикле ягодных ещё \`b.userData.berry = i % 2 === 0;\`), у грибов \`m.userData.veg = 'mushroom'; m.userData.glow = zn === 6;\`, у тростника \`m.userData.veg = 'reed';\`.

**Почему так безопасно.** Убирание идёт ПОСЛЕ всей генерации мира: случайные числа тратятся ровно как раньше, поэтому вся остальная растительность остаётся на прежних местах (и при следующей правке карты тоже). Убранное дерево получает \`amt = max = 0\` — как срубленное, номера деревьев в сохранениях не меняются. Убранные кусты с ягодами исчезают и из \`berrySpots\` (крестьяне не ходят за ягодами к несуществующему кусту). Нулевые зоны (\`remove\` пуст) ничего не меняют.

### 4. Положить карту
Скопировать \`veles-decor.json\` в \`src/game/veles-decor.json\` (в tsconfig уже включён \`resolveJsonModule\`).

### 5. Подключить в \`src/game/game.ts\`
\`\`\`ts
import { UserDecor, decorBlockers, type DecorFile } from './userDecor';
import { World } from './world'; // (уже импортирован — второй раз не нужно)
import decorData from './veles-decor.json';
\`\`\`
В поля класса \`Game\`:
\`\`\`ts
decor!: UserDecor;
\`\`\`
В конструкторе, **прямо перед** строкой \`this.world = new World(this.scene);\` (зоны удаления должны быть заданы ДО создания мира):
\`\`\`ts
World.removals = (decorData as unknown as DecorFile).maps[MAPCFG.tutorial ? 'tutorial' : 'main'].remove ?? [];
\`\`\`
В конструкторе, **сразу после** строки \`this.world = new World(this.scene);\`:
\`\`\`ts
this.decor = new UserDecor(this.scene, this.world);
const decorItems = (decorData as unknown as DecorFile).maps[MAPCFG.tutorial ? 'tutorial' : 'main'].items;
this.decor.setItems(decorItems);
for (const b of decorBlockers(decorItems)) this.world.markBlock(b.x, b.z, b.r); // деревья, камни, бочки и т.п. не проходимы
\`\`\`
В методе \`visuals(real, sdt)\`, **сразу после** строки \`this.world.update(this.time);\`:
\`\`\`ts
if (this.decor.update(this.seasonF, performance.now() / 1000)) this.shForce = true; // сезоны, листва, огонь, тени
\`\`\`
Всё. Декорации и убранная растительность статичны и в сохранения писать не нужно — они воссоздаются при каждом старте из JSON.

### 6. Проверить
Выполнить \`npm run build\` — сборка должна пройти. В игре предметы должны стоять там же, где в редакторе (координаты x, z — те же мировые, что у \`World.heightAt\`).

### Важно
* Основная карта и обучающая используют разные списки: \`maps.main.items\` / \`maps.main.remove\` и \`maps.tutorial.items\` / \`maps.tutorial.remove\`.
* **Зона удаления — это приказ.** Если в \`remove\` есть круг, всё указанное в нём (\`k\`) должно исчезнуть из игры, даже если раньше стояло там «по умолчанию». Не оставляй, не двигай и не «подправляй» убранное. Если карта изменилась (убрали ещё что-то или вернули) — просто замени veles-decor.json на новый, остальное не трогай.
* Если в \`items\` стоит предмет рядом с убранным — это осознанная замена («заменил ель на дуб»): и убрать, и поставить новое.
* Деревья из редактора — **визуальные** (их нельзя срубить), но блокируют проход. Если нужно, чтобы они давали дерево, — это отдельная доработка: создавать записи \`Tree\` в \`world.trees\`. Не делай этого, пока тебя не попросили.
* \`node_stone\` и \`node_iron\` в редакторе — только картинка россыпи/жилы. Добыча из них не работает; настоящие ресурсные узлы создаёт \`World.genNodes\`.
* Не меняй числа в JSON и не «улучшай» расстановку — это авторская раскладка.

## Формат veles-decor.json
\`\`\`json
{
  "format": "veles-decor", "version": 2,
  "world": { "width": 160, "height": 110 },
  "maps": {
    "main":     { "items": [ { "type": "tree_dub", "x": 41.2, "z": 60.1, "rot": 1.57, "scale": 1.1, "seed": 482113 } ],
                  "remove": [ { "x": 52.3, "z": 40.0, "r": 6, "k": ["trees", "bushes", "grass"] } ] },
    "tutorial": { "items": [ ... ], "remove": [ ... ] }
  }
}
\`\`\`
Поля предмета:
* \`type\` — тип из каталога ниже;
* \`x\`, \`z\` — мировые координаты (x: 0…160, z: 0…110);
* \`rot\` — поворот вокруг вертикали, радианы (нет поля = 0);
* \`scale\` — множитель размера, 1 = «как в игре» (нет поля = 1);
* \`seed\` — зерно: определяет вариант формы, оттенок, наклон (один seed — всегда один и тот же вид);
* \`dy\` — сдвиг по высоте относительно земли (нет поля = 0);
* \`tint\` — оттенок травы (номер в таблице оттенков семейства, см. GRASS_TINTS в userDecor.ts; нет поля = «авто»: оттенок выбирается по seed с теми же весами, что в игре). Нужен только для сизой травы, колосняка и багряной травы — их геометрия в игре серая и красится оттенком.

Зона удаления (\`remove\`):
* \`x\`, \`z\`, \`r\` — круг в мировых координатах: убирается всё, чьё основание (точка на земле) попало в круг;
* \`k\` — какие категории убирать: \`trees\` (деревья, в т. ч. дальний «картинный» лес), \`bushes\` (кусты и ягодные кусты), \`grass\` (травяные пучки и колоски: и фоновая трава из world.ts, и flora.ts), \`ferns\` (папоротники), \`flowers\`, \`mushrooms\` (в т. ч. светящиеся), \`reeds\` (тростник и рогоз), \`rocks\` (россыпи камней, галька, плоские камушки, комки земли; НЕ ресурсные жилы). Нет поля \`k\` = все, кроме \`rocks\`.
* Круг в 0.06 — это «один конкретный объект»: так редактор помечает растение, которое пользователь превратил в обычный предмет и потом передвинул/заменил (старый убран, новый стоит в \`items\`).

Высота над землёй вычисляется в игре из рельефа, в файле её нет. Ладья (\`ladya\`) стоит на уровне воды, если в этом месте глубже.

## Каталог типов
${catalogTable()}

## Если что-то пошло не так
* Растительность, которую просили убрать, осталась → проверь, что \`World.removals\` задан ДО \`new World(...)\`, а в world.ts есть вызов \`VegRemover\` между \`new Flora\` и \`batchDecor\`.
* Нет предмета в игре → проверь, что \`type\` есть в таблице выше, а \`maps.<карта>\` соответствует текущей карте (\`MAPCFG.tutorial\`).
* Ошибка «KINDS is not exported» → не выполнен шаг 2.
* Деревья без листвы зимой — это нормально (так же ведут себя игровые деревья).
`;
}

export function downloadBlob(name: string, blob: Blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const downloadJson = (file: DecorFile) => downloadBlob('veles-decor.json', new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }));
/** исходники модулей для пакета читает серверный маршрут — они всегда совпадают с теми, что работают в этом редакторе */
async function packSources(): Promise<{ userDecor: string; vegEdit: string; patch: string }> {
  const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
  const get = async (name: string) => {
    const r = await fetch(`${BASE}/pack/${name}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('Не удалось получить исходники пакета (' + r.status + ')');
    return r.text();
  };
  const [userDecor, vegEdit, patch] = await Promise.all([
    get('userDecor.ts'),
    get('vegEdit.ts'),
    get('world-veg.patch'),
  ]);
  return { userDecor, vegEdit, patch };
}
export async function downloadPack(file: DecorFile) {
  const src = await packSources();
  const zip = new JSZip();
  zip.file('veles-decor.json', JSON.stringify(file, null, 1));
  zip.file('userDecor.ts', src.userDecor);
  zip.file('vegEdit.ts', src.vegEdit);
  zip.file('world-veg.patch', src.patch);
  zip.file('INSTRUCTION.md', instructionMd(file) + '\n\n---\n\n## Готовый промпт для чата с ИИ\n\n' + SHORT_PROMPT + '\n');
  downloadBlob('veles-decor-pack.zip', await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }));
}
