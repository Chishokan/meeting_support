'use client';

// ダッシュボードの「実施期間中の要項」。［カレンダー］［予定リスト］を切り替えて見る。
// どちらが良いかを使いながら見比べるため、両方を置いている（2026-12-03 職員の指示）。
// 最後に選んだ表示は、その人のブラウザに残す（次に開いたときも同じ表示）。残せないブラウザでは毎回カレンダー。

import { useEffect, useState } from 'react';
import type { YokoCardData } from '@/components/YokoCard';
import YokoAgenda from '@/components/YokoAgenda';
import YokoMonth from '@/components/YokoMonth';

type View = 'calendar' | 'agenda';
const KEY = 'chishokan.yokoView';
const VIEWS: { id: View; label: string }[] = [
  { id: 'calendar', label: 'カレンダー' },
  { id: 'agenda', label: '予定リスト' },
];

export default function YokoSchedule({ cards }: { cards: YokoCardData[] }) {
  const [view, setView] = useState<View>('calendar');

  useEffect(() => {
    try {
      const v = window.localStorage.getItem(KEY);
      if (v === 'calendar' || v === 'agenda') setView(v);
    } catch {
      // 保存できないブラウザ（プライベートモードなど）ではカレンダーのまま
    }
  }, []);

  function choose(v: View) {
    setView(v);
    try {
      window.localStorage.setItem(KEY, v);
    } catch {
      // 残せなくても表示は切り替わる
    }
  }

  return (
    <div className="ys">
      <div className="ys-switch" role="tablist" aria-label="要項の表示">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => choose(v.id)}>
            {v.label}
          </button>
        ))}
      </div>
      {view === 'calendar' ? <YokoMonth cards={cards} /> : <YokoAgenda cards={cards} />}
    </div>
  );
}
