import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MousePointer2, Stamp, SprayCan, Eraser, Trash2, Copy, Crosshair, Dices, Search, X, Sun, Snowflake, Leaf, Flower2, Sunrise, Sunset, Moon, RotateCw, Axe, Replace, RotateCcw, ArrowRightLeft, History } from 'lucide-react';
import { CATS, DECOR, DECOR_LIST, GRASS_TINTS, tintFamily, type DecorCat, type TintFamily } from '../game/userDecor';
import type { EditorEngine, Tool, VegMode } from './engine';
import { VEG_CATS, ALL_VEG, DEFAULT_VEG } from '../game/vegEdit';

export const cx = (...a: (string | false | undefined | null)[]) => a.filter(Boolean).join(' ');

export function Btn({ active, onClick, children, title, className, disabled }: { active?: boolean; onClick?: () => void; children: ReactNode; title?: string; className?: string; disabled?: boolean }) {
  return (
    <button title={title} disabled={disabled} onClick={onClick}
      className={cx('inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition select-none border',
        active ? 'bg-amber-400/90 text-stone-900 border-amber-300 shadow-[0_0_14px_rgba(251,191,36,.35)]' : 'bg-white/5 text-stone-200 border-white/10 hover:bg-white/10 hover:border-white/20',
        disabled && 'opacity-35 pointer-events-none', className)}>
      {children}
    </button>
  );
}

export function Slider({ label, value, min, max, step, onChange, fmt, onStart }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string; onStart?: () => void }) {
  return (
    <label className="block">
      <div className="flex justify-between text-[11px] text-stone-400 mb-0.5"><span>{label}</span><span className="text-amber-200 tabular-nums">{fmt ? fmt(value) : value}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onPointerDown={onStart} onChange={e => onChange(+e.target.value)} className="w-full accent-amber-400 h-1.5" />
    </label>
  );
}

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="px-3 py-3 border-b border-white/10">
      <div className="flex items-center justify-between mb-2"><div className="text-[10px] uppercase tracking-[0.14em] text-stone-500 font-semibold">{title}</div>{right}</div>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

/** выбор оттенка травы одного семейства: «авто» (как в игре) или конкретный цвет. cur: -1 авто, -2 у выбранных разные */
function TintRow({ fam, cur, onPick }: { fam: TintFamily; cur: number; onPick: (v: number) => void }) {
  const g = GRASS_TINTS[fam];
  return (
    <div>
      <div className="flex justify-between text-[11px] text-stone-400 mb-1">
        <span>Оттенок: {g.name}</span>
        <span className="text-amber-200">{cur === -1 ? 'авто' : cur === -2 ? 'разные' : g.list[cur]?.name}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button onClick={() => onPick(-1)} title="Авто: оттенок выбирается случайно, с теми же весами, что и в игре"
          className={cx('h-7 px-2 rounded-md border text-[11px] transition', cur === -1 ? 'bg-amber-400/90 text-stone-900 border-amber-300 font-semibold' : 'bg-white/5 border-white/10 text-stone-300 hover:bg-white/10')}>Авто</button>
        {g.list.map((t, i) => (
          <button key={t.hex} onClick={() => onPick(i)} title={t.name}
            className={cx('h-7 w-7 rounded-md border-2 transition', cur === i ? 'border-amber-300 scale-110 shadow-[0_0_10px_rgba(251,191,36,.5)]' : 'border-white/15 hover:border-white/50')}
            style={{ background: t.hex }} />
        ))}
      </div>
    </div>
  );
}
const FAMS: TintFamily[] = ['fescue', 'spike', 'red'];

