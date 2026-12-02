'use client';

// ダッシュボードの「実施期間中の要項」を週間カレンダー風に出す。計算は lib/yokoWeek.ts。
//   上の段：1週間の日付（月曜はじまり。今日の列に色）
//   下の段：その週に実施中・実施予定の講座を、要項ごとにまとめて帯で並べる。帯に講座名と金額（塾生・一般生）
// 要項全体の受講料（講座ごとに分かれていない値段）は、要項の見出しの下に1回だけ出す（講座の帯にコピーしない。lib/yokoCards.ts）。
// ［‹ 前の週］［次の週 ›］で週を動かす。要項の［詳細］で、従来の要項カード（講座の一覧）を開く。
// スマホでは列が細いので、帯を細い線にして、講座名と金額をその下に1行ずつ出す。

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import YokoCard, { yokoChip, type YokoCardData } from '@/components/YokoCard';
import { jstToday } from '@/lib/portalNews';
import {
  addDays,
  barDateLabel,
  dayDiff,
  dayLabel,
  layoutWeek,
  maxWeekOffset,
  packLanes,
  weekDays,
  weekRangeLabel,
  weekStartOf,
  type WeekRow,
} from '@/lib/yokoWeek';

const NARROW = '(max-width: 640px)';

// スマホ幅か。スマホでは段に詰めず、講座ごとに1段にする（文字を帯の下に全幅で出すため）。
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}

type Vars = CSSProperties & Record<'--s' | '--e' | '--t', number | string>;

function feesText(row: WeekRow): string {
  return row.fees.map((f) => `${f.audience} ${f.text}`).join('・');
}

export default function YokoWeek({ cards }: { cards: YokoCardData[] }) {
  const today = jstToday();
  const [offset, setOffset] = useState(0);
  const [openDetail, setOpenDetail] = useState<string | null>(null);
  const narrow = useNarrow();

  const start = addDays(weekStartOf(today), offset * 7);
  const days = weekDays(start);
  const todayCol = dayDiff(start, today); // 0〜6 のときだけ今日の列に色を付ける
  const maxOffset = useMemo(() => maxWeekOffset(cards, today), [cards, today]);
  const groups = useMemo(() => layoutWeek(cards, start, today), [cards, start, today]);

  const t = todayCol >= 0 && todayCol <= 6 ? todayCol : -1;

  return (
    <div className="wk">
      <div className="wk-nav">
        <button type="button" onClick={() => setOffset((o) => Math.max(0, o - 1))} disabled={offset === 0}>
          ‹ 前の週
        </button>
        <span className="wk-range">{weekRangeLabel(start)}</span>
        {offset !== 0 && (
          <button type="button" onClick={() => setOffset(0)}>
            今週
          </button>
        )}
        <button type="button" onClick={() => setOffset((o) => Math.min(maxOffset, o + 1))} disabled={offset >= maxOffset}>
          次の週 ›
        </button>
        <span className="wk-legend" aria-hidden="true">
          <i className="now" />実施中 <i className="soon" />実施予定 <i className="done" />終了
        </span>
      </div>

      <div className="wk-head">
        {days.map((d, i) => {
          const l = dayLabel(d);
          const cls = [
            'wk-day',
            i === t ? 'today' : '',
            l.dowIndex === 6 ? 'sat' : '',
            l.dowIndex === 0 ? 'sun' : '',
            d < today ? 'past' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <div key={d} className={cls}>
              <b>{l.md}</b>
              <span>{l.dow}</span>
              {i === t && <em>今日</em>}
            </div>
          );
        })}
      </div>

      <div className="wk-body">
        {groups.length === 0 ? (
          <p className="wk-empty">
            この週に実施中・実施予定の講座はありません。
            {offset < maxOffset && ' ［次の週 ›］で先の予定を見られます。'}
          </p>
        ) : (
          groups.map((g) => {
            const c = g.card;
            const chip = yokoChip(c);
            const lanes = narrow ? g.rows.map((r) => [r]) : packLanes(g.rows);
            const open = openDetail === c.file;
            return (
              <section key={c.file} className="wk-group">
                <div className="wk-group-head">
                  <span className={`yq-chip ${chip.cls}`}>{chip.text}</span>
                  <b className="wk-group-title" title={c.fullTitle}>
                    {c.title}
                  </b>
                  <span className="wk-group-meta">
                    {c.grades}　{c.period}
                    {g.undated > 0 && `　日程未定 ${g.undated}講座`}
                  </span>
                  <button
                    type="button"
                    className="wk-detail"
                    onClick={() => setOpenDetail(open ? null : c.file)}
                    aria-expanded={open}
                  >
                    {open ? '閉じる' : '詳細'}
                  </button>
                </div>
                {c.wholeFees.length > 0 && (
                  <div className="wk-whole">
                    <span className="wk-whole-label">受講料</span>
                    {c.wholeFees.map((f) => (
                      <span key={f.audience + f.text} className="wk-fee">
                        <i>{f.audience}</i>
                        <b>{f.text}</b>
                      </span>
                    ))}
                  </div>
                )}
                <ul className="wk-lanes">
                  {lanes.map((lane, li) => (
                    <li key={li} className="wk-lane" style={{ '--t': t } as Vars}>
                      {lane.map((r) => {
                        const fees = feesText(r);
                        const title = [r.name, r.when, fees].filter(Boolean).join('　');
                        // その週の帯が1日だけで、ほかの週にも日程が無い講座は「期間」を出さない（日付の列で分かる）
                        const only = r.bars[0];
                        const showWhen = !(r.bars.length === 1 && only.from === only.to && !only.cutStart && !only.cutEnd);
                        const body = (dates: string) => (
                          <>
                            <span className="wk-dates">{dates}</span>
                            <b className="wk-name">{r.name}</b>
                            {showWhen && r.when && <span className="wk-when">期間 {r.when}</span>}
                            {r.fees.length > 0 && (
                              <span className="wk-fees">
                                {r.fees.map((f) => (
                                  <span key={f.audience + f.text} className="wk-fee">
                                    <i>{f.audience}</i>
                                    <b>{f.text}</b>
                                  </span>
                                ))}
                              </span>
                            )}
                          </>
                        );
                        const bars = r.bars.map((b, bi) => (
                          <span
                            key={`${r.name}-bar-${bi}`}
                            className={`wk-bar ${b.state}${b.cutStart ? ' cut-start' : ''}${b.cutEnd ? ' cut-end' : ''}`}
                            style={{ '--s': b.from + 1, '--e': b.to + 2 } as Vars}
                            aria-hidden="true"
                          />
                        ));
                        // PC：帯ごとに講座名と金額を出す（「12/30・1/3」のような飛び飛びの日も、それぞれの日に出す）。
                        // スマホ：文字は帯の下に1回だけ、日付を並べて出す。
                        const texts = narrow
                          ? [
                              <div key={`${r.name}-text`} className={`wk-text ${r.state}`} title={title}>
                                {body(r.bars.map((b) => barDateLabel(start, b)).join('・'))}
                              </div>,
                            ]
                          : r.bars.map((b, bi) => (
                              <div
                                key={`${r.name}-text-${bi}`}
                                className={`wk-text ${b.state}`}
                                style={{ '--s': b.from + 1, '--e': b.to + 2 } as Vars}
                                title={title}
                              >
                                {body(barDateLabel(start, b))}
                              </div>
                            ));
                        return [...bars, ...texts];
                      })}
                    </li>
                  ))}
                </ul>
                {open && (
                  <div className="wk-card">
                    <YokoCard card={c} />
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
