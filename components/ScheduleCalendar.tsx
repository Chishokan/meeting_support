'use client';

// ダッシュボードのカレンダー。要項の講座（料金つき）と、月間スケジュール一覧（スプレッドシート）の予定を重ねて出す。
// 全部を出すとマスが足りないので、［部門］［内容］のボタンで出すものを選ぶ（いくつでも選んで重ねられる。2026-12-10 職員の指示）。
//   部門 … 「要項（講座・料金）」と、スケジュール表の部門（中等部・県中・高等部・RED・個別・学校暦・共通・広報・開発…。シートに行を足せば自動で増える）
//   内容 … スケジュール表の区分（■講習 ●模試・テスト ▲特訓・講座 ◆学校行事 ☆面談・保護者会 ◇広報制作 ★デッドライン ▽サキヨミ ・その他）
// 選んだものは、その人のブラウザに残す（次に開いたときも同じ）。はじめは要項だけ。
// スケジュール表は社員だけ（/api/schedule）。スタッフ（講師・アルバイト）には要項だけを出し、ボタンも出さない。
// 予定リストの表示は、使い比べたうえでやめた（2026-12-10）。

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { YokoCardData } from '@/components/YokoCard';
import YokoMonth from '@/components/YokoMonth';
import { deptColor } from '@/components/YokoParts';
import { KINDS, type SheetEvent } from '@/lib/scheduleSheet';

const KEY = 'chishokan.calendarFilter';
const YOKO = '要項';
const ALL_KINDS = KINDS.map((k) => k.kind);

type Sheet =
  | { status: 'loading' }
  | { status: 'none' } // スタッフ・ログイン切れ（スケジュール表は出さない）
  | { status: 'error'; reason: string }
  | { status: 'ok'; events: SheetEvent[]; depts: string[]; fetchedAt: string };

type Filter = { depts: string[]; kinds: string[] };
const DEFAULT_FILTER: Filter = { depts: [YOKO], kinds: ALL_KINDS };

function loadFilter(): Filter {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_FILTER;
    const v = JSON.parse(raw) as Partial<Filter>;
    return {
      depts: Array.isArray(v.depts) ? v.depts.filter((d) => typeof d === 'string') : DEFAULT_FILTER.depts,
      kinds: Array.isArray(v.kinds) ? v.kinds.filter((k) => ALL_KINDS.includes(k)) : ALL_KINDS,
    };
  } catch {
    return DEFAULT_FILTER;
  }
}

const REASON_TEXT: Record<string, string> = {
  not_configured: 'スケジュール表の読み込みは、まだ設定されていません（Apps Script の設定待ち）。',
  not_deployed: 'スケジュール表の Apps Script が見つかりません（設定を確かめてください）。',
  invalid_token: 'スケジュール表の Apps Script の合言葉が違います。',
};

function fmtFetched(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const j = new Date(d.getTime() + 9 * 3600 * 1000);
  return `${j.getUTCMonth() + 1}/${j.getUTCDate()} ${j.getUTCHours()}:${String(j.getUTCMinutes()).padStart(2, '0')}`;
}

export default function ScheduleCalendar({ cards }: { cards: YokoCardData[] }) {
  const [sheet, setSheet] = useState<Sheet>({ status: 'loading' });
  const [filter, setFilter] = useState<Filter>(DEFAULT_FILTER);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => setFilter(loadFilter()), []);

  const load = useCallback(async (fresh = false) => {
    try {
      const res = await fetch(`/api/schedule${fresh ? '?fresh=1' : ''}`, { cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        setSheet({ status: 'none' });
        return;
      }
      const j = await res.json().catch(() => null);
      if (j?.ok && Array.isArray(j.events)) {
        setSheet({ status: 'ok', events: j.events as SheetEvent[], depts: (j.depts as string[]) ?? [], fetchedAt: String(j.fetchedAt ?? '') });
      } else {
        setSheet({ status: 'error', reason: String(j?.reason ?? 'error') });
      }
    } catch {
      setSheet({ status: 'error', reason: 'network_error' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function save(next: Filter) {
    setFilter(next);
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // 残せなくても表示は切り替わる
    }
  }
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const sheetDepts = sheet.status === 'ok' ? sheet.depts : [];
  const deptButtons = [YOKO, ...sheetDepts];
  const kinds = useMemo(() => new Set(filter.kinds), [filter.kinds]);
  const showYoko = filter.depts.includes(YOKO);
  const shownCards = useMemo(() => (showYoko ? cards : []), [showYoko, cards]);
  const shownSheet = useMemo(
    () => (sheet.status === 'ok' ? sheet.events.filter((e) => filter.depts.includes(e.dept) && kinds.has(e.kind)) : []),
    [sheet, filter.depts, kinds],
  );
  const canFilter = sheet.status !== 'none';

  return (
    <div className="sc">
      {canFilter && (
        <div className="sc-filters">
          <div className="sc-row" role="group" aria-label="出す部門">
            <span className="sc-label">部門</span>
            {deptButtons.map((d) => {
              const on = filter.depts.includes(d);
              const c = d === YOKO ? { fg: '#1f4e78', bg: '#e4edf6', dot: '#1f4e78' } : deptColor(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  className="sc-chip"
                  onClick={() => save({ ...filter, depts: toggle(filter.depts, d) })}
                  style={on ? { color: '#fff', background: c.fg, borderColor: c.fg } : { color: c.fg }}
                >
                  <i style={{ background: on ? '#fff' : c.dot }} aria-hidden="true" />
                  {d === YOKO ? '要項（講座・料金）' : d}
                </button>
              );
            })}
            {sheet.status === 'loading' && <span className="sc-note">スケジュール表を読み込み中…</span>}
            <span className="sc-quick">
              <button type="button" onClick={() => save({ ...filter, depts: deptButtons })}>すべて</button>
              <button type="button" onClick={() => save({ ...filter, depts: [] })}>外す</button>
            </span>
          </div>
          <div className="sc-row" role="group" aria-label="出す内容">
            <span className="sc-label">内容</span>
            {KINDS.map((k) => {
              const on = kinds.has(k.kind);
              return (
                <button
                  key={k.kind}
                  type="button"
                  aria-pressed={on}
                  className="sc-chip sc-kind"
                  onClick={() => save({ ...filter, kinds: toggle(filter.kinds, k.kind) })}
                >
                  <span aria-hidden="true">{k.mark}</span>
                  {k.kind}
                </button>
              );
            })}
            <span className="sc-quick">
              <button type="button" onClick={() => save({ ...filter, kinds: ALL_KINDS })}>すべて</button>
              <button type="button" onClick={() => save({ ...filter, kinds: [] })}>外す</button>
            </span>
          </div>
          {sheet.status === 'error' && (
            <p className="sc-note">{REASON_TEXT[sheet.reason] ?? 'スケジュール表を読み込めませんでした。開き直すと、もう一度読み込みます。'}</p>
          )}
          {sheet.status === 'ok' && (
            <p className="sc-note">
              スケジュール表（月間スケジュール一覧） {fmtFetched(sheet.fetchedAt)} 時点。シートを直してから5分ほどで出ます。
              <button
                type="button"
                className="yc-link"
                disabled={refreshing}
                onClick={async () => {
                  setRefreshing(true);
                  await load(true);
                  setRefreshing(false);
                }}
              >
                {refreshing ? '読み込み中…' : '最新にする'}
              </button>
            </p>
          )}
        </div>
      )}
      <YokoMonth cards={shownCards} sheet={shownSheet} kinds={kinds} />
    </div>
  );
}
