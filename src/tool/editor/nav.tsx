import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Keyboard, Map as MapIcon, Redo2, Undo2 } from 'lucide-react';
import type { EditorEngine, MapId } from './engine';
import { Btn, TOOLS, cx } from './ui';

/** закрывать всплывающее окно по клику снаружи и по Esc */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (ev: MouseEvent) => { if (ref.current && !ref.current.contains(ev.target as Node)) setOpen(false); };
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); setOpen(false); } };
    window.addEventListener('mousedown', down); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key, true); };
  }, [open]);
  return { open, setOpen, ref };
}

/* ----------------------------------------------------------------------- выбор карты */
export const MAPS: { id: MapId; name: string; desc: string; emoji: string }[] = [
  { id: 'main', name: 'Основная карта', desc: 'Большой мир игры', emoji: '🌲' },
  { id: 'tutorial', name: 'Учебная карта', desc: 'Обучающая локация для новых игроков', emoji: '🎓' },
];

export function MapSwitcher({ e, map, onSwitch }: { e: EditorEngine | null; map: MapId; onSwitch: (m: MapId) => void }) {
  const { open, setOpen, ref } = usePopover();
  const cur = MAPS.find(m => m.id === map)!;
  // сколько предметов и зон удаления лежит на каждой карте — считаем при открытии списка
  const [stats, setStats] = useState<ReturnType<EditorEngine['exportFile']>['maps'] | null>(null);
  useEffect(() => { if (open && e) setStats(e.exportFile().maps); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} title="Выбрать карту (Alt+1 / Alt+2)"
        className={cx('flex items-center gap-2 h-9 pl-2.5 pr-2 rounded-lg border text-left transition',
          open ? 'bg-amber-400/20 border-amber-300/70' : 'bg-white/5 border-white/15 hover:bg-white/10 hover:border-white/30')}>
        <MapIcon size={15} className="text-amber-300 shrink-0" />
        <span className="leading-none">
          <span className="block text-[9px] uppercase tracking-[0.12em] text-stone-500">Карта</span>
          <span className="block text-[13px] font-semibold text-amber-100 mt-0.5">{cur.name}</span>
        </span>
        <ChevronDown size={15} className={cx('text-stone-400 transition-transform ml-1', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="listbox" className="absolute left-0 top-full mt-2 w-72 rounded-xl border border-white/15 bg-stone-900 shadow-2xl shadow-black/60 p-1.5 z-50">
          <div className="px-2 pt-1 pb-1.5 text-[10px] uppercase tracking-[0.14em] text-stone-500 font-semibold">Какую карту редактировать</div>
          {MAPS.map((m, i) => {
            const on = m.id === map, s = stats?.[m.id];
            return (
              <button key={m.id} role="option" aria-selected={on} onClick={() => { setOpen(false); onSwitch(m.id); }}
                className={cx('w-full flex items-center gap-3 rounded-lg px-2.5 py-2 text-left transition', on ? 'bg-amber-400/15' : 'hover:bg-white/10')}>
                <span className="text-2xl w-8 text-center shrink-0">{m.emoji}</span>
                <span className="flex-1 min-w-0">
                  <span className={cx('block text-[13px] font-semibold', on ? 'text-amber-100' : 'text-stone-100')}>{m.name}</span>
                  <span className="block text-[11px] text-stone-400 leading-snug">{m.desc}</span>
                  {s && <span className="block text-[10.5px] text-stone-500 mt-0.5 tabular-nums">{s.items.length} предм. · {s.remove?.length ?? 0} зон удаления</span>}
                </span>
                {on ? <Check size={16} className="text-amber-300 shrink-0" /> : <kbd className="text-[10px] text-stone-500 font-mono border border-white/10 rounded px-1 shrink-0">Alt+{i + 1}</kbd>}
              </button>
            );
          })}
          <div className="px-2.5 pt-1.5 pb-1 text-[10.5px] text-stone-500 leading-snug border-t border-white/10 mt-1">Каждая карта хранит свои предметы отдельно, всё сохраняется автоматически.</div>
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------- выпадающее меню «Файл» */
export interface MenuItem { icon: ReactNode; label: string; hint?: string; onClick: () => void }
export function MenuButton({ icon, label, items, align = 'right', title }: { icon: ReactNode; label: string; items: MenuItem[]; align?: 'left' | 'right'; title?: string }) {
  const { open, setOpen, ref } = usePopover();
  return (
    <div ref={ref} className="relative">
      <Btn active={false} onClick={() => setOpen(!open)} title={title} className={cx('!h-9 !px-3', open && '!bg-white/15 !border-white/30')}>
        {icon}<span className="hidden md:inline">{label}</span><ChevronDown size={13} className={cx('transition-transform opacity-70', open && 'rotate-180')} />
      </Btn>
      {open && (
        <div className={cx('absolute top-full mt-2 w-64 rounded-xl border border-white/15 bg-stone-900 shadow-2xl shadow-black/60 p-1.5 z-50', align === 'right' ? 'right-0' : 'left-0')}>
          {items.map(it => (
            <button key={it.label} onClick={() => { setOpen(false); it.onClick(); }} className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-stone-100 hover:bg-white/10 transition">
              <span className="text-amber-300 shrink-0">{it.icon}</span>
              <span className="flex-1">{it.label}</span>
              {it.hint && <kbd className="text-[10px] text-stone-500 font-mono border border-white/10 rounded px-1">{it.hint}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------- вертикальная панель инструментов поверх карты */
function Tip({ children }: { children: ReactNode }) {
  return <div className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-2.5 w-max max-w-[230px] rounded-lg bg-stone-950/95 border border-white/15 px-2.5 py-1.5 text-[11px] leading-snug text-stone-300 shadow-xl opacity-0 group-hover:opacity-100 transition-opacity delay-150 z-40">{children}</div>;
}

export function ToolRail({ e }: { e: EditorEngine }) {
  return (
    <div className="absolute left-3 top-3 z-20 flex flex-col items-center gap-1 rounded-2xl border border-white/15 bg-stone-900/90 backdrop-blur p-1.5 shadow-xl shadow-black/40">
      {TOOLS.map(t => {
        const on = e.tool === t.id;
        return (
          <div key={t.id} className="group relative">
            <button onClick={() => e.setTool(t.id)} aria-label={t.name} aria-pressed={on}
              className={cx('relative w-10 h-10 rounded-xl flex items-center justify-center transition border',
                on ? 'bg-amber-400 text-stone-900 border-amber-300 shadow-[0_0_14px_rgba(251,191,36,.4)]' : 'text-stone-200 border-transparent hover:bg-white/10 hover:border-white/15')}>
              {t.icon}
              <kbd className={cx('absolute right-0.5 bottom-0 text-[8px] font-mono leading-none', on ? 'text-stone-800/70' : 'text-stone-500')}>{t.key}</kbd>
            </button>
            <Tip><div className="text-stone-100 font-semibold mb-0.5">{t.name} <span className="font-mono text-amber-300">{t.key}</span></div>{t.hint}</Tip>
          </div>
        );
      })}
      <div className="w-6 h-px bg-white/10 my-0.5" />
      <div className="group relative">
        <button onClick={() => e.undo()} disabled={!e.canUndo} aria-label="Отменить" className="w-10 h-9 rounded-xl flex items-center justify-center text-stone-200 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition"><Undo2 size={16} /></button>
        <Tip>Отменить <span className="font-mono text-amber-300">Ctrl+Z</span></Tip>
      </div>
      <div className="group relative">
        <button onClick={() => e.redo()} disabled={!e.canRedo} aria-label="Повторить" className="w-10 h-9 rounded-xl flex items-center justify-center text-stone-200 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition"><Redo2 size={16} /></button>
        <Tip>Повторить <span className="font-mono text-amber-300">Ctrl+Y</span></Tip>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------- шпаргалка по горячим клавишам */
const KEYS: { title: string; rows: [string, string][] }[] = [
  { title: 'Инструменты', rows: [['V', 'Выбор'], ['B', 'Поставить'], ['G', 'Кисть'], ['X', 'Ластик'], ['T', 'Растительность игры']] },
  { title: 'Правка', rows: [['Ctrl+Z / Ctrl+Y', 'Отменить / повторить'], ['Ctrl+D', 'Дублировать'], ['Ctrl+A', 'Выделить всё'], ['Del', 'Удалить выделенное'], ['Esc', 'Снять выделение']] },
  { title: 'Предметы', rows: [['R / Shift+R', 'Повернуть на 15°'], ['[  ]', 'Радиус кисти / размер'], ['Shift/Ctrl + клик', 'Несколько типов в палитре'], ['/', 'Поиск в палитре']] },
  { title: 'Камера', rows: [['ПКМ + тянуть', 'Вращать'], ['СКМ / Пробел+ЛКМ', 'Двигать'], ['Колесо', 'Масштаб'], ['W A S D', 'Ходить'], ['Q / E', 'Повернуть'], ['F', 'К выделенному']] },
  { title: 'Файл и карты', rows: [['Ctrl+S', 'Сохранить .json'], ['Alt+1 / Alt+2', 'Основная / учебная карта']] },
];
export function Shortcuts() {
  const { open, setOpen, ref } = usePopover();
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className={cx('flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] transition', open ? 'bg-white/15 text-white' : 'text-stone-400 hover:text-stone-100 hover:bg-white/10')} title="Горячие клавиши">
        <Keyboard size={13} /><span className="hidden sm:inline">Горячие клавиши</span>
      </button>
      {open && (
        <div className="absolute bottom-full right-0 mb-2 w-[min(560px,92vw)] max-h-[70vh] overflow-y-auto rounded-xl border border-white/15 bg-stone-900 shadow-2xl shadow-black/60 p-4 z-50 grid sm:grid-cols-2 gap-x-6 gap-y-4">
          {KEYS.map(g => (
            <div key={g.title}>
              <div className="text-[10px] uppercase tracking-[0.14em] text-stone-500 font-semibold mb-1.5">{g.title}</div>
              <div className="space-y-1">
                {g.rows.map(([k, d]) => <div key={k} className="flex items-center justify-between gap-3 text-[12px]"><span className="text-stone-300">{d}</span><kbd className="font-mono text-[10.5px] text-amber-200 bg-white/5 border border-white/10 rounded px-1.5 py-0.5 whitespace-nowrap">{k}</kbd></div>)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------- нижняя строка состояния */
export function Hints({ e }: { e: EditorEngine }) {
  const c = e.cursor, t = TOOLS.find(x => x.id === e.tool);
  return (
    <div className="flex items-center gap-4 text-[11px] text-stone-400 w-full">
      <div className="tabular-nums whitespace-nowrap shrink-0">{c ? <>x <b className="text-stone-200">{c.x.toFixed(1)}</b> · z <b className="text-stone-200">{c.z.toFixed(1)}</b> · высота <b className="text-stone-200">{c.h.toFixed(2)}</b> · <span className="text-amber-200">{c.zone}</span></> : 'Наведите курсор на карту'}</div>
      {t && <div className="hidden md:flex items-center gap-1.5 min-w-0 truncate"><span className="text-amber-300 shrink-0">{t.icon}</span><b className="text-stone-200 shrink-0">{t.name}</b><span className="truncate hidden xl:inline">— {t.hint}</span></div>}
      <div className="ml-auto flex items-center gap-3 shrink-0">
        <Shortcuts />
        <span className="tabular-nums whitespace-nowrap">{e.fps} FPS</span>
      </div>
    </div>
  );
}
