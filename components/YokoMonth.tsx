'use client';

// ダッシュボードの月のカレンダー（2026-12-03 職員が決定）。計算は lib/yokoCalendar.ts・lib/scheduleSheet.ts。
//   マス … その日の予定の時間と名前（部門の色）。3件より多い日は「ほかN件」
//          要項の講座（料金つき）と、月間スケジュール一覧の予定（部門・内容の切り替えで選んだもの）を重ねて出す
//   日付を押す … 右（スマホは下）に、その日の予定の中身（講座は時間・期間・会場・内容・受講料）
// スマホではマスが細いので、マスには予定の数を点で出し、中身は下に出す。
// どの部門・内容を出すかは components/ScheduleCalendar.tsx が決めて、絞った後のものを渡す。

import { useMemo, useState } from 'react';
import type { YokoCardData } from '@/components/YokoCard';
import { EventDetail, SheetEventDetail, deptColor, deptVars } from '@/components/YokoParts';
import { jstToday } from '@/lib/portalNews';
import { sheetEventsOn, type SheetEvent } from '@/lib/scheduleSheet';
import {
  addMonths,
  addDays,
  dayLabel,
  eventsOn,
  mdw,
  monthLabel,
  monthOf,
  monthRange,
  monthWeeks,
  startMinutes,
  yokoKindOf,
  type DayEvent,
} from '@/lib/yokoCalendar';

const DOW_HEAD = ['月', '火', '水', '木', '金', '土', '日'];
const SHOWN_IN_CELL = 3;

type DayItem =
  | { type: 'yoko'; key: string; dept: string; time: string; name: string; ev: DayEvent<YokoCardData> }
  | { type: 'sheet'; key: string; dept: string; time: string; name: string; ev: SheetEvent };