export const TOOLS: { id: Tool; name: string; key: string; icon: ReactNode; hint: string }[] = [
  { id: 'select', name: 'Выбор', key: 'V', icon: <MousePointer2 size={15} />, hint: 'Выделять и двигать предметы' },
  { id: 'place', name: 'Поставить', key: 'B', icon: <Stamp size={15} />, hint: 'Ставить по одному' },
  { id: 'brush', name: 'Кисть', key: 'G', icon: <SprayCan size={15} />, hint: 'Рассыпать много предметов' },
  { id: 'erase', name: 'Ластик', key: 'X', icon: <Eraser size={15} />, hint: 'Стирать в радиусе' },
  { id: 'veg', name: 'Растительность игры', key: 'T', icon: <Axe size={15} />, hint: 'Убрать, вернуть или превратить в предметы ту растительность, что уже есть в игре' },
];

/* ----------------------------------------------------------------------- палитра */
export function Palette({ e }: { e: EditorEngine }) {
  const [cat, setCat] = useState<DecorCat | 'all'>('trees');
  const [q, setQ] = useState('');
  const counts = e.countByType();
  const searchRef = useRef<HTMLInputElement>(null);
  const [recent, setRecent] = useState<string[]>(() => { try { return (JSON.parse(localStorage.getItem('veles-ui-recent') || '[]') as string[]).filter(id => DECOR[id]); } catch { return []; } });
  // «/» — быстрый переход в поиск
  useEffect(() => {
    const h = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey || t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.tagName === 'SELECT') return;
      ev.preventDefault(); searchRef.current?.focus(); searchRef.current?.select();
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, []);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return DECOR_LIST.filter(d => (s ? d.name.toLowerCase().includes(s) || d.id.includes(s) : cat === 'all' || d.cat === cat));
  }, [cat, q]);
  const pick = (id: string, multi: boolean) => {
    let next: string[];
    if (multi) next = e.types.includes(id) ? (e.types.length > 1 ? e.types.filter(t => t !== id) : e.types) : [...e.types, id];
    else next = [id];
    const rec = [id, ...recent.filter(r => r !== id)].slice(0, 8);
    setRecent(rec); try { localStorage.setItem('veles-ui-recent', JSON.stringify(rec)); } catch { /* ignore */ }
    e.setTypes(next);
    if (e.tool === 'select') e.setTool('place');
  };
  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-3 pb-2 space-y-2 border-b border-white/10">
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-2.5 text-stone-500" />
          <input ref={searchRef} value={q} onChange={ev => setQ(ev.target.value)} placeholder="Поиск предмета…  ( / )" className="w-full bg-black/30 border border-white/10 rounded-lg pl-8 pr-7 py-2 text-sm text-stone-100 placeholder:text-stone-500 outline-none focus:border-amber-300/60" />
          {q && <button onClick={() => setQ('')} className="absolute right-2 top-2.5 text-stone-500 hover:text-stone-200"><X size={14} /></button>}
        </div>
        {recent.length > 0 && !q && (
          <div className="flex items-center gap-1" title="Недавно выбранные предметы">
            <History size={13} className="text-stone-500 shrink-0 mr-0.5" />
            {recent.map(id => (
              <button key={id} onClick={ev => pick(id, ev.shiftKey || ev.ctrlKey || ev.metaKey)} title={DECOR[id].name}
                className={cx('w-8 h-8 shrink-0 rounded-lg border flex items-center justify-center text-lg transition', e.types.includes(id) ? 'bg-amber-400/20 border-amber-300' : 'bg-white/5 border-white/10 hover:bg-white/10')}>{DECOR[id].icon}</button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-1">
          {CATS.map(c => (
            <button key={c.id} onClick={() => { setCat(c.id); setQ(''); }}
              className={cx('px-2 py-1 rounded-md text-[11px] border transition', cat === c.id && !q ? 'bg-amber-400/90 text-stone-900 border-amber-300 font-semibold' : 'bg-white/5 border-white/10 text-stone-300 hover:bg-white/10')}>
              <span className="mr-1">{c.icon}</span>{c.name}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-2.5 grid grid-cols-3 gap-1.5 content-start">
        {list.map(d => {
          const on = e.types.includes(d.id), n = counts[d.id];
          return (
            <button key={d.id} onClick={ev => pick(d.id, ev.shiftKey || ev.ctrlKey || ev.metaKey)} title={`${d.name}\n${d.src}`}
              className={cx('relative aspect-[1/1.02] rounded-xl border flex flex-col items-center justify-center gap-1 p-1 text-center transition',
                on ? 'bg-amber-400/15 border-amber-300 shadow-[inset_0_0_0_1px_rgba(252,211,77,.5)]' : 'bg-white/[.04] border-white/10 hover:bg-white/10 hover:border-white/25')}>
              <span className="text-[26px] leading-none drop-shadow">{d.icon}</span>
              <span className="text-[10.5px] leading-tight text-stone-200 line-clamp-2">{d.name}</span>
              {n ? <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-black/60 text-[9px] text-amber-200 flex items-center justify-center tabular-nums">{n}</span> : null}
            </button>
          );
        })}
        {!list.length && <div className="col-span-3 text-center text-xs text-stone-500 py-8">Ничего не найдено</div>}
      </div>
      <div className="px-3 py-2 text-[10.5px] text-stone-500 border-t border-white/10 leading-snug">
        Shift/Ctrl + клик — выбрать несколько типов: кисть и «Поставить» будут брать случайный из них.
        {e.types.length > 1 && <span className="text-amber-200"> Выбрано типов: {e.types.length}.</span>}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------- правая панель */
const SEASONS = [{ n: 'Весна', i: <Flower2 size={13} />, v: 0.5 }, { n: 'Лето', i: <Sun size={13} />, v: 1.5 }, { n: 'Осень', i: <Leaf size={13} />, v: 2.55 }, { n: 'Зима', i: <Snowflake size={13} />, v: 3.5 }];
const HOURS = [{ n: 'Утро', i: <Sunrise size={13} />, v: 7.5 }, { n: 'День', i: <Sun size={13} />, v: 13 }, { n: 'Вечер', i: <Sunset size={13} />, v: 18.5 }, { n: 'Ночь', i: <Moon size={13} />, v: 23 }];

export function SceneControls({ e }: { e: EditorEngine }) {
  const sIdx = Math.floor(e.seasonF) % 4;
  const hh = Math.floor(e.hour), mm = Math.round((e.hour - hh) * 60);
  return (
    <Section title="Свет и сезон — как в игре">
      <div className="grid grid-cols-4 gap-1">{SEASONS.map((s, i) => <Btn key={s.n} active={sIdx === i} onClick={() => e.setSeason(s.v)} className="!px-1">{s.i}{s.n}</Btn>)}</div>
      <Slider label="Время года (плавно)" value={+e.seasonF.toFixed(2)} min={0} max={3.99} step={0.01} onChange={v => e.setSeason(v)} fmt={v => `${(v % 1 * 100).toFixed(0)}% · ${SEASONS[Math.floor(v) % 4].n}`} />
      <div className="grid grid-cols-4 gap-1">{HOURS.map(s => <Btn key={s.n} active={Math.abs(e.hour - s.v) < 0.01} onClick={() => e.setHour(s.v)} className="!px-1">{s.i}{s.n}</Btn>)}</div>
      <Slider label="Время суток" value={e.hour} min={0} max={24} step={0.25} onChange={v => e.setHour(v)} fmt={() => `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`} />
      <div className="flex items-center gap-2">
        <select value={e.quality} onChange={ev => e.setQuality(ev.target.value as any)} className="flex-1 bg-black/30 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-stone-200 outline-none">
          <option value="high">Графика: высокая</option><option value="medium">Графика: средняя</option><option value="low">Графика: низкая</option>
        </select>
        <label className="flex items-center gap-1.5 text-xs text-stone-300"><input type="checkbox" checked={e.shadows} onChange={ev => e.setShadows(ev.target.checked)} className="accent-amber-400" />Тени</label>
      </div>
    </Section>
  );
}

function ToolOptions({ e }: { e: EditorEngine }) {
  const o = e.opts;
  const showSize = e.tool === 'place' || e.tool === 'brush';
  return (
    <>
      {showSize && (
        <Section title={e.tool === 'brush' ? 'Параметры кисти' : 'Параметры предмета'}>
          {e.tool === 'brush' && <>
            <Slider label="Радиус кисти" value={o.radius} min={1} max={30} step={0.5} onChange={v => e.setOpts({ radius: v })} fmt={v => v.toFixed(1)} />
            <Slider label="Предметов за мазок" value={o.count} min={1} max={40} step={1} onChange={v => e.setOpts({ count: v })} />
            <Slider label="Разрежённость (расстояние)" value={o.spacing} min={0} max={2} step={0.05} onChange={v => e.setOpts({ spacing: v })} fmt={v => v.toFixed(2)} />
          </>}
          <Slider label="Размер" value={o.size} min={0.3} max={3} step={0.05} onChange={v => e.setOpts({ size: v })} fmt={v => `×${v.toFixed(2)}`} />
          <Slider label="Случайный разброс размера" value={o.sizeJitter} min={0} max={0.6} step={0.02} onChange={v => e.setOpts({ sizeJitter: v })} fmt={v => `±${Math.round(v * 100)}%`} />
          <label className="flex items-center gap-2 text-xs text-stone-300"><input type="checkbox" checked={o.randRot} onChange={ev => e.setOpts({ randRot: ev.target.checked })} className="accent-amber-400" />Случайный поворот</label>
          {!o.randRot && <Slider label="Угол (R — повернуть на 15°)" value={o.rot} min={0} max={359} step={1} onChange={v => e.setOpts({ rot: v })} fmt={v => `${v}°`} />}
          {FAMS.filter(f => e.types.some(t => tintFamily(t) === f)).map(f => (
            <TintRow key={f} fam={f} cur={o.tints[f]} onPick={v => e.setOpts({ tints: { ...o.tints, [f]: v } })} />
          ))}
          {e.tool === 'place' && <label className="flex items-center gap-2 text-xs text-stone-300"><input type="checkbox" checked={o.snap} onChange={ev => e.setOpts({ snap: ev.target.checked })} className="accent-amber-400" />Привязка к сетке 0.5</label>}
        </Section>
      )}
      {e.tool === 'veg' && <VegOptions e={e} />}
      {e.tool === 'erase' && (
        <Section title="Ластик">
          <Slider label="Радиус" value={o.radius} min={0.5} max={30} step={0.5} onChange={v => e.setOpts({ radius: v })} fmt={v => v.toFixed(1)} />
          <label className="flex items-center gap-2 text-xs text-stone-300"><input type="checkbox" checked={o.onlyType} onChange={ev => e.setOpts({ onlyType: ev.target.checked })} className="accent-amber-400" />Стирать только выбранные в палитре типы</label>
        </Section>
      )}
    </>
  );
}


const VEG_MODES: { id: VegMode; name: string; icon: ReactNode; hint: string }[] = [
  { id: 'remove', name: 'Убрать', icon: <Axe size={13} />, hint: 'Водите кистью по карте: выбранная растительность игры исчезнет (и в самой игре тоже)' },
  { id: 'restore', name: 'Вернуть', icon: <RotateCcw size={13} />, hint: 'Снять зоны удаления, попавшие под кисть: растительность игры вернётся' },
  { id: 'convert', name: 'В предметы', icon: <ArrowRightLeft size={13} />, hint: 'Превратить растительность игры под кистью в обычные предметы редактора — их можно двигать, менять тип и размер, удалять' },
];
function VegOptions({ e }: { e: EditorEngine }) {
  const o = e.opts, mode = VEG_MODES.find(m => m.id === e.vegMode)!;
  const cnt = e.vegStats;
  return (
    <Section title="Растительность игры" right={<span className="text-[11px] text-amber-200 tabular-nums" title="зон удаления на этой карте">{e.removals.length} зон</span>}>
      <div className="grid grid-cols-3 gap-1">
        {VEG_MODES.map(m => <Btn key={m.id} active={e.vegMode === m.id} onClick={() => e.setVegMode(m.id)} className="!px-1 !text-[11px]" title={m.hint}>{m.icon}{m.name}</Btn>)}
      </div>
      <div className="text-[11px] text-stone-400 leading-snug">{mode.hint}.</div>
      <Slider label="Радиус кисти ([ и ] — меняют)" value={o.radius} min={0.3} max={40} step={0.1} onChange={v => e.setOpts({ radius: v })} fmt={v => v.toFixed(1)} />
      <div>
        <div className="flex items-center justify-between text-[11px] text-stone-400 mb-1">
          <span>Что трогать</span>
          <span className="flex gap-2"><button className="hover:text-amber-200" onClick={() => e.setVegCats([...DEFAULT_VEG])}>растения</button><button className="hover:text-amber-200" onClick={() => e.setVegCats([...ALL_VEG])}>всё</button></span>
        </div>
        <div className="grid grid-cols-2 gap-1">
          {VEG_CATS.map(c => {
            const on = e.vegCats.includes(c.id), n = cnt[c.id];
            return (
              <button key={c.id} title={c.hint} onClick={() => e.toggleVegCat(c.id)}
                className={cx('flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11.5px] text-left transition', on ? 'bg-amber-400/15 border-amber-300 text-amber-100' : 'bg-white/[.04] border-white/10 text-stone-400 hover:bg-white/10')}>
                <span>{c.icon}</span><span className="flex-1 truncate">{c.name}</span>{n ? <span className="text-[10px] text-red-300 tabular-nums" title="убрано">−{n}</span> : null}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Btn onClick={() => { if (confirm(`Убрать с этой карты ВСЮ выбранную растительность игры (${e.vegCats.map(c => VEG_CATS.find(v => v.id === c)!.name.toLowerCase()).join(', ')})? Можно отменить через Ctrl+Z.`)) e.removeEverywhere(e.vegCats); }} className="!border-red-400/30 !text-red-300 hover:!bg-red-500/15" title="Одной зоной на всю карту">Убрать везде</Btn>
        <Btn onClick={() => { if (e.removals.length && confirm('Снять все зоны удаления на этой карте? Растительность игры вернётся.')) e.clearRemovals(); }} disabled={!e.removals.length}>Вернуть всё</Btn>
      </div>
      <div className="text-[10.5px] text-stone-500 leading-snug">«В предметы» переносит деревья, кусты, цветы, траву из flora.ts, грибы, тростник и россыпи камней. Травяная подстилка, папоротники и галька только убираются/возвращаются. Убранное попадёт в файл для ИИ автоматически.</div>
    </Section>
  );
}

function Inspector({ e }: { e: EditorEngine }) {
  const sel = e.selectedItems();
  const one = sel.length === 1 ? sel[0] : null;
  const first = sel[0];
  const types = [...new Set(sel.map(s => DECOR[s.type]?.name))];
  return (
    <Section title={`Выбрано: ${sel.length}`} right={<button onClick={() => e.select([])} className="text-[10px] text-stone-500 hover:text-stone-200">снять</button>}>
      <div className="text-xs text-stone-300">{types.slice(0, 3).join(', ')}{types.length > 3 ? '…' : ''}</div>
      {one && <div className="text-[10.5px] text-stone-500 tabular-nums">x {one.x.toFixed(2)} · z {one.z.toFixed(2)}</div>}
      <Slider label="Размер" value={+(first.scale ?? 1).toFixed(2)} min={0.2} max={4} step={0.05} onStart={() => e.checkpoint('scale')} onChange={v => e.setScaleSelected(v)} fmt={v => `×${v.toFixed(2)}`} />
      <Slider label="Поворот" value={Math.round((((first.rot ?? 0) * 180) / Math.PI + 360) % 360)} min={0} max={359} step={1} onChange={v => e.setRotSelected(v)} fmt={v => `${v}°`} />
      <Slider label="Высота над землёй" value={first.dy ?? 0} min={-1} max={4} step={0.05} onChange={v => e.setDySelected(v)} fmt={v => v.toFixed(2)} />
      {FAMS.filter(f => sel.some(i => tintFamily(i.type) === f)).map(f => {
        const ts = [...new Set(sel.filter(i => tintFamily(i.type) === f).map(i => i.tint ?? -1))];
        return <TintRow key={f} fam={f} cur={ts.length === 1 ? ts[0] : -2} onPick={v => e.setTintSelected(f, v)} />;
      })}
      <div className="grid grid-cols-2 gap-1.5">
        <Btn onClick={() => e.rotateSelected(15)} title="R"><RotateCw size={13} />+15°</Btn>
        <Btn onClick={() => e.reseedSelected()} title="Другой вид (форма, оттенок)"><Dices size={13} />Другой вид</Btn>
        <Btn onClick={() => e.duplicateSelected()} title="Ctrl+D"><Copy size={13} />Дублировать</Btn>
        <Btn onClick={() => e.focusSelection()} title="F"><Crosshair size={13} />Показать</Btn>
      </div>
      <Btn onClick={() => e.replaceSelectedWith(e.types[0])} className="w-full" title="Заменить тип выбранных на тот, что выделен в палитре слева (размер, поворот и место остаются)"><Replace size={13} />Заменить на: {DECOR[e.types[0]]?.name ?? '—'}</Btn>
      <Btn onClick={() => e.deleteSelected()} className="w-full !border-red-400/30 !text-red-300 hover:!bg-red-500/15" title="Delete"><Trash2 size={13} />Удалить выбранное</Btn>
    </Section>
  );
}

function Placed({ e }: { e: EditorEngine }) {
  const counts = e.countByType(), keys = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  return (
    <Section title="Расставлено на этой карте" right={<span className="text-[11px] text-amber-200 tabular-nums">{e.items.length}</span>}>
      {!keys.length && <div className="text-xs text-stone-500 leading-snug">Пока пусто. Выберите предмет слева и кликните по карте. Для лесов и полян удобна кисть (G).</div>}
      <div className="max-h-48 overflow-y-auto space-y-0.5 -mx-1 pr-1">
        {keys.map(k => (
          <button key={k} onClick={() => e.selectAllOfType(k)} title="Выделить все такие" className="w-full flex items-center gap-2 px-1.5 py-1 rounded-md hover:bg-white/10 text-left text-xs text-stone-300">
            <span className="w-5 text-center">{DECOR[k].icon}</span><span className="flex-1 truncate">{DECOR[k].name}</span><span className="tabular-nums text-stone-400">{counts[k]}</span>
          </button>
        ))}
      </div>
      {!!keys.length && <button onClick={() => { if (confirm('Удалить все предметы на этой карте? (Можно отменить через Ctrl+Z)')) e.clearAll(); }} className="text-[11px] text-stone-500 hover:text-red-300">Очистить карту…</button>}
    </Section>
  );
}

export function RightPanel({ e }: { e: EditorEngine }) {
  return (
    <div className="h-full overflow-y-auto">
      {e.tool === 'select' && e.selected.size > 0 ? <Inspector e={e} /> : null}
      {e.tool === 'select' && e.selected.size === 0 && (
        <Section title="Режим «Выбор»">
          <div className="text-xs text-stone-400 leading-relaxed">Кликните по предмету, чтобы выделить. Тяните выделенное, чтобы переставить. Рамкой на пустом месте — выделить группу. Shift — добавить к выделению. Чтобы изменить или убрать то, что уже есть в игре, возьмите инструмент «Растительность игры» (T).</div>
        </Section>
      )}
      <ToolOptions e={e} />
      <SceneControls e={e} />
      <Placed e={e} />
    </div>
  );
}
