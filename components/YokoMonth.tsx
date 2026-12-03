'use client';

// ダッシュボードの要項：月のカレンダー（案1。2026-12-03 職員が決定）。計算は lib/yokoCalendar.ts。
//   マス … その日の講座の時間と講座名（部門の色）。3件より多い日は「ほかN件」
//   日付を押す … 右（スマホは下）に、その日の講座の中身（時間・期間・会場・内容・受講料）
// スマホではマスが細いので、マスには講座の数を点で出し、中身は下に出す。

import { useMemo, useState } from 'react';
import type { YokoCardData } from '@/components/YokoCard';
import { EventDetail, deptColor, deptVars } from '@/components/YokoParts';
import { jstToday } from '@/lib/portalNews';
import {
  addMonths,
  dayLabel,
  deptsOf,
  eventsOn,
  firstEventDay,
  mdw,
  monthLabel,
  monthOf,
  monthRange,
  monthWeeks,
} from '@/lib/yokoCalendar';

const DOW_HEAD = ['月', '火', '水', '木', '金', '土', '日'];
const SHOWN_IN_CELL = 3;

export default function YokoMonth({ cards }: { cards: YokoCardData[] }) {
  const today = jstToday();
  const range = useMemo(() => monthRange(cards, today), [cards, today]);
  const [month, setMonth] = useState(range.first);
  // はじめは、今日以降で講座のある最初の日を選んでおく（右の欄が空にならないように）
  const [sel, setSel] = useState(() => firstEventDay(cards, today) ?? today);

  const weeks = useMemo(() => monthWeeks(month), [month]);
  const selEvents = useMemo(() => eventsOn(cards, sel), [cards, sel]);
  const depts = useMemo(() => deptsOf(cards), [cards]);

  function go(n: number) {
    const m = addMonths(month, n);
    if (m < range.first || m > range.last) return;
    setMonth(m);
    // その月で講座のある最初の日を選ぶ（今月なら今日から）
    const from = m === monthOf(today) ? today : `${m}-01`;
    const d = firstEventDay(cards, from, 40);
    setSel(d && monthOf(d) === m ? d : from);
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
        <span className="yc-legend">
          {depts.map((d) => (
            <span key={d}>
              <i style={{ background: deptColor(d === 'その他' ? '' : d).dot }} aria-hidden="true" />
              {d}
            </span>
          ))}
        </span>
      </div>

      <div className="yc-wrap">
        <div className="yc-grid" role="grid" aria-label={`${monthLabel(month)}の講座`}>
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
                const evs = eventsOn(cards, d);
                const inMonth = monthOf(d) === month;
                const cls = [
                  'yc-cell',
                  inMonth ? '' : 'out',
                  d === today ? 'today' : '',
                  d === sel ? 'sel' : '',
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
                    aria-pressed={d === sel}
                    aria-label={`${mdw(d)}　講座${evs.length}件`}
                  >
                    <span className="yc-num">
                      {inMonth ? Number(d.slice(8, 10)) : dayLabel(d).md}
                      {d === today && <em>今日</em>}
                    </span>
                    {evs.slice(0, SHOWN_IN_CELL).map((e, k) => (
                      <span key={k} className="yc-ev" style={deptVars(e.card.dept)}>
                        {e.time && <span className="yc-ev-time">{e.time}</span>}
                        <span className="yc-ev-name">{e.item.name}</span>
                      </span>
                    ))}
                    {evs.length > SHOWN_IN_CELL && <span className="yc-more">ほか{evs.length - SHOWN_IN_CELL}件</span>}
                    {evs.length > 0 && (
                      <span className="yc-dots" aria-hidden="true">
                        {evs.slice(0, 4).map((e, k) => (
                          <i key={k} style={{ background: deptColor(e.card.dept).dot }} />
                        ))}
                        {evs.length > 4 && <b>+{evs.length - 4}</b>}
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
            <b>{mdw(sel)}の講座</b>
            <span>{selEvents.length}件</span>
          </div>
          {selEvents.length === 0 ? (
            <p className="yc-empty">この日に実施する講座はありません。</p>
          ) : (
            selEvents.map((e, k) => <EventDetail key={`${sel}-${k}`} card={e.card} item={e.item} time={e.time} />)
          )}
        </aside>
      </div>
    </div>
  );
}