export default function YokoMonth({
  cards,
  sheet,
  kinds,
}: {
  cards: YokoCardData[]; // 出す要項（要項を選んでいなければ空）
  sheet: SheetEvent[]; // 出すスケジュール表の予定（部門・内容で絞ったもの）
  kinds: Set<string> | null; // 内容（区分）の絞り込み。要項の講座にも当てる。null なら絞らない
}) {
  const today = jstToday();

  // その日の予定：要項の講座とスケジュール表の予定を、時間の早い順に（時間の無いものは後ろ）
  const itemsOn = useMemo(() => {
    const cache = new Map<string, DayItem[]>();
    return (d: string): DayItem[] => {
      const hit = cache.get(d);
      if (hit) return hit;
      const yoko: DayItem[] = eventsOn(cards, d)
        .filter((e) => !kinds || kinds.has(yokoKindOf(e.item.name)))
        .map((e, i) => ({ type: 'yoko', key: `y-${d}-${i}`, dept: e.card.dept ?? '', time: e.time, name: e.item.name, ev: e }));
      const sh: DayItem[] = sheetEventsOn(sheet, d).map((e) => ({
        type: 'sheet', key: e.key, dept: e.dept, time: e.time, name: `${e.mark}${e.name}`, ev: e,
      }));
      const all = [...yoko, ...sh].sort((a, b) => startMinutes(a.time) - startMinutes(b.time));
      cache.set(d, all);
      return all;
    };
  }, [cards, sheet, kinds]);

  const range = useMemo(() => monthRange(cards, today, sheet.map((e) => e.start)), [cards, sheet, today]);
  const [month, setMonth] = useState(monthOf(today));
  const [sel, setSel] = useState<string | null>(null);

  // はじめは、今日以降で予定のある最初の日を選んでおく（右の欄が空にならないように）。
  // 部門・内容を切り替えたあとも、選んだ日に予定が無くなったら同じように選び直す。
  const firstWithItems = (from: string, inMonth?: string) => {
    for (let i = 0; i <= 62; i++) {
      const d = addDays(from, i);
      if (inMonth && monthOf(d) !== inMonth) break;
      if (itemsOn(d).length > 0) return d;
    }
    return null;
  };
  const selected = sel ?? firstWithItems(today) ?? today;
  const selItems = itemsOn(selected);

  const weeks = useMemo(() => monthWeeks(month), [month]);

  function go(n: number) {
    const m = addMonths(month, n);
    if (m < range.first || m > range.last) return;
    setMonth(m);
    const from = m === monthOf(today) ? today : `${m}-01`;
    setSel(firstWithItems(from, m) ?? from);
  }

  return (
    <div className="yc">
      <div className="yc-bar">
        <button type="button" className="yc-nav" onClick={() => go(-1)} disabled={month <= range.first}>
          ‹ 前の月
        </button>
        <span className="yc-month">{monthLabel(month)}</span>
        <button type="button" className="yc-nav" onClick={() => go(1)} disabled={month >= range.last}>
          次の月 ›
        </button>
        {month !== monthOf(today) && (
          <button
            type="button"
            className="yc-nav"
            onClick={() => {
              setMonth(monthOf(today));
              setSel(null);
            }}
          >
            今月
          </button>
        )}
      </div>

      <div className="yc-wrap">
        <div className="yc-grid" role="grid" aria-label={`${monthLabel(month)}の予定`}>
          <div className="yc-row yc-head" role="row">
            {DOW_HEAD.map((w, i) => (
              <span key={w} role="columnheader" className={i === 5 ? 'sat' : i === 6 ? 'sun' : ''}>
                {w}
              </span>
            ))}
          </div>
          {weeks.map((week) => (
            <div key={week[0]} className="yc-row" role="row">
              {week.map((d, i) => {
                const items = itemsOn(d);
                const inMonth = monthOf(d) === month;
                const cls = [
                  'yc-cell',
                  inMonth ? '' : 'out',
                  d === today ? 'today' : '',
                  d === selected ? 'sel' : '',
                  d < today ? 'past' : '',
                  i === 5 ? 'sat' : i === 6 ? 'sun' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    key={d}
                    type="button"
                    role="gridcell"
                    className={cls}
                    onClick={() => setSel(d)}
                    aria-pressed={d === selected}
                    aria-label={`${mdw(d)}　予定${items.length}件`}
                  >
                    <span className="yc-num">
                      {inMonth ? Number(d.slice(8, 10)) : dayLabel(d).md}
                      {d === today && <em>今日</em>}
                    </span>
                    {items.slice(0, SHOWN_IN_CELL).map((it) => (
                      <span
                        key={it.key}
                        className={`yc-ev${it.type === 'sheet' && it.ev.status === '要確認' ? ' unsure' : ''}`}
                        style={deptVars(it.dept)}
                      >
                        {it.time && <span className="yc-ev-time">{it.time}</span>}
                        <span className="yc-ev-name">{it.name}</span>
                      </span>
                    ))}
                    {items.length > SHOWN_IN_CELL && <span className="yc-more">ほか{items.length - SHOWN_IN_CELL}件</span>}
                    {items.length > 0 && (
                      <span className="yc-dots" aria-hidden="true">
                        {items.slice(0, 4).map((it) => (
                          <i key={it.key} style={{ background: deptColor(it.dept).dot }} />
                        ))}
                        {items.length > 4 && <b>+{items.length - 4}</b>}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <aside className="yc-panel" aria-live="polite">
          <div className="yc-panel-head">
            <b>{mdw(selected)}の予定</b>
            <span>{selItems.length}件</span>
          </div>
          {selItems.length === 0 ? (
            <p className="yc-empty">この日の予定はありません（上の部門・内容で選んだものだけを出しています）。</p>
          ) : (
            selItems.map((it) =>
              it.type === 'yoko' ? (
                <EventDetail key={it.key} card={it.ev.card} item={it.ev.item} time={it.ev.time} />
              ) : (
                <SheetEventDetail key={it.key} ev={it.ev} />
              ),
            )
          )}
        </aside>
      </div>
    </div>
  );
}
