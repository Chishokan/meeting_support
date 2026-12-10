'use client';

// ダッシュボードのカレンダーで使う部品：部門の色、部門のラベル、講座の中身（受講料つき）、スケジュール表の予定の中身。
// 計算は lib/yokoCalendar.ts・lib/scheduleSheet.ts、切り替えは components/ScheduleCalendar.tsx。

import { useState, type CSSProperties } from 'react';
import YokoCard, { type YokoCardData, type YokoItemView } from '@/components/YokoCard';
import type { SheetEvent } from '@/lib/scheduleSheet';

type DeptColor = { fg: string; bg: string; dot: string };

// 部門の色。文字色は背景に対して 4.5:1 以上。明るさも変えて、色だけに頼らない（ラベルに部門名も出す）。
// 要項の「部門：」（中等部・県中対策・北中コース・小等部）と、月間スケジュール一覧の部門（中等部・県中・高等部・RED・個別・学校暦・共通・広報・開発…）の両方。
const DEPT_COLORS: Record<string, DeptColor> = {
  中等部: { fg: '#1f4e78', bg: '#e4edf6', dot: '#1f4e78' },
  県中対策: { fg: '#0b6b5f', bg: '#dcf1ec', dot: '#14937f' },
  県中: { fg: '#0b6b5f', bg: '#dcf1ec', dot: '#14937f' },
  北中コース: { fg: '#6b3fc4', bg: '#eee8fb', dot: '#8b5cf6' },
  小等部: { fg: '#a14a0c', bg: '#fcebdd', dot: '#ea7a24' },
  高等部: { fg: '#9d174d', bg: '#fce7f3', dot: '#db2777' },
  RED: { fg: '#b42318', bg: '#fde7e3', dot: '#e5484d' },
  個別: { fg: '#0e6377', bg: '#dcf2f7', dot: '#1597b4' },
  '学校暦・共通': { fg: '#475569', bg: '#eceff3', dot: '#64748b' },
  人事: { fg: '#166534', bg: '#e1f3e6', dot: '#22a052' },
  行事: { fg: '#854d0e', bg: '#fbf0d5', dot: '#d4a017' },
  広報: { fg: '#7a3d00', bg: '#fbe9d7', dot: '#c2671a' },
  開発: { fg: '#3730a3', bg: '#e8e8fb', dot: '#5b5bd6' },
};
const OTHER: DeptColor = { fg: '#4b5563', bg: '#eef0f3', dot: '#8a94a0' };

export function deptColor(dept: string | undefined): DeptColor {
  return (dept && DEPT_COLORS[dept]) || OTHER;
}

/** 部門の色を CSS 変数で渡す（--fg 文字、--bg 背景、--dot 点）。 */
export function deptVars(dept: string | undefined): CSSProperties {
  const c = deptColor(dept);
  return { '--fg': c.fg, '--bg': c.bg, '--dot': c.dot } as CSSProperties;
}

export function DeptChip({ dept }: { dept: string | undefined }) {
  return (
    <span className="yc-chip" style={deptVars(dept)}>
      {dept || 'その他'}
    </span>
  );
}

/**
 * 受講料。講座ごとの値段が無いときは、要項全体の受講料を「要項全体の受講料」と書いて出す
 * （講座の値段だと取り違えないように。lib/yokoCards.ts）。
 */
export function FeeList({ card, item }: { card: YokoCardData; item: YokoItemView }) {
  const whole = item.fees.length === 0 && card.wholeFees.length > 0;
  const fees = whole ? card.wholeFees : item.fees;
  if (fees.length === 0) return <span className="yc-fee-none">金額の記載なし</span>;
  return (
    <span className="yc-fees">
      {whole && <span className="yc-fee-note">要項全体の受講料</span>}
      {fees.map((f) => (
        <span key={f.audience + f.text} className="yc-fee">
          <span>{f.audience}</span>
          <b>{f.text}</b>
        </span>
      ))}
    </span>
  );
}

/** 講座の中身（カレンダーで日付を押したとき）：部門・要項・講座名・時間・期間・会場・内容・受講料。 */
export function EventDetail({ card, item, time }: { card: YokoCardData; item: YokoItemView; time: string }) {
  const [open, setOpen] = useState(false);
  const rawTime = item.time ?? '';
  return (
    <div className="yc-detail">
      <div className="yc-detail-head">
        <DeptChip dept={card.dept} />
        <span className="yc-detail-card">
          {card.title}　{card.grades}
        </span>
      </div>
      <b className="yc-detail-name">{item.name}</b>
      <dl className="yc-dl">
        <dt>時間</dt>
        <dd>
          {time || '—'}
          {rawTime && rawTime !== time && <span className="yc-raw">（要項：{rawTime}）</span>}
        </dd>
        <dt>期間</dt>
        <dd>{item.when}</dd>
        {item.place && (
          <>
            <dt>会場</dt>
            <dd>{item.place}</dd>
          </>
        )}
        {item.content && (
          <>
            <dt>内容</dt>
            <dd>{item.content}</dd>
          </>
        )}
        <dt>受講料</dt>
        <dd>
          <FeeList card={card} item={item} />
        </dd>
      </dl>
      <button type="button" className="yc-link" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? '要項の講座一覧を閉じる' : '要項の講座一覧を見る'}
      </button>
      {open && <YokoCard card={card} />}
    </div>
  );
}

/** スケジュール表（月間スケジュール一覧）の予定の中身（カレンダーで日付を押したとき）。 */
export function SheetEventDetail({ ev }: { ev: SheetEvent }) {
  return (
    <div className="yc-detail">
      <div className="yc-detail-head">
        <DeptChip dept={ev.dept} />
        <span className="yc-detail-card">
          {ev.mark} {ev.kind}
        </span>
        {ev.status === '要確認' && <span className="yc-unsure">要確認</span>}
      </div>
      <b className="yc-detail-name">{ev.name}</b>
      <dl className="yc-dl">
        <dt>時間</dt>
        <dd>{ev.time || '—'}</dd>
        <dt>出典</dt>
        <dd>スケジュール表（{ev.source}）</dd>
      </dl>
    </div>
  );
}
