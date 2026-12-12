'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BookOpen, Download, Upload, PackageOpen, Check, Copy, X, AlertTriangle, PanelLeft, PanelRight, FolderOpen } from 'lucide-react';
import { EditorEngine, storedMap, setStoredMap, type MapId } from './editor/engine';
import { Palette, RightPanel, Btn, cx } from './editor/ui';
import { MapSwitcher, MenuButton, ToolRail, Hints, MAPS } from './editor/nav';
import { SHORT_PROMPT, downloadJson, downloadPack, catalogTable } from './editor/guide';

const noop = () => () => {};
const PANELS_KEY = 'veles-ui-panels';
const initialPanels = () => {
  try { const v = JSON.parse(localStorage.getItem(PANELS_KEY) || ''); if (typeof v?.left === 'boolean' && typeof v?.right === 'boolean') return v as { left: boolean; right: boolean }; } catch { /* ignore */ }
  const w = window.innerWidth; // на узких экранах панели по умолчанию свёрнуты, чтобы осталось место под карту
  return { left: w >= 1000, right: w >= 1300 };
};

function Guide({ e, onClose }: { e: EditorEngine; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [showCat, setShowCat] = useState(false);
  const file = () => e.exportFile();
  const copy = async () => { try { await navigator.clipboard.writeText(SHORT_PROMPT); } catch { /* ignore */ } setCopied(true); setTimeout(() => setCopied(false), 1800); };
  const step = (n: number, title: string, body: React.ReactNode) => (
    <div className="flex gap-3">
      <div className="shrink-0 w-7 h-7 rounded-full bg-amber-400 text-stone-900 font-bold text-sm flex items-center justify-center mt-0.5">{n}</div>
      <div className="min-w-0 flex-1"><div className="font-semibold text-stone-100 mb-1">{title}</div><div className="text-sm text-stone-300 leading-relaxed space-y-2">{body}</div></div>
    </div>
  );
  const f = file();
  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="w-full max-w-3xl max-h-[92vh] overflow-hidden flex flex-col rounded-2xl border border-white/15 bg-stone-900 shadow-2xl" onMouseDown={ev => ev.stopPropagation()}>
        <div className="flex items-center gap-3 px-5 py-4 border-b border-white/10">
          <BookOpen className="text-amber-300" size={20} />
          <div className="flex-1"><div className="font-title text-lg text-amber-100 leading-none" style={{ fontFamily: 'Georgia, serif' }}>Как перенести расстановку в игру</div>
            <div className="text-xs text-stone-500 mt-1">Основная: {f.maps.main.items.length} предм. / {f.maps.main.remove?.length ?? 0} зон удаления · Обучение: {f.maps.tutorial.items.length} предм. / {f.maps.tutorial.remove?.length ?? 0} зон</div></div>
          <button onClick={onClose} className="text-stone-400 hover:text-white"><X size={20} /></button>
        </div>
        <div className="overflow-y-auto px-5 py-5 space-y-5">
          {step(1, 'Расставьте декорации', <p>Выберите карту в списке «Карта» вверху слева (основная или учебная), набирайте предметы слева и расставляйте. Чтобы <b>убрать, заменить или подвинуть то, что уже растёт в игре</b>, возьмите инструмент «Растительность игры» (T): «Убрать» — стирает кистью, «Вернуть» — возвращает, «В предметы» — превращает растения игры в обычные предметы, которые можно двигать, менять тип и размер. Всё сохраняется в браузере автоматически, обе карты хранятся отдельно.</p>)}
          {step(2, 'Скачайте пакет для ИИ', <>
            <p>Кнопка ниже скачает один архив <b>veles-decor-pack.zip</b> с пятью файлами:</p>
            <ul className="list-disc pl-5 space-y-0.5 text-stone-400">
              <li><b className="text-stone-200">veles-decor.json</b> — ваша карта (обе карты сразу);</li>
              <li><b className="text-stone-200">userDecor.ts</b> — готовый загрузчик: тот же код, что рисует предметы в этом редакторе, поэтому в игре будет 1-в-1;</li>
              <li><b className="text-stone-200">vegEdit.ts</b> + <b className="text-stone-200">world-veg.patch</b> — убирание растительности, которая уже есть в игре (деревья, кусты, трава, цветы…): тот же код, что в редакторе, и маленькая правка world.ts;</li>
              <li><b className="text-stone-200">INSTRUCTION.md</b> — подробная инструкция для ИИ с каталогом всех предметов.</li>
            </ul>
            <div className="flex flex-wrap gap-2 pt-1">
              <Btn onClick={() => downloadPack(file()).catch(err => alert(String(err?.message ?? err)))} className="!bg-amber-400 !text-stone-900 !border-amber-300 !px-4 !py-2 !text-sm"><PackageOpen size={16} />Скачать пакет для ИИ (.zip)</Btn>
              <Btn onClick={() => downloadJson(file())} className="!py-2"><Download size={14} />Только карта (.json)</Btn>
            </div>
          </>)}
          {step(3, 'Отдайте ИИ проект и пакет', <>
            <p>Откройте чат с ИИ-помощником по программированию (тот, с которым вы делаете игру) и приложите <b>свой проект «Велес» целиком</b> + файлы из архива. Затем отправьте такой текст:</p>
            <pre className="whitespace-pre-wrap rounded-lg bg-black/40 border border-white/10 p-3 text-[12px] text-stone-200 leading-relaxed font-sans">{SHORT_PROMPT}</pre>
            <Btn onClick={copy}>{copied ? <><Check size={14} />Скопировано</> : <><Copy size={14} />Скопировать текст</>}</Btn>
          </>)}
          {step(4, 'Что сделает ИИ (проверьте результат)', <>
            <ol className="list-decimal pl-5 space-y-1 text-stone-400">
              <li>Положит <code className="text-amber-200">userDecor.ts</code> и <code className="text-amber-200">vegEdit.ts</code> в <code className="text-amber-200">src/game/</code>, а <code className="text-amber-200">veles-decor.json</code> — рядом, и применит <code className="text-amber-200">world-veg.patch</code> к <code className="text-amber-200">world.ts</code>.</li>
              <li>В <code className="text-amber-200">flora.ts</code> добавит слово <code className="text-amber-200">export</code> перед тремя объявлениями (KINDS, floraMat, KindDef).</li>
              <li>В <code className="text-amber-200">game.ts</code> создаст <code className="text-amber-200">UserDecor</code> сразу после <code className="text-amber-200">new World(...)</code>, подставит список для нужной карты (main / tutorial) и будет вызывать <code className="text-amber-200">decor.update()</code> каждый кадр (сезоны, листва, огонь).</li>
              <li>Отметит деревья, камни и бочки непроходимыми (<code className="text-amber-200">world.markBlock</code>).</li>
              <li>Задаст <code className="text-amber-200">World.removals</code> до <code className="text-amber-200">new World(...)</code> — тогда игра сама уберёт всё, что вы стёрли в редакторе.</li>
              <li>Запустит <code className="text-amber-200">npm run build</code> — сборка должна пройти.</li>
            </ol>
            <p className="text-stone-500">Декорации — только визуальные: срубить их или добыть из них ресурс нельзя (это отдельная доработка, если понадобится — скажите ИИ). Убранные деревья ведут себя как срубленные: на сохранения игры это не влияет.</p>
          </>)}
          {step(5, 'Вернуться к правкам позже', <p>Откройте меню «Файл» → «Загрузить .json» и выберите <b>veles-decor.json</b> — карта загрузится обратно в редактор. Так можно переносить работу между компьютерами.</p>)}
          <div>
            <button onClick={() => setShowCat(s => !s)} className="text-xs text-amber-200 hover:underline">{showCat ? 'Скрыть' : 'Показать'} каталог типов (тот же список лежит в INSTRUCTION.md)</button>
            {showCat && <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-black/40 border border-white/10 p-3 text-[10.5px] text-stone-300 leading-snug">{catalogTable()}</pre>}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<EditorEngine | null>(null);
  const [error, setError] = useState('');
  const [guide, setGuide] = useState(false);
  const [toast, setToast] = useState('');
  const [switching, setSwitching] = useState<MapId | null>(null);
  const [panels, setPanels] = useState(initialPanels);
  const fileIn = useRef<HTMLInputElement>(null);
  const map: MapId = storedMap();

  useEffect(() => {
    let eng: EditorEngine | null = null, dead = false;
    const timer = setTimeout(() => {
      if (dead || !host.current) return;
      try { eng = new EditorEngine(host.current, map); setEngine(eng); }
      catch (err) { console.error(err); setError(String((err as Error)?.message ?? err)); }
    }, 80); // даём интерфейсу показать «Строим мир…» до тяжёлой генерации карты
    return () => { dead = true; clearTimeout(timer); eng?.dispose(); };
  }, [map]);

  useSyncExternalStore(engine ? engine.subscribe : noop, engine ? engine.getVersion : () => 0);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3500); };
  const switchMap = (m: MapId) => {
    if (m === map) return;
    engine?.flushSave(); setStoredMap(m); setSwitching(m);
    setTimeout(() => location.reload(), 60);
  };
  const onFile = async (f?: File) => { if (!f || !engine) return; say(engine.importFile(await f.text())); if (fileIn.current) fileIn.current.value = ''; };
  const togglePanel = (k: 'left' | 'right') => setPanels(p => { const n = { ...p, [k]: !p[k] }; try { localStorage.setItem(PANELS_KEY, JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const saveJson = () => { if (engine) { downloadJson(engine.exportFile()); say('Карта сохранена в veles-decor.json'); } };

  // Ctrl+S — сохранить карту, Alt+1 / Alt+2 — переключить карту
  const hot = useRef<(ev: KeyboardEvent) => void>(() => {});
  hot.current = ev => {
    if ((ev.ctrlKey || ev.metaKey) && ev.code === 'KeyS') { ev.preventDefault(); saveJson(); return; }
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey) {
      const i = ev.code === 'Digit1' ? 0 : ev.code === 'Digit2' ? 1 : -1;
      if (i >= 0) { ev.preventDefault(); switchMap(MAPS[i].id); }
    }
  };
  useEffect(() => { const h = (ev: KeyboardEvent) => hot.current(ev); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);

  const panelBtn = (k: 'left' | 'right', icon: React.ReactNode, title: string) => (
    <button onClick={() => togglePanel(k)} title={title} aria-pressed={panels[k]}
      className={cx('h-9 w-9 flex items-center justify-center rounded-lg border transition', panels[k] ? 'bg-white/10 border-white/20 text-amber-200' : 'bg-transparent border-white/10 text-stone-400 hover:bg-white/10')}>{icon}</button>
  );

  return (
    <div className="fixed inset-0 flex flex-col bg-stone-950 text-stone-100 text-sm overflow-hidden" style={{ fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' }}>
      {/* верхняя панель: только самое главное, чтобы всё помещалось на любом экране */}
      <header className="h-14 shrink-0 flex items-center gap-2 px-3 border-b border-white/10 bg-stone-900/95 z-30">
        <div className="flex items-center gap-2.5 pr-1 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-300 to-amber-600 flex items-center justify-center text-stone-900 text-lg shadow">🌲</div>
          <div className="leading-tight hidden xl:block whitespace-nowrap"><div className="text-amber-100 font-semibold" style={{ fontFamily: 'Georgia, serif' }}>Велес · Редактор декораций</div><div className="text-[10px] text-stone-500">3D-карта прямо из игры</div></div>
        </div>
        <div className="w-px h-6 bg-white/10 mx-1 hidden sm:block" />
        <MapSwitcher e={engine} map={map} onSwitch={switchMap} />
        <div className="flex-1 min-w-0" />
        <input ref={fileIn} type="file" accept=".json,application/json" className="hidden" onChange={ev => onFile(ev.target.files?.[0])} />
        <MenuButton icon={<FolderOpen size={14} />} label="Файл" title="Загрузить и сохранить карту" items={[
          { icon: <Upload size={15} />, label: 'Загрузить .json…', onClick: () => fileIn.current?.click() },
          { icon: <Download size={15} />, label: 'Сохранить .json', hint: 'Ctrl+S', onClick: saveJson },
          { icon: <BookOpen size={15} />, label: 'Инструкция', onClick: () => setGuide(true) },
        ]} />
        <Btn onClick={() => setGuide(true)} title="Скачать пакет для ИИ и посмотреть инструкцию" className="!h-9 !px-3 !bg-amber-400 !text-stone-900 !border-amber-300 font-semibold hover:!bg-amber-300"><PackageOpen size={15} /><span className="hidden md:inline">Пакет для ИИ</span></Btn>
        <div className="w-px h-6 bg-white/10 mx-1 hidden sm:block" />
        {panelBtn('left', <PanelLeft size={16} />, panels.left ? 'Скрыть палитру предметов' : 'Показать палитру предметов')}
        {panelBtn('right', <PanelRight size={16} />, panels.right ? 'Скрыть панель свойств' : 'Показать панель свойств')}
      </header>

      <div className="flex-1 min-h-0 flex">
        <aside className={cx('shrink-0 border-white/10 bg-stone-900/90 min-h-0 overflow-hidden transition-[width] duration-200', panels.left ? 'w-[300px] border-r' : 'w-0')}>
          <div className="w-[300px] h-full">{engine && <Palette e={engine} />}</div>
        </aside>
        <main className="relative flex-1 min-w-0 flex flex-col">
          <div ref={host} className="relative flex-1 min-h-0 bg-black" />
          {engine && <ToolRail e={engine} />}
          {!engine && !error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-stone-950 z-20">
              <div className="text-5xl animate-pulse">🌲</div>
              <div className="text-amber-100 text-lg" style={{ fontFamily: 'Georgia, serif' }}>{switching ? `Открываем: ${MAPS.find(m => m.id === switching)?.name}…` : 'Строим мир Велеса…'}</div>
              <div className="text-xs text-stone-500">Генерация карты, лесов и теней — несколько секунд</div>
            </div>
          )}
          {switching && engine && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-stone-950/85 backdrop-blur-sm z-40">
              <div className="text-4xl animate-pulse">{MAPS.find(m => m.id === switching)?.emoji}</div>
              <div className="text-amber-100 text-lg" style={{ fontFamily: 'Georgia, serif' }}>Открываем: {MAPS.find(m => m.id === switching)?.name}…</div>
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center bg-stone-950 z-20 p-8">
              <div className="max-w-md text-center space-y-3"><AlertTriangle className="mx-auto text-amber-300" size={36} /><div className="text-lg text-amber-100">Не удалось запустить 3D</div><div className="text-sm text-stone-400">Редактору нужен браузер с поддержкой WebGL 2 (Chrome, Edge, Firefox). Проверьте, что включено аппаратное ускорение.</div><div className="text-xs text-stone-600 break-words">{error}</div></div>
            </div>
          )}
          {toast && <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 rounded-lg bg-stone-900/95 border border-amber-300/40 px-4 py-2 text-sm text-amber-100 shadow-xl">{toast}</div>}
          {engine && engine.tool === 'place' && !engine.cursor && <div className="absolute bottom-12 left-1/2 -translate-x-1/2 pointer-events-none rounded-full bg-black/55 px-3 py-1 text-[11px] text-stone-300">Наведите на карту и кликните, чтобы поставить: ЛКМ</div>}
          <div className="h-8 shrink-0 flex items-center px-3 border-t border-white/10 bg-stone-900/95 relative z-30">{engine && <Hints e={engine} />}</div>
        </main>
        <aside className={cx('shrink-0 border-white/10 bg-stone-900/90 min-h-0 overflow-hidden transition-[width] duration-200', panels.right ? 'w-[290px] border-l' : 'w-0')}>
          <div className="w-[290px] h-full">{engine && <RightPanel e={engine} />}</div>
        </aside>
      </div>
      {guide && engine && <Guide e={engine} onClose={() => setGuide(false)} />}
    </div>
  );
}
