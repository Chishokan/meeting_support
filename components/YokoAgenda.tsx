'use client';

// ダッシュボードの要項：予定リスト（案3）。計算は lib/yokoCalendar.ts の agendaWeeks。
// 今日から先の講座を日付順に1回1行で並べ、週ごとに区切る。講座名で探せて、部門で絞れる。
// 金額（塾生・一般生…）は押さなくても全部見える。保護者に聞かれたときにすぐ答えられるように。

import { useMemo, useState } from 'react';
import type { YokoCardData } from '@/components/YokoCard';
import { DeptChip, FeeList, deptColor } from '@/components/YokoParts';
import { jstToday } from '@/lib/portalNews';
import { agendaWeeks, deptsOf } from '@/lib/yokoCalendar';

export default function YokoAgenda({ cards }: { cards: YokoCardData[] }) {
  const today = jstToday();
  const [dept, setDept] = useState('');
  const [q, setQ] = useState('');
  const depts = useMemo(() => deptsOf(cards), [cards]);
  const weeks = useMemo(() => agendaWeeks(cards, today, { dept, q }), [cards, today, dept, q]);
  const count = weeks.reduce((n, w) => n + w.rows.length, 0);

  return (
    <div className="ya">
      <div className="ya-tools">
        <label className="ya-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <span className="sr-only">講座名で探す</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="講座名で探す（例：高専、冬期、模試）" />
        </label>
        <div className="ya-filters" role="group" aria-label="部門で絞る">
          {['', ...depts].map((d) => {
            const on = d === dept;
            const c = d ? deptColor(d === 'その他' ? '' : d) : { fg: '#2a2f36', bg: '#eef0f3' };
            return (
              <button
                key={d || 'all'}
                type="button"
                aria-pressed={on}
                onClick={() => setDept(d)}
                style={on ? { color: '#fff', background: c.fg, borderColor: c.fg } : { color: c.fg }}
              >
                {d || 'すべて'}
              </button>
            );
          })}
        </div>
        <span className="ya-count">今日から {count}回</span>
      </div>

      {weeks.length === 0 ? (
        <p className="ya-empty">
          {q || dept ? '当てはまる講座はありません。部門を「すべて」にするか、別の言葉で探してください。' : '今日から先に予定のある講座はありません。'}
        </p>
      ) : (
        weeks.map((w) => (
          <section key={w.label} className="ya-week">
            <div className="ya-week-head">
              <b>{w.label}</b>
              <span>{w.range}</span>
            </div>
            {w.rows.map((r) => (
              <div key={r.key} className="ya-row">
                <div className="ya-date">
                  <b>{r.date}</b>
                  {r.ongoing && <span className="ya-now">実施中</span>}
                  {r.time && <span className="ya-time">{r.time}</span>}
                </div>
                <DeptChip dept={r.card.dept} />
                <div className="ya-name">
                  <b>{r.item.name}</b>
                  <span>
                    {r.card.title}　{r.card.grades}
                  </span>
                  {r.item.place && <span>会場 {r.item.place}</span>}
                </div>
                <div className="ya-fees">
                  <FeeList card={r.card} item={r.item} />
                </div>
              </div>
            ))}
          </section>
        ))
      )}
    </div>
  );
}
